import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { getCurrentLawyer } from "@/utils/supabase/dal";
import { extractTasksFromText } from "@/utils/ai/extract-tasks";

export async function POST(request: Request) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const lawyer = await getCurrentLawyer(supabase);

  if (!lawyer) {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const fileId =
    typeof body === "object" &&
    body !== null &&
    "fileId" in body &&
    (typeof body.fileId === "number" || typeof body.fileId === "string")
      ? Number(body.fileId)
      : NaN;
  const text =
    typeof body === "object" &&
    body !== null &&
    "text" in body &&
    typeof body.text === "string"
      ? body.text
      : "";

  if (!Number.isSafeInteger(fileId) || fileId <= 0 || !text) {
    return Response.json({ error: "fileId and text are required" }, { status: 400 });
  }

  const { data: file } = await supabase
    .from("files")
    .select("id, related_case, firm_id")
    .eq("id", fileId)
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

  let proposedTasks: Awaited<ReturnType<typeof extractTasksFromText>>;
  try {
    proposedTasks = await extractTasksFromText(text);
  } catch (error) {
    console.error("Task extraction failed", error);
    return Response.json(
      {
        error:
          error instanceof Error ? error.message : "Task extraction failed.",
      },
      { status: 502 },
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
