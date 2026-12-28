import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";

export const COMPANIES_PAGE_SIZE = 1000;

/**
 * Hakee kaikki rivit `companies`-taulusta 1 000 rivin erissä kiinteällä
 * `.order("id", { ascending: true }).range(from, to)` -sivutuksella,
 * jotta PostgREST:n 1 000 rivin oletusraja ei katkaise tuloksia.
 */
export async function fetchAllCompanies<T = Record<string, unknown>>(
  supabase: SupabaseClient,
  select: string
): Promise<
  { data: T[]; error: null } | { data: null; error: PostgrestError }
> {
  const allRows: T[] = [];
  let from = 0;

  while (true) {
    const to = from + COMPANIES_PAGE_SIZE - 1;
    const { data, error } = await supabase
      .from("companies")
      .select(select)
      .order("id", { ascending: true })
      .range(from, to);

    if (error) {
      return { data: null, error };
    }

    const batch = (data ?? []) as unknown as T[];
    allRows.push(...batch);

    if (batch.length < COMPANIES_PAGE_SIZE) {
      break;
    }

    from += COMPANIES_PAGE_SIZE;
  }

  return { data: allRows, error: null };
}
