import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/**
 * Palauttaa Supabasen palvelinpuolen osoitteen (Cloud Runin ajonaikainen
 * SUPABASE_URL ensisijaisena, NEXT_PUBLIC_SUPABASE_URL paikallisena varana).
 */
export function getSupabaseUrl(): string | undefined {
  return process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
}

/**
 * Palauttaa Supabasen julkisen anon-avaimen (Cloud Runin ajonaikainen
 * SUPABASE_ANON_KEY ensisijaisena, NEXT_PUBLIC_SUPABASE_ANON_KEY paikallisena varana).
 */
export function getSupabaseAnonKey(): string | undefined {
  return (
    process.env.SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );
}

/**
 * Julkinen palvelinpuolen Supabase-client (anon-avain, vain luku RLS:n puitteissa).
 * Palauttaa null, jos ympäristömuuttujia ei ole vielä asetettu (esim. build).
 */
export function createServerSupabaseClient(): SupabaseClient | null {
  const url = getSupabaseUrl();
  const anonKey = getSupabaseAnonKey();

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
  return Boolean(getSupabaseUrl() && getSupabaseAnonKey());
}
