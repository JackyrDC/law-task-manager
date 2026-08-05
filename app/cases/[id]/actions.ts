"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { getCurrentLawyer } from "@/utils/supabase/dal";

export type TaskPriority = "alta" | "media" | "baja";
export type TaskStatus = "propuesta" | "aceptada" | "descartada" | "completada";

type CreateFileInput = {
  caseId: number;
  storagePath: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  parseStatus: "extraido" | "sin_texto";
  extractedChars: number;
};

export async function createFile(input: CreateFileInput) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const lawyer = await getCurrentLawyer(supabase);

  if (!lawyer) {
    throw new Error("Not authenticated");
  }

  const { data, error } = await supabase
    .from("files")
    .insert({
      related_case: input.caseId,
      firm_id: lawyer.firm_id,
      storage_path: input.storagePath,
      original_name: input.originalName,
      mime_type: input.mimeType,
      size_bytes: input.sizeBytes,
      parse_status: input.parseStatus,
      extracted_chars: input.extractedChars,
      added_by: lawyer.id,
    })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "Failed to create file");
  }

  revalidatePath(`/cases/${input.caseId}`);

  return { fileId: data.id as number };
}

export async function createTask(caseId: number, formData: FormData) {
  const title = String(formData.get("title") ?? "").trim();
  if (!title) {
    throw new Error("Title is required");
  }
  const description = String(formData.get("description") ?? "").trim();
  const dueDate = String(formData.get("due_date") ?? "").trim();
  const priority = String(formData.get("priority") ?? "media") as TaskPriority;
  const status = String(formData.get("status") ?? "aceptada") as TaskStatus;

  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const lawyer = await getCurrentLawyer(supabase);

  if (!lawyer) {
    throw new Error("Not authenticated");
  }

  const { error } = await supabase.from("tasks").insert({
    firm_id: lawyer.firm_id,
    case_id: caseId,
    title,
    description: description || null,
    due_date: dueDate || null,
    priority,
    status,
    created_by_ai: false,
  });

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath(`/cases/${caseId}`);
}

export async function updateTask(
  taskId: string,
  caseId: number,
  input: {
    title: string;
    description: string | null;
    dueDate: string | null;
    priority: TaskPriority;
  },
) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  const { error } = await supabase
    .from("tasks")
    .update({
      title: input.title,
      description: input.description,
      due_date: input.dueDate,
      priority: input.priority,
    })
    .eq("id", taskId);

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath(`/cases/${caseId}`);
}

export async function updateTaskStatus(
  taskId: string,
  caseId: number,
  status: TaskStatus,
) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  const { error } = await supabase
    .from("tasks")
    .update({ status })
    .eq("id", taskId);

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath(`/cases/${caseId}`);
}

export async function deleteTask(taskId: string, caseId: number) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);

  const { error } = await supabase.from("tasks").delete().eq("id", taskId);

  if (error) {
    throw new Error(error.message);
  }

  revalidatePath(`/cases/${caseId}`);
}
