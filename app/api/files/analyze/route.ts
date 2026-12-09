import { cookies } from "next/headers";
import { createClient } from "@/utils/supabase/server";
import { getCurrentLawyer } from "@/utils/supabase/dal";
import { extractTasksFromText } from "@/utils/ai/extract-tasks";

export async function POST(request: Request) {
  const body = await request.json();
  const fileId = Number(body?.fileId);
  const text = typeof body?.text === "string" ? body.text : "";

  if (!fileId || !text) {
    return Response.json({ error: "fileId and text are required" }, { status: 400 });
  }

  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const lawyer = await getCurrentLawyer(supabase);

  if (!lawyer) {
    return Response.json({ error: "Not authenticated" }, { status: 401 });
  }

  const { data: file } = await supabase
    .from("files")
    .select("id, related_case")
    .eq("id", fileId)
    .single();

  if (!file) {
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
