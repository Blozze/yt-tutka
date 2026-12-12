import { createServerSupabaseClient } from "@/lib/supabase/server";
import { SEED_COMPANIES, SEED_SIGNALS } from "@/lib/seed-data";
import { getTempStyle } from "@/lib/temperature";
import { applyPredictiveTempRules } from "@/lib/scoring";
import { computeCompanyHistorySummary } from "@/lib/history";
import type {
  Company,
  CompanyHistoryResponse,
  CompanyWithMetrics,
  Industry,
  MacroHistoryPoint,
  PulseSummary,
  Signal,
  TemperatureSnapshot,
} from "@/types/database";

const COMPANY_SELECT =
  "id, business_id, name, slug, aliases, industry, employee_count_band, current_temp, temp_delta_24h, status_label, updated_at";

const SIGNAL_SELECT =
  "id, company_id, source_type, source_name, source_url, title, event_type, severity, confidence, ai_summary, published_at, created_at";

const SNAPSHOT_SELECT = "company_id, snapshot_date, temp";

function enrichCompanyMetrics(
  company: Company,
  companySignals: Pick<
    Signal,
    | "source_type"
    | "source_name"
    | "source_url"
    | "title"
    | "event_type"
    | "severity"
    | "ai_summary"
    | "published_at"
  >[],
  companySnapshots: Pick<TemperatureSnapshot, "snapshot_date" | "temp">[],
  pulseCount = 0
): CompanyWithMetrics {
  const now = Date.now();
  const d30 = now - 30 * 86400 * 1000;
  const d180 = now - 180 * 86400 * 1000;
  const d365 = now - 365 * 86400 * 1000;

  let signalCount30d = 0;
  let signalCount6m = 0;
  let signalCount12m = 0;

  const sortedSignals = [...companySignals].sort(
    (a, b) =>
      new Date(b.published_at).getTime() - new Date(a.published_at).getTime()
  );

  for (const sig of sortedSignals) {
    const ts = new Date(sig.published_at).getTime();
    if (ts >= d30) signalCount30d++;
    if (ts >= d180) signalCount6m++;
    if (ts >= d365) signalCount12m++;
  }

  const latestSignal =
    sortedSignals.find(
      (s) => s.source_type === "official" || s.source_type === "news"
    ) ?? sortedSignals[0];

  // Sovella ennakoivan YT-tutkan säännöt (YT päättyneet <= 45°, ennakoivat 65–85°, 80–100° aktiivisille/vakaville)
  const predictive = applyPredictiveTempRules(
    company.current_temp,
    sortedSignals,
    now,
    company.status_label
  );
  const effectiveTemp = predictive.isConcluded
    ? Math.min(predictive.temp, 45)
    : predictive.temp;
  const effectiveStatusLabel =
    predictive.statusLabelOverride ?? getTempStyle(effectiveTemp).shortLabel;

  // Laske aikavälilämpötilat temperature_snapshots-taulusta (fallback effectiveTemp + signaalihistoria)
  const snapshotPeak = (sinceMs: number): number | null => {
    const inWindow = companySnapshots.filter(
      (snap) => new Date(snap.snapshot_date).getTime() >= sinceMs
    );
    if (inWindow.length === 0) return null;
    const maxSnap = Math.max(...inWindow.map((s) => s.temp));
    const avgSnap =
      inWindow.reduce((sum, s) => sum + s.temp, 0) / inWindow.length;
    return Math.round(maxSnap * 0.65 + avgSnap * 0.35);
  };

  const temp30d = effectiveTemp;
  const snap6m = snapshotPeak(d180);
  const snap12m = snapshotPeak(d365);

  const rawTemp6m =
    snap6m !== null
      ? Math.max(effectiveTemp, snap6m)
      : signalCount6m > signalCount30d
        ? Math.min(100, Math.round(effectiveTemp * 1.05))
        : effectiveTemp;

  const rawTemp12m =
    snap12m !== null
      ? Math.max(rawTemp6m, snap12m)
      : signalCount12m > signalCount6m
        ? Math.min(100, Math.round(rawTemp6m * 1.05))
        : rawTemp6m;

  // Päättyneiden neuvottelujen lämpötila pysyy rauhallisella alueella (<= 45°) myös aikavälinäkymissä
  const temp6m = predictive.isConcluded
    ? Math.min(45, Math.max(effectiveTemp, Math.min(45, rawTemp6m)))
    : rawTemp6m;
  const temp12m = predictive.isConcluded
    ? Math.min(45, Math.max(temp6m, Math.min(45, rawTemp12m)))
    : rawTemp12m;

  // Laske 7 päivän lämpötilan muutos `temperature_snapshots`-taulusta (fallback temp_delta_24h)
  const d1 = now - 86400 * 1000;
  const d7 = now - 7 * 86400 * 1000;
  const d35 = now - 35 * 86400 * 1000;
  const sortedSnaps = companySnapshots
    .map((s) => ({ temp: s.temp, ts: Date.parse(s.snapshot_date) }))
    .filter((s) => !Number.isNaN(s.ts))
    .sort((a, b) => a.ts - b.ts);

  const snapAtOrBefore7d = [...sortedSnaps]
    .reverse()
    .find((s) => s.ts <= d7 && s.ts >= d35);
  const oldestWithin7d = sortedSnaps.find((s) => s.ts > d7 && s.ts <= d1);
  const refSnap7d = snapAtOrBefore7d ?? oldestWithin7d ?? null;
  const tempDelta7d =
    refSnap7d !== null ? effectiveTemp - refSnap7d.temp : company.temp_delta_24h;

  return {
    ...company,
    current_temp: effectiveTemp,
    status_label: effectiveStatusLabel,
    aliases: Array.isArray(company.aliases) ? company.aliases : [],
    temp_30d: temp30d,
    temp_6m: temp6m,
    temp_12m: temp12m,
    temp_delta_7d: tempDelta7d,
    latest_summary: latestSignal?.ai_summary ?? null,
    latest_source_url: latestSignal?.source_url ?? null,
    latest_source_name: latestSignal?.source_name ?? null,
    latest_event_type: predictive.isConcluded
      ? "layoff_end"
      : latestSignal?.event_type ?? null,
    is_yt_concluded: predictive.isConcluded,
    current_phase: predictive.currentPhase,
    signal_count_30d: signalCount30d,
    signal_count_6m: signalCount6m,
    signal_count_12m: signalCount12m,
    pulse_count: pulseCount,
  };
}

