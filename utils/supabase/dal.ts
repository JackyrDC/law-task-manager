import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export type CurrentLawyer = {
  id: number;
  firm_id: string;
  full_name: string | null;
  role: string | null;
  firm_name: string | null;
};

export async function getCurrentLawyer(
  supabase: SupabaseClient,
): Promise<CurrentLawyer | null> {
  const { data: userData } = await supabase.auth.getUser();
  const user = userData.user;
  if (!user) return null;

  const { data: lawyer } = await supabase
    .from("lawyers")
    .select("id, firm_id, full_name, role, firms(name)")
    .eq("user_id", user.id)
    .single();

  if (!lawyer) return null;

  return {
    id: lawyer.id,
    firm_id: lawyer.firm_id,
    full_name: lawyer.full_name,
    role: lawyer.role,
    firm_name: (lawyer.firms as unknown as { name: string } | null)?.name ?? null,
  };
}
