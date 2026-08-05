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
      <div className="flex flex-1 flex-col items-center justify-center gap-6 bg-zinc-50 dark:bg-black">
        <div className="flex flex-col items-center gap-1 text-center">
          <p className="text-sm text-zinc-500 dark:text-zinc-400">Signed in as</p>
          <h1 className="text-2xl font-semibold text-black dark:text-zinc-50">
            {lawyer?.full_name ?? "Unknown lawyer"}
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            {lawyer?.firm_name ?? "Unknown firm"} · {lawyer?.role ?? "no role"}
          </p>
        </div>

        <Link
          href="/cases"
          className="rounded-full bg-foreground px-5 py-2 text-sm font-medium text-background transition-colors hover:bg-[#383838] dark:hover:bg-[#ccc]"
        >
          View cases
        </Link>
      </div>
    </div>
  );
}