function buildDemoDataset(): {
  companies: CompanyWithMetrics[];
  signalsBySlug: Map<string, Signal[]>;
  snapshotsBySlug: Map<string, TemperatureSnapshot[]>;
} {
  const now = Date.now();
  const signalsBySlug = new Map<string, Signal[]>();
  const snapshotsBySlug = new Map<string, TemperatureSnapshot[]>();

  const hashString = (input: string) => {
    let h = 0;
    for (let i = 0; i < input.length; i++) {
      h = (h * 31 + input.charCodeAt(i)) % 997;
    }
    return h;
  };

  const companies: CompanyWithMetrics[] = SEED_COMPANIES.map((seed, idx) => {
    const id = `demo-${idx + 1}-${seed.slug}`;
    const rawSignals = SEED_SIGNALS.filter((s) => s.companySlug === seed.slug);

    const signals: Signal[] = rawSignals
      .map((s, sIdx) => ({
        id: `demo-sig-${seed.slug}-${sIdx}`,
        company_id: id,
        source_type: s.source_type,
        source_name: s.source_name,
        source_url: s.source_url,
        title: s.title,
        event_type: s.event_type,
        severity: s.severity,
        confidence: s.confidence,
        ai_summary: s.ai_summary,
        published_at: new Date(
          now - s.daysAgo * 24 * 60 * 60 * 1000
        ).toISOString(),
        created_at: new Date(
          now - s.daysAgo * 24 * 60 * 60 * 1000
        ).toISOString(),
      }))
      .sort(
        (a, b) =>
          new Date(b.published_at).getTime() -
          new Date(a.published_at).getTime()
      );

    signalsBySlug.set(seed.slug, signals);

    const scoreWindow = (days: number, decayFloor: number) =>
      rawSignals
        .filter((s) => s.daysAgo <= days)
        .reduce((acc, s) => {
          const typeWeight =
            s.source_type === "official"
              ? 1.25
              : s.source_type === "news"
                ? 1.0
                : 0.55;
          const timeFactor = Math.max(
            decayFloor,
            1 - (s.daysAgo / days) * (1 - decayFloor)
          );
          return acc + s.severity * typeWeight * timeFactor;
        }, 0);

    const h = hashString(seed.slug);
    const baseline = 8 + (h % 18);

    const score30 = scoreWindow(30, 0.45);
    const score6m = scoreWindow(180, 0.3);
    const score12m = scoreWindow(365, 0.25);

    const temp30d =
      score30 > 0
        ? Math.min(100, Math.round(10 + 88 * (1 - Math.exp(-score30 / 75))))
        : baseline;
    const temp6m =
      score6m > 0
        ? Math.min(100, Math.round(10 + 88 * (1 - Math.exp(-score6m / 95))))
        : Math.max(6, baseline - 1);
    const temp12m =
      score12m > 0
        ? Math.min(100, Math.round(10 + 88 * (1 - Math.exp(-score12m / 115))))
        : Math.max(6, baseline - 2);

    const rawCurrentTemp =
      rawSignals.length > 0
        ? Math.min(100, Math.max(temp30d, Math.round(temp6m * 0.85)))
        : baseline;

    const predictive = applyPredictiveTempRules(rawCurrentTemp, signals, now);
    const currentTemp = predictive.temp;
    const effectiveTemp30d = predictive.isConcluded
      ? currentTemp
      : Math.max(temp30d, currentTemp);
    const effectiveTemp6m = predictive.isConcluded
      ? Math.min(45, Math.max(currentTemp, temp6m))
      : Math.max(temp6m, currentTemp);
    const effectiveTemp12m = predictive.isConcluded
      ? Math.min(45, Math.max(effectiveTemp6m, temp12m))
      : Math.max(temp12m, effectiveTemp6m);

    const prevTemp =
      rawSignals.length > 0
        ? Math.max(
            10,
            currentTemp -
              Math.max(2, Math.round((rawSignals[0].severity - 40) / 3.5))
          )
        : Math.max(5, currentTemp - ((h % 3) - 1));

    const tempDelta24h = currentTemp - prevTemp;
    const recent7dSignal = rawSignals.find((s) => s.daysAgo <= 7);
    const recent14dSignal = rawSignals.find((s) => s.daysAgo <= 14);
    const tempDelta7d = recent7dSignal
      ? Math.max(tempDelta24h, Math.round(recent7dSignal.severity * 0.35))
      : recent14dSignal
        ? Math.max(tempDelta24h, Math.round(recent14dSignal.severity * 0.2))
        : tempDelta24h;

    const latestOfficialOrNews =
      signals.find(
        (s) => s.source_type === "official" || s.source_type === "news"
      ) ?? signals[0];

    const snapshots: TemperatureSnapshot[] = [];
    for (let m = 11; m >= 0; m--) {
      const d = new Date();
      d.setMonth(d.getMonth() - m);
      if (m > 0) d.setDate(1);
      const iso = d.toISOString().slice(0, 10);

      let t: number;
      if (m === 0) {
        t = currentTemp;
      } else if (rawSignals.length > 0) {
        const wave = Math.sin(m * 1.15 + (h % 5)) * 7;
        const ramp = ((12 - m) / 12) * (currentTemp - 18);
        t = Math.max(10, Math.min(95, Math.round(16 + ramp + wave)));
      } else {
        const wave = Math.sin(m * 0.9 + (h % 7)) * 3;
        t = Math.max(6, Math.min(28, Math.round(baseline + wave)));
      }

      snapshots.push({
        company_id: id,
        snapshot_date: iso,
        temp: t,
      });
    }
    snapshotsBySlug.set(seed.slug, snapshots);

    return {
      id,
      business_id: seed.business_id,
      name: seed.name,
      slug: seed.slug,
      aliases: seed.aliases,
      industry: seed.industry,
      employee_count_band: seed.employee_count_band,
      current_temp: currentTemp,
      temp_delta_24h: tempDelta24h,
      status_label:
        predictive.statusLabelOverride ?? getTempStyle(currentTemp).shortLabel,
      updated_at: new Date(now).toISOString(),
      temp_30d: effectiveTemp30d,
      temp_6m: effectiveTemp6m,
      temp_12m: effectiveTemp12m,
      temp_delta_7d: tempDelta7d,
      latest_summary: latestOfficialOrNews?.ai_summary ?? null,
      latest_source_url: latestOfficialOrNews?.source_url ?? null,
      latest_source_name: latestOfficialOrNews?.source_name ?? null,
      latest_event_type: latestOfficialOrNews?.event_type ?? null,
      is_yt_concluded: predictive.isConcluded,
      current_phase: predictive.currentPhase,
      signal_count_30d: rawSignals.filter((s) => s.daysAgo <= 30).length,
      signal_count_6m: rawSignals.filter((s) => s.daysAgo <= 180).length,
      signal_count_12m: rawSignals.filter((s) => s.daysAgo <= 365).length,
      pulse_count: 0,
    };
  });

  companies.sort((a, b) => b.current_temp - a.current_temp);

  return { companies, signalsBySlug, snapshotsBySlug };
}

