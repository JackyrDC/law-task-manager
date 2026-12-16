import { createHash, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { createAdminClient } from "@/utils/supabase/admin";
import { getCurrentLawyer } from "@/utils/supabase/dal";

const MAX_DOCUMENTS_PER_HOUR = 3;
const ALLOWED_MIME_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
]);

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
    formData = await request.formData();
  } catch {
    return Response.json({ error: "Invalid upload request" }, { status: 400 });
  }

  const caseIdValue = formData.get("caseId");
  const extractedCharsValue = formData.get("extractedChars");
  const file = formData.get("file");
  const caseId =
    typeof caseIdValue === "string" && /^\d+$/.test(caseIdValue)
      ? Number(caseIdValue)
      : NaN;
  const extractedChars =
    typeof extractedCharsValue === "string" &&
    /^\d+$/.test(extractedCharsValue)
      ? Number(extractedCharsValue)
      : NaN;

  if (
    !Number.isSafeInteger(caseId) ||
    caseId <= 0 ||
    !Number.isSafeInteger(extractedChars) ||
    extractedChars < 0 ||
    !(file instanceof File) ||
    !file.name ||
    !ALLOWED_MIME_TYPES.has(file.type)
  ) {
    return Response.json({ error: "Invalid upload data" }, { status: 400 });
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
    .upload(storagePath, file, { contentType: file.type });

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
      parse_status: extractedChars >= 200 ? "extraido" : "sin_texto",
      extracted_chars: extractedChars,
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
