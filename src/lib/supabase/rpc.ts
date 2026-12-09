import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Kutsuu Supabasen `recalculate_company_temp(p_company_id uuid)` -RPC-funktiota.
 */
export async function recalculateCompanyTemp(
  supabase: SupabaseClient,
  companyId: string
): Promise<{ temp: number | null; error: string | null }> {
  const { data, error } = await supabase.rpc("recalculate_company_temp", {
    p_company_id: companyId,
  });

  if (error) {
    return { temp: null, error: error.message };
  }

  return {
    temp: typeof data === "number" ? data : null,
    error: null,
  };
}
