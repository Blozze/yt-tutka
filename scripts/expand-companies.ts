import dotenv from "dotenv";

// Lataa ympäristömuuttujat .env.local-tiedostosta ennen Supabase-clientin alustusta
dotenv.config({ path: ".env.local" });
dotenv.config(); // fallback .env

import { createAdminSupabaseClient } from "../src/lib/supabase/admin";
import { fetchAllCompanies } from "../src/lib/supabase/companies";
import { EXPANDED_EMPLOYERS } from "../src/lib/expanded-employers";

async function main() {
  console.log("🚀 YT-tutka.fi — Turvallinen työnantajalistauksen laajennus...");

  const supabase = createAdminSupabaseClient();

  // 1. Hae nykyiset yritykset kannasta (slug + business_id), jotta emme koske olemassa oleviin riveihin
  const { data: existingRows, error: fetchError } = await fetchAllCompanies<{
    slug: string;
    business_id: string | null;
    name: string;
  }>(supabase, "slug, business_id, name");

  if (fetchError) {
    throw new Error(`Nykyisten yritysten haku epäonnistui: ${fetchError.message}`);
  }

  const existingSlugs = new Set((existingRows ?? []).map((r) => r.slug));
  const existingBusinessIds = new Set(
    (existingRows ?? []).map((r) => r.business_id).filter(Boolean)
  );

  console.log(`📊 Kannassa ennestään: ${existingSlugs.size} työnantajaa.`);

  // 2. Suodata pois jo olemassa olevat (slug tai business_id) sekä mahdolliset sisäiset duplikaatit
  const seenSlugs = new Set<string>();
  const seenBids = new Set<string>();
  const toInsert = [];
  let skippedExisting = 0;

  for (const employer of EXPANDED_EMPLOYERS) {
    if (
      existingSlugs.has(employer.slug) ||
      existingBusinessIds.has(employer.business_id)
    ) {
      skippedExisting++;
      continue;
    }
    if (seenSlugs.has(employer.slug) || seenBids.has(employer.business_id)) {
      console.warn(
        `⚠️ Ohitetaan sisäinen duplikaatti listassa: ${employer.name} (${employer.slug} / ${employer.business_id})`
      );
      continue;
    }
    seenSlugs.add(employer.slug);
    seenBids.add(employer.business_id);
    toInsert.push({
      business_id: employer.business_id,
      name: employer.name,
      slug: employer.slug,
      aliases: employer.aliases,
      industry: employer.industry,
      employee_count_band: employer.employee_count_band,
      current_temp: 10,
      temp_delta_24h: 0,
      status_label: "Vakaa",
    });
  }

  console.log(
    `📦 Uusia lisättäviä työnantajia: ${toInsert.length} (ohitettu ennestään kannassa: ${skippedExisting}).`
  );

  if (toInsert.length === 0) {
    console.log("✅ Kaikki laajennuslistan työnantajat löytyvät jo kannasta.");
    return;
  }

  // 3. Lisää erissä käyttäen `onConflict: 'slug', ignoreDuplicates: true` (ei muuta olemassa olevia rivejä)
  const chunkSize = 50;
  let insertedTotal = 0;

  for (let i = 0; i < toInsert.length; i += chunkSize) {
    const chunk = toInsert.slice(i, i + chunkSize);
    const { data: insertedRows, error: upsertError } = await supabase
      .from("companies")
      .upsert(chunk, { onConflict: "slug", ignoreDuplicates: true })
      .select("id, slug, name");

    if (upsertError) {
      throw new Error(
        `Erän ${i / chunkSize + 1} lisäys epäonnistui: ${upsertError.message}`
      );
    }

    insertedTotal += insertedRows?.length ?? 0;
  }

  // 4. Tarkista lopullinen määrä ja toimialajakauma
  const { data: finalRows, error: countError } = await fetchAllCompanies<{
    industry: string;
  }>(supabase, "industry");

  if (countError) {
    throw new Error(`Lopputarkistus epäonnistui: ${countError.message}`);
  }

  const byIndustry: Record<string, number> = {};
  for (const row of finalRows ?? []) {
    byIndustry[row.industry] = (byIndustry[row.industry] ?? 0) + 1;
  }

  console.log(
    `\n🎉 Laajennus valmis! Lisättiin ${insertedTotal} uutta työnantajaa. Kannassa yhteensä ${finalRows?.length ?? 0} työnantajaa.`
  );
  console.log("📈 Toimialajakauma:", JSON.stringify(byIndustry, null, 2));
}

main().catch((err) => {
  console.error("❌ Laajennusskripti keskeytyi virheeseen:", err);
  process.exit(1);
});
