import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { getCurrentLawyer } from "@/utils/supabase/dal";
import { PRIORITY_LABELS } from "@/utils/tasks/labels";
import { UploadForm } from "./upload-form";
import { TaskRow } from "./task-row";
import { createTask } from "./actions";
import { Header } from "../../header";

export default async function CaseDetailPage(props: PageProps<"/cases/[id]">) {
  const { id } = await props.params;
  const caseId = Number(id);

  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const lawyer = await getCurrentLawyer(supabase);

  if (!lawyer) {
    notFound();
  }

  const { data: caseRow } = await supabase
    .from("cases")
    .select("id, title, reference_code, case_state(state)")
    .eq("id", caseId)
    .eq("firm_id", lawyer.firm_id)
    .single();

  if (!caseRow) {
    notFound();
  }

  const [{ data: files }, { data: tasks }] = await Promise.all([
    supabase
      .from("files")
      .select("id, original_name, parse_status, extracted_chars, created_at")
      .eq("related_case", caseId)
      .eq("firm_id", lawyer.firm_id)
      .order("created_at", { ascending: false }),
    supabase
      .from("tasks")
      .select(
        "id, title, description, due_date, priority, status, source_excerpt, confidence, created_by_ai",
      )
      .eq("case_id", caseId)
      .eq("firm_id", lawyer.firm_id)
      .order("created_at", { ascending: false }),
  ]);

  const proposedTasks = tasks?.filter((t) => t.status === "propuesta") ?? [];
  const otherTasks = tasks?.filter((t) => t.status !== "propuesta") ?? [];

  return (
    <div className="flex flex-1 flex-col">
      <Header />
      <div className="flex flex-1 flex-col gap-6 bg-zinc-50 px-6 py-10 dark:bg-black sm:px-16">
        <div>
          <h1 className="text-2xl font-semibold text-black dark:text-zinc-50">
            {caseRow.title}
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            {caseRow.reference_code} ·{" "}
            {(caseRow.case_state as unknown as { state: string } | null)?.state ?? "unknown"}
          </p>
        </div>

        <UploadForm caseId={caseId} />

        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-medium text-black dark:text-zinc-50">
            Files
          </h2>
          <div className="flex flex-col divide-y divide-black/[.08] rounded-lg border border-black/[.08] bg-white dark:divide-white/[.145] dark:border-white/[.145] dark:bg-zinc-950">
            {files?.length ? (
              files.map((f) => (
                <div key={f.id} className="flex items-center justify-between px-5 py-3">
                  <span className="text-sm text-black dark:text-zinc-50">
                    {f.original_name}
                  </span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    {f.parse_status}
                  </span>
                </div>
              ))
            ) : (
              <p className="px-5 py-3 text-sm text-zinc-500 dark:text-zinc-400">
                No files uploaded yet.
              </p>
            )}
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-medium text-black dark:text-zinc-50">
            New task
          </h2>
          <form
            action={createTask.bind(null, caseId)}
            className="flex flex-col gap-2 rounded-lg border border-black/[.08] bg-white p-5 dark:border-white/[.145] dark:bg-zinc-950"
          >
            <input
              name="title"
              placeholder="Title"
              required
              className="rounded border border-black/[.08] bg-white px-3 py-1.5 text-sm text-black dark:border-white/[.145] dark:bg-black dark:text-zinc-50"
            />
            <textarea
              name="description"
              placeholder="Description (optional)"
              rows={2}
              className="rounded border border-black/[.08] bg-white px-3 py-1.5 text-sm text-black dark:border-white/[.145] dark:bg-black dark:text-zinc-50"
            />
            <div className="flex flex-wrap gap-2">
              <input
                type="date"
                name="due_date"
                className="rounded border border-black/[.08] bg-white px-3 py-1.5 text-sm text-black dark:border-white/[.145] dark:bg-black dark:text-zinc-50"
              />
              <select
                name="priority"
                defaultValue="media"
                className="rounded border border-black/[.08] bg-white px-3 py-1.5 text-sm text-black dark:border-white/[.145] dark:bg-black dark:text-zinc-50"
              >
                {Object.entries(PRIORITY_LABELS).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="rounded-full bg-foreground px-5 py-1.5 text-sm font-medium text-background transition-colors hover:bg-[#383838] dark:hover:bg-[#ccc]"
              >
                Add task
              </button>
            </div>
          </form>
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-medium text-black dark:text-zinc-50">
            Needs review
          </h2>
          <div className="flex flex-col gap-3">
            {proposedTasks.length ? (
              proposedTasks.map((t) => (
                <TaskRow key={t.id} task={t} caseId={caseId} />
              ))
            ) : (
              <p className="rounded-lg border border-dashed border-black/[.08] px-5 py-3 text-sm text-zinc-500 dark:border-white/[.145] dark:text-zinc-400">
                No proposed tasks awaiting review.
              </p>
            )}
          </div>
        </section>

        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-medium text-black dark:text-zinc-50">
            Tasks
          </h2>
          <div className="flex flex-col gap-3">
            {otherTasks.length ? (
              otherTasks.map((t) => (
                <TaskRow key={t.id} task={t} caseId={caseId} />
              ))
            ) : (
              <p className="rounded-lg border border-dashed border-black/[.08] px-5 py-3 text-sm text-zinc-500 dark:border-white/[.145] dark:text-zinc-400">
                No tasks yet.
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
