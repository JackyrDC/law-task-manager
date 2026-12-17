import { createHash, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { getCurrentLawyer } from "@/utils/supabase/dal";
import {
  DocumentProcessingError,
  extractDocumentTextFromBuffer,
  MAX_DOCUMENT_BYTES,
} from "@/utils/ai/extract-document-text";

const MAX_DOCUMENTS_PER_HOUR = 3;
const MAX_MULTIPART_OVERHEAD_BYTES = 64 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

export const maxDuration = 30;

class UploadRequestError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 413 | 415,
  ) {
    super(message);
  }
}

async function readUploadFormData(request: Request): Promise<FormData> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.split(";")[0].trim().toLowerCase() !== "multipart/form-data") {
    throw new UploadRequestError("Expected multipart form data.", 415);
  }

  const maxRequestBytes = MAX_DOCUMENT_BYTES + MAX_MULTIPART_OVERHEAD_BYTES;
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    if (!/^\d+$/.test(contentLength)) {
      throw new UploadRequestError("Invalid upload request.", 400);
    }
    if (Number(contentLength) > maxRequestBytes) {
      throw new UploadRequestError(
        "The document exceeds the maximum allowed size.",
        413,
      );
    }
  }

  const reader = request.body?.getReader();
  if (!reader) {
    throw new UploadRequestError("Upload body is required.", 400);
  }

  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxRequestBytes) {
        await reader.cancel();
        throw new UploadRequestError(
          "The document exceeds the maximum allowed size.",
          413,
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return await new Request(request.url, {
      method: "POST",
      headers: { "content-type": contentType },
      body: bytes,
    }).formData();
  } catch {
    throw new UploadRequestError("Invalid upload request.", 400);
  }
}

function getClientIp(request: Request): string | null {
  const netlifyIp = request.headers.get("x-nf-client-connection-ip")?.trim();
  if (netlifyIp && isIP(netlifyIp)) return netlifyIp;

  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp && isIP(realIp)) return realIp;

  return null;
}

export async function POST(request: Request) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const lawyer = await getCurrentLawyer(supabase);

  if (!lawyer) {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  const clientIp =
    getClientIp(request) ??
    (process.env.NODE_ENV === "development" ? "127.0.0.1" : null);
  if (!clientIp) {
    return Response.json(
      { error: "Unable to determine client IP" },
      { status: 503 },
    );
  }

  const ipHash = createHash("sha256").update(clientIp).digest("hex");
  const { data: allowed, error: rateLimitError } = await supabase.rpc(
    "try_consume_document_upload_rate_limit",
    { p_lawyer_id: lawyer.id, p_ip_hash: ipHash },
  );

  if (rateLimitError) {
    console.error("Document upload rate limit check failed", rateLimitError);
    return Response.json(
      { error: "Unable to verify upload limit" },
      { status: 503 },
    );
  }

  if (!allowed) {
    return Response.json(
      {
        error: `Upload limit reached: at most ${MAX_DOCUMENTS_PER_HOUR} documents per hour per user and IP.`,
      },
      { status: 429, headers: { "Retry-After": "3600" } },
    );
  }

  let formData: FormData;
  try {
    formData = await readUploadFormData(request);
  } catch (error) {
    if (error instanceof UploadRequestError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error("Failed to read document upload", error);
    return Response.json({ error: "Invalid upload request." }, { status: 400 });
  }

  const caseIdValue = formData.get("caseId");
  const file = formData.get("file");
  const caseId =
    typeof caseIdValue === "string" && /^\d+$/.test(caseIdValue)
      ? Number(caseIdValue)
      : NaN;

  if (
    !Number.isSafeInteger(caseId) ||
    caseId <= 0 ||
    !(file instanceof File) ||
    !file.name ||
    file.size === 0 ||
    formData.getAll("file").length !== 1 ||
    !Array.from(formData.keys()).every(
      (key) => key === "caseId" || key === "file",
    )
  ) {
    return Response.json({ error: "Invalid upload data" }, { status: 400 });
  }

  if (file.size > MAX_DOCUMENT_BYTES) {
    return Response.json(
      { error: "The document exceeds the maximum allowed size." },
      { status: 413 },
    );
  }
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
    return Response.json(
      { error: "Only PDF and DOCX documents are supported." },
      { status: 415 },
    );
  }

  const { data: caseRow } = await supabase
    .from("cases")
    .select("id")
    .eq("id", caseId)
    .eq("firm_id", lawyer.firm_id)
    .single();

  if (!caseRow) {
    return Response.json({ error: "Case not found" }, { status: 404 });
  }

  const fileBuffer = Buffer.from(await file.arrayBuffer());
  let extractedText: string;
  try {
    extractedText = await extractDocumentTextFromBuffer(fileBuffer, file.type);
  } catch (error) {
    if (error instanceof DocumentProcessingError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    console.error("Document validation failed", error);
    return Response.json(
      { error: "The document could not be processed." },
      { status: 422 },
    );
  }

  const originalName = file.name
    .replace(/[\\/\0-\x1f\x7f]/g, "_")
    .slice(0, 200);
  const storagePath = `${lawyer.firm_id}/${caseId}/${randomUUID()}-${originalName}`;
  let storageClient: ReturnType<typeof createAdminClient>;
  try {
    storageClient = createAdminClient();
  } catch (error) {
    console.error("Document upload storage is not configured", error);
    return Response.json(
      { error: "Document upload is not configured" },
      { status: 503 },
    );
  }

  const { error: storageError } = await storageClient.storage
    .from("cases_files")
    .upload(storagePath, fileBuffer, { contentType: file.type });

  if (storageError) {
    return Response.json({ error: storageError.message }, { status: 500 });
  }

  const { data: fileRecord, error: fileRecordError } = await supabase
    .from("files")
    .insert({
      related_case: caseId,
      firm_id: lawyer.firm_id,
      storage_path: storagePath,
      original_name: originalName,
      mime_type: file.type,
      size_bytes: file.size,
      parse_status: extractedText.length >= 200 ? "extraido" : "sin_texto",
      extracted_chars: extractedText.length,
      added_by: lawyer.id,
    })
    .select("id")
    .single();

  if (fileRecordError || !fileRecord) {
    const { error: cleanupError } = await storageClient.storage
      .from("cases_files")
      .remove([storagePath]);
    if (cleanupError) {
      console.error("Failed to remove orphaned uploaded document", cleanupError);
    }
    return Response.json(
      { error: fileRecordError?.message ?? "Failed to save file record" },
      { status: 500 },
    );
  }

  return Response.json({ fileId: fileRecord.id });
}
