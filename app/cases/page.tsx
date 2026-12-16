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
      <div className="flex flex-1 flex-col gap-6 bg-zinc-50 px-6 py-10 dark:bg-black sm:px-16">
        <h1 className="text-2xl font-semibold text-black dark:text-zinc-50">
          Cases
        </h1>

        <div className="flex flex-col divide-y divide-black/[.08] rounded-lg border border-black/[.08] bg-white dark:divide-white/[.145] dark:border-white/[.145] dark:bg-zinc-950">
          {cases?.map((c) => (
            <Link
              key={c.id}
              href={`/cases/${c.id}`}
              className="flex flex-col gap-1 px-5 py-4 transition-colors hover:bg-black/[.02] dark:hover:bg-white/[.04]"
            >
              <div className="flex items-center justify-between gap-4">
                <span className="font-medium text-black dark:text-zinc-50">
                  {c.title}
                </span>
                <span className="text-xs text-zinc-500 dark:text-zinc-400">
                  {c.reference_code}
                </span>
              </div>
              <div className="flex items-center gap-2 text-sm text-zinc-500 dark:text-zinc-400">
                <span>{(c.case_state as unknown as { state: string } | null)?.state ?? "unknown"}</span>
                <span>·</span>
                <span>{(c.lawyers as unknown as { full_name: string } | null)?.full_name ?? "Unassigned"}</span>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
