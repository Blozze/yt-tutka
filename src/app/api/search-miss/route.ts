import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

const MIN_QUERY_LENGTH = 3;
const MAX_QUERY_LENGTH = 80;

function sanitizeAndValidateQuery(raw: unknown): {
  query: string;
  normalizedQuery: string;
} | null {
  if (typeof raw !== "string") return null;

  // Poista ohjausmerkit ja tiivistä peräkkäiset välilyönnit
  const cleaned = raw
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (cleaned.length < MIN_QUERY_LENGTH || cleaned.length > MAX_QUERY_LENGTH) {
    return null;
  }

  // Ohita URL-osoitteet ja pelkät numerot / Y-tunnus-pätkät / roskamerkit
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

  // Hylkää syötteet, joissa yli puolet on erikois-/roskamerkkejä
  const allowedChars = cleaned.match(/[\p{L}\p{N}\s.&'\-()]/gu) ?? [];
  if (allowedChars.length / cleaned.length < 0.8) {
    return null;
  }

  return {
    query: cleaned,
    normalizedQuery: cleaned.toLowerCase(),
  };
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

    const validated = sanitizeAndValidateQuery(rawQuery);
    if (!validated) {
      return NextResponse.json({ ok: false, ignored: true }, { status: 200 });
    }

    let supabase;
    try {
      supabase = createAdminSupabaseClient();
    } catch {
      // Demo-tila ilman Supabase-avaimia: ohita hiljaisesti
      return NextResponse.json({ ok: false, skipped: true }, { status: 200 });
    }

    const { query, normalizedQuery } = validated;
    const nowIso = new Date().toISOString();

    const { data: existing, error: selectError } = await supabase
      .from("missing_searches")
      .select("normalized_query, search_count")
      .eq("normalized_query", normalizedQuery)
      .maybeSingle();

    if (selectError) {
      return NextResponse.json(
        { ok: false, logged: false },
        { status: 200 }
      );
    }

    if (existing) {
      const nextCount = (Number(existing.search_count) || 0) + 1;
      const { error: updateError } = await supabase
        .from("missing_searches")
        .update({
          search_count: nextCount,
          last_searched_at: nowIso,
        })
        .eq("normalized_query", normalizedQuery);

      if (updateError) {
        return NextResponse.json(
          { ok: false, logged: false },
          { status: 200 }
        );
      }

      return NextResponse.json({
        ok: true,
        logged: true,
        search_count: nextCount,
      });
    }

    const { error: insertError } = await supabase
      .from("missing_searches")
      .insert({
        query,
        normalized_query: normalizedQuery,
        search_count: 1,
        last_searched_at: nowIso,
      });

    // Jos rinnakkainen pyyntö ehti lisätä saman hakusanan (23505), kasvata laskuria
    if (insertError && insertError.code === "23505") {
      const { data: retryRow } = await supabase
        .from("missing_searches")
        .select("search_count")
        .eq("normalized_query", normalizedQuery)
        .maybeSingle();

      if (retryRow) {
        await supabase
          .from("missing_searches")
          .update({
            search_count: (Number(retryRow.search_count) || 0) + 1,
            last_searched_at: nowIso,
          })
          .eq("normalized_query", normalizedQuery);
      }
      return NextResponse.json({ ok: true, logged: true });
    }

    if (insertError) {
      return NextResponse.json(
        { ok: false, logged: false },
        { status: 200 }
      );
    }

    return NextResponse.json({
      ok: true,
      logged: true,
      search_count: 1,
    });
  } catch {
    return NextResponse.json({ ok: false, logged: false }, { status: 200 });
  }
}
