import { cookies } from "next/headers";
import { createAdminClient } from "@/utils/supabase/admin";
import { createClient } from "@/utils/supabase/server";
import { getCurrentLawyer } from "@/utils/supabase/dal";
import {
  DocumentProcessingError,
  extractDocumentTextFromBuffer,
  MAX_DOCUMENT_BYTES,
} from "@/utils/ai/extract-document-text";
import { extractTasksFromText } from "@/utils/ai/extract-tasks";

const MAX_ANALYZE_REQUEST_BYTES = 1024;
const MIN_ANALYSIS_TEXT_CHARS = 200;

export const maxDuration = 60;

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

  const { data: document, error: downloadError } = await storageClient.storage
    .from("cases_files")
    .download(file.storage_path);

  if (downloadError || !document) {
    console.error("Failed to download source document", downloadError);
    return Response.json(
      { error: "The original document could not be retrieved." },
      { status: 502 },
    );
  }

  if (
    document.size > MAX_DOCUMENT_BYTES ||
    document.size !== storedSize
  ) {
    return Response.json(
      { error: "The stored document size does not match its file record." },
      { status: 409 },
    );
  }

  const documentBuffer = Buffer.from(await document.arrayBuffer());
  if (documentBuffer.byteLength !== storedSize) {
    return Response.json(
      { error: "The stored document size does not match its file record." },
      { status: 409 },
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
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error("Document extraction failed", error);
    return Response.json(
      { error: "The original document could not be processed." },
      { status: 422 },
    );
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
    return Response.json(
      { error: "Document analysis could not be saved." },
      { status: 500 },
    );
  }

  if (!hasText) {
    return Response.json({ proposed: 0, noText: true });
  }

  let proposedTasks: Awaited<ReturnType<typeof extractTasksFromText>>;
  try {
    proposedTasks = await extractTasksFromText(extractedText);
  } catch (error) {
    console.error("Task extraction failed", error);
    return Response.json(
      {
        error:
          error instanceof Error ? error.message : "Task extraction failed.",
      },
      { status: error instanceof Error && error.name === "TimeoutError" ? 504 : 502 },
    );
  }

  if (proposedTasks.length === 0) {
    return Response.json({ proposed: 0 });
  }

  const { error } = await supabase.from("tasks").insert(
    proposedTasks.map((task) => ({
      firm_id: lawyer.firm_id,
      case_id: file.related_case,
      source_file_id: file.id,
      title: task.title,
      description: task.description,
      due_date: task.due_date,
      priority: task.priority,
      source_excerpt: task.source_excerpt,
      confidence: task.confidence,
      status: "propuesta",
      created_by_ai: true,
    })),
  );

  if (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }

  return Response.json({ proposed: proposedTasks.length });
}
