import { cookies } from "next/headers";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/utils/supabase/server";
import { getCurrentLawyer } from "@/utils/supabase/dal";
import { Header } from "../header";

export default async function CasesPage() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const lawyer = await getCurrentLawyer(supabase);

  if (!lawyer) {
    redirect("/login");
  }

  const { data: cases } = await supabase
    .from("cases")
    .select("id, title, reference_code, case_state(state), lawyers(full_name)")
    .eq("firm_id", lawyer.firm_id)
    .order("id");

  return (
    <div className="flex flex-1 flex-col">
      <Header />
      <main className="page-frame page-content">
        <div className="page-heading">
          <div>
            <p className="eyebrow">Workspace</p>
            <h1 className="page-title">Cases</h1>
            <p className="page-subtitle">
              Browse your firm&apos;s active matters and their next steps.
            </p>
          </div>
          <span className="pill">{cases?.length ?? 0} cases</span>
        </div>

        {cases?.length ? (
          <div className="case-grid">
            {cases.map((c) => (
              <Link
                key={c.id}
                href={`/cases/${c.id}`}
                className="case-card"
              >
                <div className="flex items-start justify-between gap-3">
                  <h2 className="card-title">{c.title}</h2>
                  <span className="pill shrink-0">
                    {(c.case_state as unknown as { state: string } | null)?.state ?? "Unknown"}
                  </span>
                </div>
                <div className="flex flex-col gap-1 text-sm">
                  <span className="font-medium">{c.reference_code}</span>
                  <span className="muted-text">
                    {(c.lawyers as unknown as { full_name: string } | null)?.full_name ?? "Unassigned"}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="glass-panel empty-state">
            No cases are available for this firm yet.
          </div>
        )}
      </main>
    </div>
  );
}