export async function getAllCompanies(): Promise<{
  companies: CompanyWithMetrics[];
  isDemoMode: boolean;
}> {
  const supabase = createServerSupabaseClient();
  if (!supabase) {
    return { companies: buildDemoDataset().companies, isDemoMode: true };
  }

  try {
    const since12mIso = new Date(
      Date.now() - 365 * 86400 * 1000
    ).toISOString();
    const since12mDate = since12mIso.slice(0, 10);

    const [companiesRes, signalsRes, snapshotsRes, pulsesRes] = await Promise.all([
      supabase
        .from("companies")
        .select(COMPANY_SELECT)
        .order("current_temp", { ascending: false })
        .order("name", { ascending: true }),
      supabase
        .from("signals")
        .select(
          "company_id, source_type, source_name, source_url, title, event_type, severity, ai_summary, published_at"
        )
        .gte("published_at", since12mIso)
        .order("published_at", { ascending: false }),
      supabase
        .from("temperature_snapshots")
        .select(SNAPSHOT_SELECT)
        .gte("snapshot_date", since12mDate),
      (async () => {
        const since30dIso = new Date(
          Date.now() - 30 * 86400 * 1000
        ).toISOString();
        if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
          try {
            const { createAdminSupabaseClient } = await import(
              "@/lib/supabase/admin"
            );
            const admin = createAdminSupabaseClient();
            return await admin
              .from("community_pulses")
              .select("company_id")
              .gte("created_at", since30dIso);
          } catch {
            // fallback
          }
        }
        return await supabase
          .from("community_pulses")
          .select("company_id")
          .gte("created_at", since30dIso);
      })(),
    ]);

    if (
      companiesRes.error ||
      !companiesRes.data ||
      companiesRes.data.length === 0
    ) {
      return { companies: buildDemoDataset().companies, isDemoMode: true };
    }

    const signalsByCompany = new Map<
      string,
      Pick<
        Signal,
        | "source_type"
        | "source_name"
        | "source_url"
        | "title"
        | "event_type"
        | "severity"
        | "ai_summary"
        | "published_at"
      >[]
    >();
    for (const s of signalsRes.data ?? []) {
      const list = signalsByCompany.get(s.company_id) ?? [];
      list.push(
        s as Pick<
          Signal,
          | "source_type"
          | "source_name"
          | "source_url"
          | "title"
          | "event_type"
          | "severity"
          | "ai_summary"
          | "published_at"
        >
      );
      signalsByCompany.set(s.company_id, list);
    }

    const snapshotsByCompany = new Map<
      string,
      Pick<TemperatureSnapshot, "snapshot_date" | "temp">[]
    >();
    for (const snap of snapshotsRes.data ?? []) {
      const list = snapshotsByCompany.get(snap.company_id) ?? [];
      list.push(snap as Pick<TemperatureSnapshot, "snapshot_date" | "temp">);
      snapshotsByCompany.set(snap.company_id, list);
    }

    const pulseCountByCompany = new Map<string, number>();
    for (const row of pulsesRes.data ?? []) {
      const cid = (row as { company_id?: string }).company_id;
      if (cid) {
        pulseCountByCompany.set(cid, (pulseCountByCompany.get(cid) ?? 0) + 1);
      }
    }

    const enriched = (companiesRes.data as Company[])
      .map((c) =>
        enrichCompanyMetrics(
          c,
          signalsByCompany.get(c.id) ?? [],
          snapshotsByCompany.get(c.id) ?? [],
          pulseCountByCompany.get(c.id) ?? 0
        )
      )
      .sort((a, b) => {
        if (b.current_temp !== a.current_temp) {
          return b.current_temp - a.current_temp;
        }
        return a.name.localeCompare(b.name, "fi");
      });

    return { companies: enriched, isDemoMode: false };
  } catch {
    return { companies: buildDemoDataset().companies, isDemoMode: true };
  }
}

