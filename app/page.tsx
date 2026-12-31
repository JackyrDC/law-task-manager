import { cookies } from "next/headers";
import Link from "next/link";
import { createClient } from "@/utils/supabase/server";
import { getCurrentLawyer } from "@/utils/supabase/dal";
import { Header } from "./header";

export default async function Home() {
  const cookieStore = await cookies();
  const supabase = createClient(cookieStore);
  const lawyer = await getCurrentLawyer(supabase);

  return (
    <div className="flex flex-1 flex-col">
      <Header />
      <main className="page-frame page-content">
        <p className="eyebrow">Workspace overview</p>
        <div className="bento-grid">
          <section className="bento-card hero-card bento-span-8">
            <p className="eyebrow">Your legal workspace</p>
            <h1 className="page-title">
              Welcome back, {lawyer?.full_name ?? "Counsel"}
            </h1>
            <p className="page-subtitle">
              Keep your cases, documents, and next steps in one clear view.
            </p>
            <Link href="/cases" className="button-primary mt-7 w-fit">
              Browse cases
            </Link>
          </section>

          <section className="bento-card bento-span-4 flex flex-col justify-between gap-8">
            <div>
              <p className="eyebrow">Your firm</p>
              <h2 className="card-title text-2xl">
                {lawyer?.firm_name ?? "Firm details unavailable"}
              </h2>
            </div>
            <div>
              <p className="muted-text mb-1 text-sm">Signed in as</p>
              <p className="font-medium">{lawyer?.role ?? "Role unavailable"}</p>
            </div>
          </section>

          <Link
            href="/cases"
            className="bento-card bento-span-12 flex flex-col justify-between gap-5 transition-colors hover:bg-[var(--surface-solid)] sm:flex-row sm:items-center"
          >
            <div>
              <p className="eyebrow">Case management</p>
              <h2 className="card-title text-xl">Open your case list</h2>
              <p className="page-subtitle">
                Review documents and keep case tasks moving forward.
              </p>
            </div>
            <span className="button-secondary w-fit">View cases</span>
          </Link>
        </div>
      </main>
    </div>
  );
}
