"use server";

import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { createClient } from "@/utils/supabase/server";
import { getCurrentLawyer } from "@/utils/supabase/dal";

export type TaskPriority = "alta" | "media" | "baja";
export type TaskStatus = "propuesta" | "aceptada" | "descartada" | "completada";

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

  if (!Number.isSafeInteger(caseId) || caseId <= 0) {
    throw new Error("Invalid case");
  }

  const { data: caseRow } = await supabase
    .from("cases")
    .select("id")
    .eq("id", caseId)
    .eq("firm_id", lawyer.firm_id)
    .maybeSingle();

  if (!caseRow) {
    throw new Error("Case not found or not authorized");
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
  const lawyer = await getCurrentLawyer(supabase);

  if (!lawyer) {
    throw new Error("Not authenticated");
  }

  const { data, error } = await supabase
    .from("tasks")
    .update({
      title: input.title,
      description: input.description,
      due_date: input.dueDate,
      priority: input.priority,
    })
    .eq("id", taskId)
    .eq("case_id", caseId)
    .eq("firm_id", lawyer.firm_id)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!data) {
    throw new Error("Task not found or not authorized");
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
  const lawyer = await getCurrentLawyer(supabase);

  if (!lawyer) {
    throw new Error("Not authenticated");
  }

  const { data, error } = await supabase
    .from("tasks")
    .update({ status })
    .eq("id", taskId)
    .eq("case_id", caseId)
    .eq("firm_id", lawyer.firm_id)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!data) {
    throw new Error("Task not found or not authorized");
  }

  revalidatePath(`/cases/${caseId}`);
}

export async function deleteTask(taskId: string, caseId: number) {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const lawyer = await getCurrentLawyer(supabase);

  if (!lawyer) {
    throw new Error("Not authenticated");
  }

  const { data, error } = await supabase
    .from("tasks")
    .delete()
    .eq("id", taskId)
    .eq("case_id", caseId)
    .eq("firm_id", lawyer.firm_id)
    .select("id")
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }
  if (!data) {
    throw new Error("Task not found or not authorized");
  }

  revalidatePath(`/cases/${caseId}`);
}