export interface RecentSignalItem extends Signal {
  company_name: string;
  company_slug: string;
  company_industry: Industry;
  company_temp: number;
}

export async function getRecentSignals(
  companies: CompanyWithMetrics[],
  limit = 10
): Promise<RecentSignalItem[]> {
  const companyMap = new Map(companies.map((c) => [c.id, c]));
  const supabase = createServerSupabaseClient();

  if (!supabase) {
    const demo = buildDemoDataset();
    const all: RecentSignalItem[] = [];
    for (const c of demo.companies) {
      const sigs = demo.signalsBySlug.get(c.slug) ?? [];
      for (const s of sigs) {
        all.push({
          ...s,
          company_name: c.name,
          company_slug: c.slug,
          company_industry: c.industry,
          company_temp: c.current_temp,
        });
      }
    }
    return all
      .sort(
        (a, b) =>
          new Date(b.published_at).getTime() -
          new Date(a.published_at).getTime()
      )
      .slice(0, limit);
  }

  try {
    const { data, error } = await supabase
      .from("signals")
      .select(SIGNAL_SELECT)
      .order("published_at", { ascending: false })
      .limit(limit);

    if (error || !data) {
      return [];
    }

    return (data as Signal[])
      .map((sig) => {
        const company = companyMap.get(sig.company_id);
        if (!company) return null;
        return {
          ...sig,
          company_name: company.name,
          company_slug: company.slug,
          company_industry: company.industry,
          company_temp: company.current_temp,
        };
      })
      .filter((item): item is RecentSignalItem => item !== null);
  } catch {
    return [];
  }
}

