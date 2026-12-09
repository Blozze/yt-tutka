import dotenv from "dotenv";

// Lataa ympäristömuuttujat .env.local-tiedostosta ennen Supabase-clientin alustusta
dotenv.config({ path: ".env.local" });
dotenv.config(); // fallback .env

import { createAdminSupabaseClient } from "../src/lib/supabase/admin";
import { recalculateCompanyTemp } from "../src/lib/supabase/rpc";
import { SEED_COMPANIES, SEED_SIGNALS } from "../src/lib/seed-data";

async function main() {
  console.log("🚀 YT-tutka.fi — Aloitetaan tietokannan seedaus...");

  const supabase = createAdminSupabaseClient();

  // 1. Upsert 100 Suomen suurinta työnantajaa (tarkalleen olemassa olevien sarakkeiden mukaisesti)
  console.log(`📦 Lisätään / päivitetään ${SEED_COMPANIES.length} työnantajaa...`);

  const { data: upsertedCompanies, error: companyError } = await supabase
    .from("companies")
    .upsert(
      SEED_COMPANIES.map((c) => ({
        business_id: c.business_id,
        name: c.name,
        slug: c.slug,
        aliases: c.aliases,
        industry: c.industry,
        employee_count_band: c.employee_count_band,
      })),
      { onConflict: "slug" }
    )
    .select("id, slug, name");

  if (companyError) {
    throw new Error(`Yritysten seedaus epäonnistui: ${companyError.message}`);
  }

  const slugToId = new Map<string, string>();
  for (const row of upsertedCompanies ?? []) {
    slugToId.set(row.slug, row.id);
  }

  console.log(`✅ ${slugToId.size} yritystä tallennettu.`);

  // 2. Tyhjennä ensin vain aiemmat esimerkkisignaalit (ei yrityksiä eikä oikeita uutissignaaleja)
  console.log("🧹 Puhdistetaan aiemmat esimerkkisignaalit...");
  const { error: deleteError } = await supabase
    .from("signals")
    .delete()
    .like("source_url", "https://yt-tutka.fi/lahde/%");

  if (deleteError) {
    throw new Error(`Esimerkkisignaalien tyhjennys epäonnistui: ${deleteError.message}`);
  }

  // 3. Lisää realistiset esimerkkisignaalit 15 yritykselle (`source_url`, `event_type`, `ai_summary`)
  console.log(`📡 Lisätään ${SEED_SIGNALS.length} esimerkkisignaalia...`);

  const affectedCompanyIds = new Set<string>();
  const signalRows = SEED_SIGNALS.map((sig) => {
    const companyId = slugToId.get(sig.companySlug);
    if (!companyId) {
      throw new Error(`Yritystä slugilla "${sig.companySlug}" ei löytynyt!`);
    }
    affectedCompanyIds.add(companyId);

    const publishedAt = new Date(
      Date.now() - sig.daysAgo * 24 * 60 * 60 * 1000
    ).toISOString();

    return {
      company_id: companyId,
      source_type: sig.source_type,
      source_name: sig.source_name,
      source_url: sig.source_url,
      title: sig.title,
      event_type: sig.event_type,
      severity: sig.severity,
      confidence: sig.confidence,
      ai_summary: sig.ai_summary,
      published_at: publishedAt,
    };
  });

  const { error: signalError } = await supabase
    .from("signals")
    .upsert(signalRows, { onConflict: "source_url" });

  if (signalError) {
    throw new Error(`Signaalien seedaus epäonnistui: ${signalError.message}`);
  }

  console.log(`✅ Signaalit tallennettu ${affectedCompanyIds.size} yritykselle.`);

  // 3. Luo 12 kuukauden historiapisteet (`temperature_snapshots`: company_id, snapshot_date, temp)
  console.log("📈 Luodaan 12 kk historiapisteet (temperature_snapshots)...");
  const snapshotRows: Array<{
    company_id: string;
    snapshot_date: string;
    temp: number;
  }> = [];

  for (const companyId of affectedCompanyIds) {
    const companySignals = SEED_SIGNALS.filter(
      (s) => slugToId.get(s.companySlug) === companyId
    );
    const maxSeverity = Math.max(...companySignals.map((s) => s.severity));

    for (let monthsAgo = 11; monthsAgo >= 1; monthsAgo--) {
      const date = new Date();
      date.setMonth(date.getMonth() - monthsAgo);
      date.setDate(1);
      const isoDate = date.toISOString().slice(0, 10);

      const wave = Math.sin(monthsAgo * 1.1) * 7;
      const trend = ((12 - monthsAgo) / 12) * (maxSeverity * 0.52);
      const temp = Math.max(10, Math.min(88, Math.round(14 + trend + wave)));

      snapshotRows.push({
        company_id: companyId,
        snapshot_date: isoDate,
        temp,
      });
    }

    // Eilinen piste 24h muutosta (temp_delta_24h) varten
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
    const yesterdayTemp = Math.max(
      12,
      Math.min(82, Math.round(maxSeverity * 0.72))
    );
    snapshotRows.push({
      company_id: companyId,
      snapshot_date: yesterday,
      temp: yesterdayTemp,
    });
  }

  const { error: snapshotError } = await supabase
    .from("temperature_snapshots")
    .upsert(snapshotRows, { onConflict: "company_id,snapshot_date" });

  if (snapshotError) {
    console.warn(
      `⚠️ temperature_snapshots-upsertointi epäonnistui: ${snapshotError.message}`
    );
  }

  // 4. Kutsu recalculate_company_temp -RPC:tä päivittyneille yrityksille
  console.log("🌡️ Lasketaan yritysten lämpötilat recalculate_company_temp -RPC:llä...");

  let recalculatedCount = 0;
  for (const companyId of affectedCompanyIds) {
    const { temp, error: rpcError } = await recalculateCompanyTemp(
      supabase,
      companyId
    );

    if (rpcError) {
      throw new Error(
        `recalculate_company_temp epäonnistui yritykselle ${companyId}: ${rpcError}`
      );
    }

    recalculatedCount++;
    const name =
      upsertedCompanies?.find((c) => c.id === companyId)?.name ?? companyId;
    console.log(`   • ${name}: ${temp ?? "päivitetty"}°`);
  }

  console.log(
    `\n🎉 Seedaus valmis! ${slugToId.size} työnantajaa, ${signalRows.length} signaalia, ${recalculatedCount} lämpötilaa päivitetty.`
  );
}

main().catch((err) => {
  console.error("❌ Seed-skripti keskeytyi virheeseen:", err);
  process.exit(1);
});
