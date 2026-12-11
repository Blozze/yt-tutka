import type { SupabaseClient } from "@supabase/supabase-js";
import { applyPredictiveTempRules } from "@/lib/scoring";
import { getTempStyle } from "@/lib/temperature";
import type { SignalEventType, SignalSourceType } from "@/types/database";

/**
 * Kutsuu Supabasen `recalculate_company_temp(p_company_id uuid)` -RPC-funktiota
 * ja soveltaa sen päälle ennakoivan YT-tutkan säännöt:
 * - `YT päättyneet` (hallitseva tila): yläraja 45° (30–45°)
 * - Ennakoivat signaalit (tulosvaroitus, säästö-/kannattavuusohjelma, heikentyneet näkymät): 65–85°
 * - 80–100° varattu aktiivisille muutosneuvotteluille, neuvottelukutsuille ja vakaville tulosvaroituksille.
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

  let rawTemp: number | null = typeof data === "number" ? data : null;

  // Hae yrityksen nykyinen lämpötila (ellei RPC palauttanut numeroa) sekä 12 kk signaalit
  const since12mIso = new Date(
    Date.now() - 365 * 24 * 60 * 60 * 1000
  ).toISOString();

  const [companyRes, signalsRes] = await Promise.all([
    supabase
      .from("companies")
      .select("current_temp, status_label")
      .eq("id", companyId)
      .maybeSingle(),
    supabase
      .from("signals")
      .select("source_type, event_type, severity, published_at, title, ai_summary")
      .eq("company_id", companyId)
      .gte("published_at", since12mIso)
      .order("published_at", { ascending: false })
      .limit(100),
  ]);

  if (rawTemp === null && typeof companyRes.data?.current_temp === "number") {
    rawTemp = companyRes.data.current_temp;
  }

  if (rawTemp === null) {
    return { temp: null, error: null };
  }

  const signals = (signalsRes.data ?? []) as Array<{
    source_type: SignalSourceType;
    event_type: SignalEventType;
    severity: number;
    published_at: string;
    title: string;
    ai_summary: string;
  }>;

  const existingStatusLabel =
    typeof companyRes.data?.status_label === "string"
      ? companyRes.data.status_label
      : null;

  const adjusted = applyPredictiveTempRules(
    rawTemp,
    signals,
    Date.now(),
    existingStatusLabel
  );
  const finalTemp = adjusted.isConcluded
    ? Math.min(adjusted.temp, 45)
    : adjusted.temp;
  const nextStatusLabel =
    adjusted.statusLabelOverride ?? getTempStyle(finalTemp).shortLabel;

  // Tallenna korjattu ennakoiva lämpötila ja tilateksti takaisin kantaan, jos arvo muuttui tai tila on YT päättyneet
  if (finalTemp !== rawTemp || adjusted.isConcluded) {
    const todayDate = new Date().toISOString().slice(0, 10);

    await Promise.all([
      supabase
        .from("companies")
        .update({
          current_temp: finalTemp,
          status_label: nextStatusLabel,
          updated_at: new Date().toISOString(),
        })
        .eq("id", companyId),
      supabase.from("temperature_snapshots").upsert(
        {
          company_id: companyId,
          snapshot_date: todayDate,
          temp: finalTemp,
        },
        { onConflict: "company_id,snapshot_date" }
      ),
    ]);
  }

  return {
    temp: finalTemp,
    error: null,
  };
}
