import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const MIN_QUERY_LENGTH = 3;
const MAX_QUERY_LENGTH = 80;

function sanitizeAndValidateQuery(raw: unknown): string | null {
  if (typeof raw !== "string") return null;

  // Poista ohjausmerkit ja tiivistä peräkkäiset välilyönnit
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length < MIN_QUERY_LENGTH || cleaned.length > MAX_QUERY_LENGTH) {
    return null;
  }

  // Ohita URL-osoitteet ja pelkät numerot / roskamerkit
  if (/https?:\/\/|www\./i.test(cleaned)) {
    return null;
  }

  // Vaadi vähintään 2 kirjainta (Unicode-kirjaimet ä, ö, å mukaan lukien)
  const letters = cleaned.match(/\p{L}/gu) ?? [];
  if (letters.length < 2) {
    return null;
  }

  // Hylkää pelkkä yhden merkin toisto (esim. "aaaa", "xxxxx")
  const compact = cleaned.replace(/\s+/g, "").toLowerCase();
  if (/^(.)\1{2,}$/u.test(compact)) {
    return null;
  }

  // Hylkää syötteet, joissa yli 20 % on erikois-/roskamerkkejä
  const allowedChars = cleaned.match(/[\p{L}\p{N}\s.&'\-()]/gu) ?? [];
  if (allowedChars.length / cleaned.length < 0.8) {
    return null;
  }

  return cleaned;
}

function getSupabaseClient() {
  // Käytä ensisijaisesti samaa julkista palvelinasiakasta kuin etusivu (`src/lib/data.ts`),
  // ja varalla projektin admin-asiakasta jos vain service-role on asetettu.
  const serverClient = createServerSupabaseClient();
  if (serverClient) return serverClient;

  try {
    return createAdminSupabaseClient();
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  try {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ ok: false, ignored: true }, { status: 400 });
    }

    const rawQuery =
      typeof body === "object" && body !== null
        ? (body as { query?: unknown }).query
        : undefined;

    const query = sanitizeAndValidateQuery(rawQuery);
    if (!query) {
      return NextResponse.json({ ok: false, ignored: true }, { status: 200 });
    }

    const supabase = getSupabaseClient();
    if (!supabase) {
      const msg = "Supabase client is not configured";
      console.error("search-miss error:", msg);
      return NextResponse.json({ ok: false, error: msg }, { status: 500 });
    }

    const { error } = await supabase.rpc("log_missing_search", {
      p_query: query,
    });

    if (error) {
      console.error("search-miss error:", error);
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true, logged: true }, { status: 200 });
  } catch (err) {
    console.error("search-miss error:", err);
    const message =
      err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