export async function getCompanyBySlug(slug: string): Promise<{
  company: CompanyWithMetrics | null;
  signals: Signal[];
  snapshots: TemperatureSnapshot[];
  pulse: PulseSummary;
  isDemoMode: boolean;
}> {
  const supabase = createServerSupabaseClient();

  if (!supabase) {
    const demo = buildDemoDataset();
    const company = demo.companies.find((c) => c.slug === slug) ?? null;
    if (!company) {
      return {
        company: null,
        signals: [],
        snapshots: [],
        pulse: { vakaa: 0, kireaa: 0, saastokuuri: 0, total: 0 },
        isDemoMode: true,
      };
    }

    const demoPulse: PulseSummary =
      company.current_temp >= 65
        ? { vakaa: 6, kireaa: 19, saastokuuri: 27, total: 52 }
        : company.current_temp >= 35
          ? { vakaa: 14, kireaa: 18, saastokuuri: 9, total: 41 }
          : { vakaa: 24, kireaa: 7, saastokuuri: 2, total: 33 };

    return {
      company,
      signals: demo.signalsBySlug.get(slug) ?? [],
      snapshots: demo.snapshotsBySlug.get(slug) ?? [],
      pulse: demoPulse,
      isDemoMode: true,
    };
  }

  try {
    const { data: companyData, error: companyError } = await supabase
      .from("companies")
      .select(COMPANY_SELECT)
      .eq("slug", slug)
      .maybeSingle();

    if (companyError || !companyData) {
      const demo = buildDemoDataset();
      const demoCompany = demo.companies.find((c) => c.slug === slug) ?? null;
      if (demoCompany && companyError) {
        return {
          company: demoCompany,
          signals: demo.signalsBySlug.get(slug) ?? [],
          snapshots: demo.snapshotsBySlug.get(slug) ?? [],
          pulse: { vakaa: 12, kireaa: 9, saastokuuri: 6, total: 27 },
          isDemoMode: true,
        };
      }
      return {
        company: null,
        signals: [],
        snapshots: [],
        pulse: { vakaa: 0, kireaa: 0, saastokuuri: 0, total: 0 },
        isDemoMode: false,
      };
    }

    const rawCompany = companyData as Company;
    const since12mDate = new Date(Date.now() - 365 * 86400 * 1000)
      .toISOString()
      .slice(0, 10);

    const [{ data: signalsData }, { data: snapshotsData }] = await Promise.all([
      supabase
        .from("signals")
        .select(SIGNAL_SELECT)
        .eq("company_id", rawCompany.id)
        .order("published_at", { ascending: false })
        .limit(100),
      supabase
        .from("temperature_snapshots")
        .select(SNAPSHOT_SELECT)
        .eq("company_id", rawCompany.id)
        .gte("snapshot_date", since12mDate)
        .order("snapshot_date", { ascending: true }),
    ]);

    const signals = (signalsData ?? []) as Signal[];
    let snapshots = (snapshotsData ?? []) as TemperatureSnapshot[];

    const enrichedCompany = enrichCompanyMetrics(rawCompany, signals, snapshots);

    // Jos historiapisteitä on alle 2, generoi 12 kk perusviiva jotta AreaChart renderöityy siististi
    if (snapshots.length < 2) {
      snapshots = Array.from({ length: 12 }, (_, idx) => {
        const monthsAgo = 11 - idx;
        const d = new Date();
        d.setMonth(d.getMonth() - monthsAgo);
        if (monthsAgo > 0) d.setDate(1);
        return {
          company_id: rawCompany.id,
          snapshot_date: d.toISOString().slice(0, 10),
          temp:
            monthsAgo === 0
              ? enrichedCompany.current_temp
              : Math.max(10, Math.round(enrichedCompany.current_temp * 0.7)),
        };
      });
    }

    // Aggregoitu pulssi `community_pulses`-taulusta (30 pv)
    const pulse: PulseSummary = { vakaa: 0, kireaa: 0, saastokuuri: 0, total: 0 };
    const since30dIso = new Date(Date.now() - 30 * 86400 * 1000).toISOString();

    let pulseRows: Array<{ sentiment: number }> | null = null;
    if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
      try {
        const { createAdminSupabaseClient } = await import(
          "@/lib/supabase/admin"
        );
        const admin = createAdminSupabaseClient();
        const { data } = await admin
          .from("community_pulses")
          .select("sentiment")
          .eq("company_id", rawCompany.id)
          .gte("created_at", since30dIso);
        pulseRows = data as Array<{ sentiment: number }> | null;
      } catch {
        // Fallback anon-clientiin
      }
    }

    if (!pulseRows) {
      const { data } = await supabase
        .from("community_pulses")
        .select("sentiment")
        .eq("company_id", rawCompany.id)
        .gte("created_at", since30dIso);
      pulseRows = data as Array<{ sentiment: number }> | null;
    }

    if (pulseRows) {
      for (const row of pulseRows) {
        const val = Number(row.sentiment);
        if (val === 1) pulse.vakaa++;
        else if (val === 2) pulse.kireaa++;
        else if (val === 3) pulse.saastokuuri++;
      }
      pulse.total = pulse.vakaa + pulse.kireaa + pulse.saastokuuri;
    }

    return {
      company: enrichedCompany,
      signals,
      snapshots,
      pulse,
      isDemoMode: false,
    };
  } catch {
    const demo = buildDemoDataset();
    const company = demo.companies.find((c) => c.slug === slug) ?? null;
    return {
      company,
      signals: company ? demo.signalsBySlug.get(slug) ?? [] : [],
      snapshots: company ? demo.snapshotsBySlug.get(slug) ?? [] : [],
      pulse: { vakaa: 10, kireaa: 8, saastokuuri: 5, total: 23 },
      isDemoMode: true,
    };
  }
}

