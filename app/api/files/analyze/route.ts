import { cookies } from "next/headers";
import { createAdminClient } from "@/utils/supabase/admin";
import { createClient } from "@/utils/supabase/server";
import { getCurrentLawyer } from "@/utils/supabase/dal";
import {
  DocumentProcessingError,
  extractDocumentTextFromBuffer,
  MAX_DOCUMENT_BYTES,
} from "@/utils/ai/extract-document-text";
import {
  extractTasksFromText,
  TaskExtractionError,
} from "@/utils/ai/extract-tasks";

const MAX_ANALYZE_REQUEST_BYTES = 1024;
const MIN_ANALYSIS_TEXT_CHARS = 200;

export const maxDuration = 60;

type AnalysisClaim = {
  status: string;
  lease_token?: string;
  proposed_count?: number;
  retry_after_seconds?: number;
};

function isAnalysisClaim(value: unknown): value is AnalysisClaim {
  return (
    typeof value === "object" &&
    value !== null &&
    "status" in value &&
    typeof value.status === "string"
  );
}

function isRetryableStorageError(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("statusCode" in error)) {
    return true;
  }
  const statusCode = Number(error.statusCode);
  return (
    !Number.isInteger(statusCode) ||
    statusCode === 408 ||
    statusCode === 429 ||
    statusCode >= 500
  );
}

class RequestBodyError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 413 | 415,
  ) {
    super(message);
  }
}

async function readRequestBody(request: Request): Promise<unknown> {
  if (!request.headers.get("content-type")?.startsWith("application/json")) {
    throw new RequestBodyError("Expected an application/json body.", 415);
  }

  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength)) {
      throw new RequestBodyError("Invalid request body.", 400);
    }
    if (Number(contentLength) > MAX_ANALYZE_REQUEST_BYTES) {
      throw new RequestBodyError("Request body is too large.", 413);
    }
  }

  const reader = request.body?.getReader();
  if (!reader) {
    throw new RequestBodyError("Request body is required.", 400);
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    totalBytes += value.byteLength;
    if (totalBytes > MAX_ANALYZE_REQUEST_BYTES) {
      await reader.cancel();
      throw new RequestBodyError("Request body is too large.", 413);
    }
    chunks.push(value);
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new RequestBodyError("Invalid JSON body.", 400);
  } finally {
    reader.releaseLock();
  }
}

