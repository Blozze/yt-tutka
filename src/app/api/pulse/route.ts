import crypto from "crypto";
import { NextResponse } from "next/server";
import { recalculateCompanyTemp } from "@/lib/supabase/rpc";
import type { PulseSentiment } from "@/types/database";

function parseSentiment(raw: unknown): PulseSentiment | null {
  if (raw === 1 || raw === "1" || raw === "vakaa") return 1;
  if (raw === 2 || raw === "2" || raw === "kireaa") return 2;
  if (raw === 3 || raw === "3" || raw === "saastokuuri") return 3;
  return null;
}

function extractClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get("x-real-ip")?.trim();
  if (realIp) return realIp;
  return "127.0.0.1";
}

function buildIpHash(ip: string, dayKey: string): string {
  const salt =
    process.env.PULSE_HASH_SALT ||
    process.env.CRON_SECRET ||
    "yt-tutka-default-salt";
  return crypto
    .createHash("sha256")
    .update(`${ip}|${dayKey}|${salt}`)
    .digest("hex");
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const companyId = String(body?.companyId ?? "").trim();
    const sentiment = parseSentiment(body?.sentiment);

    if (!companyId || sentiment === null) {
      return NextResponse.json(
        {
          error:
            "Virheellinen yritys tai tunnetila-arvo (sallitut: 1 = Vakaa, 2 = Kireää, 3 = Säästökuuri).",
        },
        { status: 400 }
      );
    }

    // Esikatselutila ilman Supabase-tunnuksia
    const supabaseUrl =
      process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (
      !supabaseUrl ||
      !process.env.SUPABASE_SERVICE_ROLE_KEY ||
      companyId.startsWith("demo-")
    ) {
      return NextResponse.json({
        ok: true,
        demoMode: true,
        sentiment,
      });
    }

    const { createAdminSupabaseClient } = await import("@/lib/supabase/admin");
    const supabase = createAdminSupabaseClient();

    const ip = extractClientIp(request);
    const dayKey = new Date().toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
    const ipHash = buildIpHash(ip, dayKey);
    const since24hIso = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

    // Tarkista 24h rate-limit `community_pulses`-taulusta (`ip_hash` + `created_at`)
    const { data: existingVotes, error: checkError } = await supabase
      .from("community_pulses")
      .select("id")
      .eq("company_id", companyId)
      .eq("ip_hash", ipHash)
      .gte("created_at", since24hIso)
      .limit(1);

    if (checkError) {
      console.error("[/api/pulse] Rate-limit check error:", checkError);
      return NextResponse.json(
        { error: "Pulssi-äänen tarkistus epäonnistui." },
        { status: 500 }
      );
    }

    if (existingVotes && existingVotes.length > 0) {
      return NextResponse.json(
        {
          error:
            "Olet jo lähettänyt Pulssi-arvion tälle yritykselle tänään (rajoitus: max 1 ääni / yritys / 24h).",
        },
        { status: 429 }
      );
    }

    // Tallenna anonyymi ääni `community_pulses`-tauluun (`sentiment`: integer 1 | 2 | 3)
    const { error: insertError } = await supabase
      .from("community_pulses")
      .insert({
        company_id: companyId,
        sentiment,
        ip_hash: ipHash,
      });

    if (insertError) {
      if (insertError.code === "23505") {
        return NextResponse.json(
          {
            error:
              "Olet jo lähettänyt Pulssi-arvion tälle yritykselle tänään (rajoitus: max 1 ääni / yritys / 24h).",
          },
          { status: 429 }
        );
      }

      console.error("[/api/pulse] Insert error:", insertError);
      return NextResponse.json(
        { error: "Pulssi-äänen tallennus epäonnistui." },
        { status: 500 }
      );
    }

    // Kutsu `recalculate_company_temp(p_company_id uuid)`
    const { temp: newTemp, error: rpcError } = await recalculateCompanyTemp(
      supabase,
      companyId
    );

    if (rpcError) {
      console.error("[/api/pulse] RPC error:", rpcError);
    }

    return NextResponse.json({
      ok: true,
      sentiment,
      newTemp: typeof newTemp === "number" ? newTemp : undefined,
    });
  } catch (err) {
    console.error("[/api/pulse] Unexpected error:", err);
    return NextResponse.json(
      { error: "Virheellinen pyyntö." },
      { status: 400 }
    );
  }
}