const BASELINE_TEMP = 10;

function aggregateMacroSeries(
  snapshots: Array<Pick<TemperatureSnapshot, "company_id" | "snapshot_date" | "temp">>,
  companies: CompanyWithMetrics[]
): MacroHistoryPoint[] {
  const totalCompanies = Math.max(1, companies.length);
  const byDate = new Map<string, Map<string, number>>();

  for (const row of snapshots) {
    const dateKey = String(row.snapshot_date).slice(0, 10);
    if (!dateKey) continue;
    let dayMap = byDate.get(dateKey);
    if (!dayMap) {
      dayMap = new Map<string, number>();
      byDate.set(dateKey, dayMap);
    }
    dayMap.set(row.company_id, Number(row.temp));
  }

  const points: MacroHistoryPoint[] = [];
  const sortedDates = Array.from(byDate.keys()).sort();

  for (const date of sortedDates) {
    const dayMap = byDate.get(date)!;
    let sumTemp = 0;
    let elevatedCount = 0;
    let criticalCount = 0;

    for (const temp of dayMap.values()) {
      sumTemp += temp;
      if (temp >= 60) elevatedCount += 1;
      if (temp >= 80) criticalCount += 1;
    }

    const snapshotCount = dayMap.size;
    const missingBaselineCount = Math.max(0, totalCompanies - snapshotCount);
    const avgRaw =
      (sumTemp + missingBaselineCount * BASELINE_TEMP) / totalCompanies;

    points.push({
      date,
      avg_temp: Math.round(avgRaw * 10) / 10,
      elevated_count: elevatedCount,
      critical_count: criticalCount,
      snapshot_count: snapshotCount,
    });
  }

  // Varmista, että tämän päivän piste täsmää etusivun live-mittareihin (Keskilämpö, >=60°, >=80°)
  if (companies.length > 0) {
    const todayIso = new Date().toISOString().slice(0, 10);
    const liveSum = companies.reduce((sum, c) => sum + c.current_temp, 0);
    const livePoint: MacroHistoryPoint = {
      date: todayIso,
      avg_temp: Math.round((liveSum / totalCompanies) * 10) / 10,
      elevated_count: companies.filter((c) => c.current_temp >= 60).length,
      critical_count: companies.filter((c) => c.current_temp >= 80).length,
      snapshot_count: companies.filter((c) => c.current_temp > BASELINE_TEMP)
        .length,
    };

    const existingTodayIdx = points.findIndex((p) => p.date === todayIso);
    if (existingTodayIdx >= 0) {
      points[existingTodayIdx] = livePoint;
    } else {
      points.push(livePoint);
      points.sort((a, b) => a.date.localeCompare(b.date));
    }
  }

  return points;
}