export async function POST(request: Request) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const lawyer = await getCurrentLawyer(supabase);

  if (!lawyer) {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await readRequestBody(request);
  } catch (error) {
    if (error instanceof RequestBodyError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error("Failed to read document analysis request", error);
    return Response.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (
    typeof body !== "object" ||
    body === null ||
    Object.keys(body).length !== 1 ||
    !("fileId" in body) ||
    typeof body.fileId !== "number" ||
    !Number.isSafeInteger(body.fileId) ||
    body.fileId <= 0
  ) {
    return Response.json(
      { error: "Only a valid fileId is accepted." },
      { status: 400 },
    );
  }

  const { data: file } = await supabase
    .from("files")
    .select("id, related_case, firm_id, storage_path, mime_type, size_bytes")
    .eq("id", body.fileId)
    .eq("firm_id", lawyer.firm_id)
    .single();

  if (!file) {
    return Response.json({ error: "File not found" }, { status: 404 });
  }
  const analysisFileId = file.id;
  const analysisLawyerId = lawyer.id;

  const { data: caseRow } = await supabase
    .from("cases")
    .select("id")
    .eq("id", file.related_case)
    .eq("firm_id", lawyer.firm_id)
    .maybeSingle();

  if (!caseRow) {
    return Response.json({ error: "File not found" }, { status: 404 });
  }

  const storagePrefix = `${lawyer.firm_id}/${file.related_case}/`;
  if (
    typeof file.storage_path !== "string" ||
    !file.storage_path.startsWith(storagePrefix)
  ) {
    return Response.json({ error: "File not found" }, { status: 404 });
  }

  const storedSize = Number(file.size_bytes);
  if (!Number.isSafeInteger(storedSize) || storedSize <= 0) {
    return Response.json({ error: "File metadata is invalid." }, { status: 422 });
  }
  if (storedSize > MAX_DOCUMENT_BYTES) {
    return Response.json(
      { error: "The document exceeds the maximum allowed size." },
      { status: 413 },
    );
  }

  let storageClient: ReturnType<typeof createAdminClient>;
  try {
    storageClient = createAdminClient();
  } catch (error) {
    console.error("Document analysis storage is not configured", error);
    return Response.json(
      { error: "Document analysis is not configured." },
      { status: 503 },
    );
  }

  const { data: claimData, error: claimError } = await storageClient.rpc(
    "claim_document_analysis",
    { p_lawyer_id: lawyer.id, p_file_id: file.id },
  );
  if (claimError) {
    console.error("Document analysis claim failed", claimError);
    return Response.json(
      { error: "Unable to start document analysis." },
      { status: 503 },
    );
  }

  if (!isAnalysisClaim(claimData)) {
    console.error("Document analysis claim returned an invalid response");
    return Response.json(
      { error: "Unable to start document analysis." },
      { status: 503 },
    );
  }

  if (claimData.status === "rate_limited") {
    const retryAfter = claimData.retry_after_seconds;
    return Response.json(
      { error: "Analysis limit reached. Try again after the rate limit resets." },
      {
        status: 429,
        headers: {
          "Retry-After":
            typeof retryAfter === "number" && Number.isSafeInteger(retryAfter)
              ? String(retryAfter)
              : "3600",
        },
      },
    );
  }

  if (claimData.status === "processing") {
    return Response.json(
      { status: "processing" },
      { status: 202, headers: { "Retry-After": "5" } },
    );
  }

  if (claimData.status === "failed_terminal") {
    return Response.json(
      {
        error: "This document could not be analyzed. Upload the document again.",
        requiresReupload: true,
      },
      { status: 409 },
    );
  }

  if (
    claimData.status === "completed" ||
    claimData.status === "no_text"
  ) {
    return Response.json({
      proposed:
        typeof claimData.proposed_count === "number"
          ? claimData.proposed_count
          : 0,
      noText: claimData.status === "no_text",
      replayed: true,
    });
  }

  if (
    claimData.status !== "claimed" ||
    typeof claimData.lease_token !== "string"
  ) {
    console.error("Document analysis claim returned an unknown status");
    return Response.json(
      { error: "Unable to start document analysis." },
      { status: 503 },
    );
  }

  const leaseToken = claimData.lease_token;
  async function failClaim(retryable: boolean): Promise<void> {
    try {
      const { error } = await storageClient.rpc("fail_document_analysis", {
        p_lawyer_id: analysisLawyerId,
        p_file_id: analysisFileId,
        p_lease_token: leaseToken,
        p_retryable: retryable,
      });
      if (error) {
        console.error("Failed to record document analysis failure", error);
      }
    } catch (error) {
      console.error("Failed to record document analysis failure", error);
    }
  }

  async function failureResponse(
    message: string,
    status: number,
    retryable = false,
  ): Promise<Response> {
    await failClaim(retryable);
    return Response.json(
      { error: message, retryable },
      { status },
    );
  }

  const { data: document, error: downloadError } = await storageClient.storage
    .from("cases_files")
    .download(file.storage_path);

  if (downloadError || !document) {
    console.error("Failed to download source document", downloadError);
    const retryable = isRetryableStorageError(downloadError);
    return failureResponse(
      retryable
        ? "The original document could not be retrieved. Retry the analysis."
        : "The original document is unavailable. Upload the document again.",
      retryable ? 502 : 422,
      retryable,
    );
  }

  if (
    document.size > MAX_DOCUMENT_BYTES ||
    document.size !== storedSize
  ) {
    return failureResponse(
      "The stored document size does not match its file record.",
      409,
    );
  }

  let documentBuffer: Buffer;
  try {
    documentBuffer = Buffer.from(await document.arrayBuffer());
  } catch (error) {
    console.error("Failed to read downloaded source document", error);
    return failureResponse(
      "The original document could not be read. Retry the analysis.",
      502,
      true,
    );
  }
  if (documentBuffer.byteLength !== storedSize) {
    return failureResponse(
      "The stored document size does not match its file record.",
      409,
    );
  }

  let extractedText: string;
  try {
    extractedText = await extractDocumentTextFromBuffer(
      documentBuffer,
      file.mime_type,
    );
  } catch (error) {
    if (error instanceof DocumentProcessingError) {
      return failureResponse(error.message, error.status);
    }
    console.error("Document extraction failed", error);
    return failureResponse("The original document could not be processed.", 422);
  }

  const hasText = extractedText.length >= MIN_ANALYSIS_TEXT_CHARS;
  const { error: updateError } = await supabase
    .from("files")
    .update({
      parse_status: hasText ? "extraido" : "sin_texto",
      extracted_chars: extractedText.length,
    })
    .eq("id", file.id)
    .eq("firm_id", lawyer.firm_id);

  if (updateError) {
    console.error("Failed to update document extraction metadata", updateError);
    return failureResponse("Document analysis could not be saved.", 500);
  }

  let proposedTasks: Awaited<ReturnType<typeof extractTasksFromText>> = [];
  if (hasText) {
    try {
      proposedTasks = await extractTasksFromText(extractedText);
    } catch (error) {
      console.error("Task extraction failed", error);
      const retryable =
        error instanceof TaskExtractionError && error.retryable;
      const message =
        error instanceof TaskExtractionError
          ? error.message
          : "Task extraction failed. Upload the document again.";
      return failureResponse(message, retryable ? 502 : 422, retryable);
    }
  }

  const { data: completionData, error: completionError } = await storageClient.rpc(
    "complete_document_analysis",
    {
      p_lawyer_id: lawyer.id,
      p_file_id: file.id,
      p_lease_token: leaseToken,
      p_tasks: proposedTasks,
      p_no_text: !hasText,
    },
  );

  if (completionError) {
    console.error("Failed to save document analysis results", completionError);
    return failureResponse("Document analysis could not be saved.", 500);
  }

  if (
    !isAnalysisClaim(completionData) ||
    (completionData.status !== "completed" &&
      completionData.status !== "no_text")
  ) {
    return Response.json(
      { error: "The analysis claim expired. Upload the document again." },
      { status: 409 },
    );
  }

  return Response.json({
    proposed:
      typeof completionData.proposed_count === "number"
        ? completionData.proposed_count
        : 0,
    noText: completionData.status === "no_text",
  });
}
