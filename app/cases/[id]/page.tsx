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
      <main className="page-frame page-content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">Case workspace</p>
            <h1 className="page-title">{caseRow.title}</h1>
            <p className="page-subtitle">{caseRow.reference_code}</p>
          </div>
          <span className="pill">
            {(caseRow.case_state as unknown as { state: string } | null)?.state ?? "Unknown"}
          </span>
        </div>

        <div className="bento-grid">
          <section className="bento-span-7">
            <UploadForm caseId={caseId} />
          </section>

          <section className="bento-card bento-span-5">
            <div className="section-heading">
              <h2 className="section-title">Files</h2>
              <span className="pill">{files?.length ?? 0}</span>
            </div>
            {files?.length ? (
              <div className="stack-list">
                {files.map((file) => (
                  <div key={file.id} className="list-row">
                    <span className="min-w-0 break-all text-sm font-medium">
                      {file.original_name}
                    </span>
                    <span className="pill shrink-0">{file.parse_status}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="empty-state">No files uploaded yet.</p>
            )}
          </section>

          <section className="bento-card bento-span-12">
            <div className="section-heading">
              <div>
                <p className="eyebrow">Manual entry</p>
                <h2 className="section-title">Create a task</h2>
              </div>
            </div>
            <form
              action={createTask.bind(null, caseId)}
              className="flex flex-col gap-3"
            >
              <input
                name="title"
                placeholder="Task title"
                required
                className="field"
              />
              <textarea
                name="description"
                placeholder="Description (optional)"
                rows={3}
                className="field"
              />
              <div className="form-row">
                <label className="form-label">
                  Due date
                  <input type="date" name="due_date" className="field field-compact" />
                </label>
                <label className="form-label">
                  Priority
                  <select
                    name="priority"
                    defaultValue="media"
                    className="field field-compact"
                  >
                    {Object.entries(PRIORITY_LABELS).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="submit" className="button-primary self-end">
                  Add task
                </button>
              </div>
            </form>
          </section>

          <section className="bento-span-6">
            <div className="section-heading">
              <h2 className="section-title">Needs review</h2>
              <span className="pill">{proposedTasks.length}</span>
            </div>
            <div className="stack-list">
              {proposedTasks.length ? (
                proposedTasks.map((task) => (
                  <TaskRow key={task.id} task={task} caseId={caseId} />
                ))
              ) : (
                <p className="empty-state">No proposed tasks awaiting review.</p>
              )}
            </div>
          </section>

          <section className="bento-span-6">
            <div className="section-heading">
              <h2 className="section-title">Tasks</h2>
              <span className="pill">{otherTasks.length}</span>
            </div>
            <div className="stack-list">
              {otherTasks.length ? (
                otherTasks.map((task) => (
                  <TaskRow key={task.id} task={task} caseId={caseId} />
                ))
              ) : (
                <p className="empty-state">No tasks yet.</p>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