/**
 * Hakee koko Suomen YT-tilanteen päiväkohtaisen aikasarjan `temperature_snapshots`-taulusta.
 * Puuttuvat (ei-aktiiviset) seurantayhtiöt lasketaan perustasolla 10°, jotta keskilämpö
 * täsmää etusivun Keskilämpö-mittariin.
 */
export async function getMacroHistory(
  companies: CompanyWithMetrics[]
): Promise<MacroHistoryPoint[]> {
  if (companies.length === 0) return [];

  const supabase = createServerSupabaseClient();
  if (!supabase) {
    const demo = buildDemoDataset();
    const allDemoSnapshots: TemperatureSnapshot[] = [];
    for (const list of demo.snapshotsBySlug.values()) {
      allDemoSnapshots.push(...list);
    }
    return aggregateMacroSeries(allDemoSnapshots, companies);
  }

  try {
    const PAGE_SIZE = 1000;
    const MAX_PAGES = 20;
    const allSnapshots: Array<
      Pick<TemperatureSnapshot, "company_id" | "snapshot_date" | "temp">
    > = [];

    for (let page = 0; page < MAX_PAGES; page++) {
      const from = page * PAGE_SIZE;
      const to = from + PAGE_SIZE - 1;
      const { data, error } = await supabase
        .from("temperature_snapshots")
        .select(SNAPSHOT_SELECT)
        .order("snapshot_date", { ascending: true })
        .order("company_id", { ascending: true })
        .range(from, to);

      if (error || !data) {
        break;
      }

      allSnapshots.push(
        ...(data as Array<
          Pick<TemperatureSnapshot, "company_id" | "snapshot_date" | "temp">
        >)
      );

      if (data.length < PAGE_SIZE) {
        break;
      }
    }

    return aggregateMacroSeries(allSnapshots, companies);
  } catch {
    return aggregateMacroSeries([], companies);
  }
}

