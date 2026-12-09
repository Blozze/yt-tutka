import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Julkinen palvelinpuolen Supabase-client (anon-avain, vain luku RLS:n puitteissa).
 * Palauttaa null, jos ympäristömuuttujia ei ole vielä asetettu (esim. esikatselu/build).
 */
export function createServerSupabaseClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    return null;
  }

  return createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}
