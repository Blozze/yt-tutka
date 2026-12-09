import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Ylläpitäjän Supabase-client service-role-avaimella.
 * Käytä VAIN palvelinpuolella (API-reitit, cron-dataputki, seed-skriptit).
 * Älä koskaan tuo tätä tiedostoa Client Componentiin.
 */
export function createAdminSupabaseClient(): SupabaseClient {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error(
      "Supabase admin -ympäristömuuttujat puuttuvat: SUPABASE_URL (tai NEXT_PUBLIC_SUPABASE_URL) ja SUPABASE_SERVICE_ROLE_KEY vaaditaan."
    );
  }

  return createClient(url, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}