/**
 * Hakee yhden yrityksen täydellisen YT-historian (`signals` + `temperature_snapshots`)
 * sekä syklisyysarvion yrityskorttia (modaalia) varten.
 */
export async function getCompanyHistoryBySlug(
  slug: string
): Promise<CompanyHistoryResponse | null> {
  const supabase = createServerSupabaseClient();

  if (!supabase) {
    const demo = buildDemoDataset();
    const company = demo.companies.find((c) => c.slug === slug);
    if (!company) return null;
    const signals = demo.signalsBySlug.get(slug) ?? [];
    const snapshots = demo.snapshotsBySlug.get(slug) ?? [];
    return {
      company_id: company.id,
      company_slug: company.slug,
      signals,
      snapshots,
      summary: computeCompanyHistorySummary(
        signals,
        snapshots,
        company.current_temp
      ),
    };
  }

  try {
    const { data: companyData, error: companyError } = await supabase
      .from("companies")
      .select(COMPANY_SELECT)
      .eq("slug", slug)
      .maybeSingle();

    if (companyError || !companyData) {
      if (companyError) {
        const demo = buildDemoDataset();
        const demoCompany = demo.companies.find((c) => c.slug === slug);
        if (demoCompany) {
          const signals = demo.signalsBySlug.get(slug) ?? [];
          const snapshots = demo.snapshotsBySlug.get(slug) ?? [];
          return {
            company_id: demoCompany.id,
            company_slug: demoCompany.slug,
            signals,
            snapshots,
            summary: computeCompanyHistorySummary(
              signals,
              snapshots,
              demoCompany.current_temp
            ),
          };
        }
      }
      return null;
    }

    const rawCompany = companyData as Company;

    const [{ data: signalsData }, { data: snapshotsData }] = await Promise.all([
      supabase
        .from("signals")
        .select(SIGNAL_SELECT)
        .eq("company_id", rawCompany.id)
        .order("published_at", { ascending: false })
        .limit(200),
      supabase
        .from("temperature_snapshots")
        .select(SNAPSHOT_SELECT)
        .eq("company_id", rawCompany.id)
        .order("snapshot_date", { ascending: true })
        .limit(730),
    ]);

    const signals = (signalsData ?? []) as Signal[];
    const snapshots = (snapshotsData ?? []) as TemperatureSnapshot[];

    const predictive = applyPredictiveTempRules(
      rawCompany.current_temp,
      signals,
      Date.now(),
      rawCompany.status_label
    );
    const effectiveTemp = predictive.isConcluded
      ? Math.min(predictive.temp, 45)
      : predictive.temp;

    return {
      company_id: rawCompany.id,
      company_slug: rawCompany.slug,
      signals,
      snapshots,
      summary: computeCompanyHistorySummary(signals, snapshots, effectiveTemp),
    };
  } catch {
    return null;
  }
}
