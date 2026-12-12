"use client";

import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Activity,
  ArrowRight,
  Crosshair,
  Flame,
  Radio,
  TrendingUp,
} from "lucide-react";
import type {
  CompanyWithMetrics,
  Industry,
  SignalEventType,
} from "@/types/database";
import { formatTempChange, getTempStyle } from "@/lib/temperature";

interface RadarTopFiveProps {
  companies: CompanyWithMetrics[];
  activeCompanyId?: string | null;
  lastUpdatedIso?: string | null;
  onSelectCompany: (company: CompanyWithMetrics) => void;
}

type RadarTabKey = "early" | "critical";

const TAB_DESCRIPTIONS: Record<RadarTabKey, string> = {
  early:
    "Yritykset, joissa näkyy tulosvaroituksia, rekrytointien hiipumista tai työpaikkapulssin nousua ennen virallisia muutosneuvotteluja.",
  critical:
    "Työnantajat, joilla on käynnissä olevia muutosneuvotteluja tai korkein välitön riskitaso.",
};

const VIEWBOX_SIZE = 440;
const CENTER = 220;
const OUTER_RADIUS = 200;
const MIN_RADAR_RADIUS = Math.round(OUTER_RADIUS * 0.32); // >= 28 % tutkan säteestä (64 px)
const MAX_RADAR_RADIUS = 146;
// 5 kiinteää 72° sektoria alkaen suoraan ylhäältä (-90°), jolloin ylin kohde on yksin keskellä ylhäällä
const SECTOR_ANGLES_DEG = [-90, -18, 54, 126, 198];
const AUTO_CYCLE_MS = 6000;

const SHORT_EVENT_LABELS: Record<SignalEventType, string> = {
  layoff_start: "Muutosneuvottelut",
  layoff_end: "YT päättyneet",
  furlough: "Lomautus",
  profit_warning: "Tulosvaroitus",
  rumor: "Keskusteluhuhu",
  hiring: "Rekrytointi",
};

const EXPLICIT_SHORT_NAMES: Record<string, string> = {
  "UPM-Kymmene": "UPM",
  "S-ryhmä / SOK": "S-ryhmä",
  "OP Ryhmä": "OP",
  "Verkkokauppa.com": "Verkkokauppa",
  "Oma Säästöpankki": "OmaSp",
  "Valmet Automotive": "Valmet Auto",
  "Lassila & Tikanoja": "L&T",
};

const STRIP_PREFIX_REGEX =
  /^(Keskinäinen\s+Työeläkevakuutusyhtiö|Keskinäinen\s+Eläkevakuutusyhtiö|Keskinäinen\s+Henkivakuutusyhtiö|Keskinäinen\s+Vakuutusyhtiö|Keskinäinen\s+Kiinteistöosakeyhtiö)\s+/i;

const STRIP_SUFFIX_REGEX =
  /\s+(Oyj|Oy|Abp|Ab|Ky|Finland|Suomi|Group|Ryhmä|International|Services|Solutions|Partners|Palvelut|Europe|Corporation|Plc|Ltd)$/i;

export function getShortName(name: string): string {
  const trimmed = name.trim();
  if (EXPLICIT_SHORT_NAMES[trimmed]) {
    return EXPLICIT_SHORT_NAMES[trimmed];
  }

  let cleaned = trimmed.replace(STRIP_PREFIX_REGEX, "").trim();
  for (let i = 0; i < 4; i++) {
    const next = cleaned.replace(STRIP_SUFFIX_REGEX, "").trim();
    if (!next || next === cleaned) break;
    cleaned = next;
  }

  return cleaned || trimmed;
}

function isConcludedCompany(company: CompanyWithMetrics): boolean {
  return (
    company.is_yt_concluded ||
    company.latest_event_type === "layoff_end" ||
    /päättyneet|päättynyt/i.test(company.status_label)
  );
}

function getRecentRise(company: CompanyWithMetrics): number {
  return Math.max(company.temp_delta_24h, company.temp_delta_7d ?? 0);
}

function getRiseDisplay(
  company: CompanyWithMetrics
): { value: number; period: "24h" | "7pv" } | null {
  const d24 = company.temp_delta_24h;
  const d7 = company.temp_delta_7d ?? 0;
  if (d24 > 0 && d24 >= d7) {
    return { value: d24, period: "24h" };
  }
  if (d7 > 0) {
    return { value: d7, period: "7pv" };
  }
  if (d24 !== 0) {
    return { value: d24, period: "24h" };
  }
  if (d7 !== 0) {
    return { value: d7, period: "7pv" };
  }
  return null;
}

function isEarlySignalCandidate(company: CompanyWithMetrics): boolean {
  if (company.current_temp >= 80) return false;
  if (company.current_temp >= 40) return true;
  const rise = getRecentRise(company);
  return (
    rise >= 5 ||
    (rise > 0 && (company.signal_count_30d > 0 || company.pulse_count > 0))
  );
}

function compareEarlySignals(
  a: CompanyWithMetrics,
  b: CompanyWithMetrics
): number {
  const aInRange = a.current_temp >= 40 ? 1 : 0;
  const bInRange = b.current_temp >= 40 ? 1 : 0;
  const riseA = Math.max(0, getRecentRise(a));
  const riseB = Math.max(0, getRecentRise(b));

  // Ensisijaisesti 40–79° ennakkosignaalit sekä nopeimmat 24h/7pv nousijat ennen 80°+ YT-tasoa
  const scoreB = b.current_temp + riseB * 2 + bInRange * 20;
  const scoreA = a.current_temp + riseA * 2 + aInRange * 20;
  if (scoreB !== scoreA) return scoreB - scoreA;
  if (riseB !== riseA) return riseB - riseA;
  if (b.current_temp !== a.current_temp) return b.current_temp - a.current_temp;
  if (b.signal_count_30d !== a.signal_count_30d) {
    return b.signal_count_30d - a.signal_count_30d;
  }
  return a.name.localeCompare(b.name, "fi");
}

function compareCriticalCompanies(
  a: CompanyWithMetrics,
  b: CompanyWithMetrics
): number {
  if (b.current_temp !== a.current_temp) {
    return b.current_temp - a.current_temp;
  }
  if (b.signal_count_30d !== a.signal_count_30d) {
    return b.signal_count_30d - a.signal_count_30d;
  }
  return a.name.localeCompare(b.name, "fi");
}

function getTargetDotRadius(temp: number): number {
  if (temp >= 80) return 15;
  if (temp >= 60) return 12;
  return 10;
}

function getLightMatteDotHex(temp: number, isConcluded = false): string {
  if (isConcluded) return "#64748B";
  if (temp >= 90) return "#991B1B";
  if (temp >= 80) return "#C2410C";
  if (temp >= 60) return "#D97706";
  if (temp >= 40) return "#CA8A04";
  return "#0F766E";
}

/**
 * Tutkan nimilapun lämpötilapilleri:
 * - Vaalea Päivä-tila: TradingView/FT-mattavärit valkoisella tekstillä (ilman neonhehkua)
 * - Alkuperäinen Tumma Yö-tila: alkuperäiset kiinteät lämpötilapillerit ennallaan
 */
function getRadarPillBadgeClasses(temp: number, isConcluded = false): string {
  if (isConcluded) {
    return "bg-[#E2E8F0] text-[#334155] dark:bg-[#475569] dark:text-white";
  }
  if (temp >= 90) {
    return "bg-[#991B1B] text-[#FFFFFF] dark:bg-[#EF4444] dark:text-white";
  }
  if (temp >= 80) {
    return "bg-[#C2410C] text-[#FFFFFF] dark:bg-[#EF4444] dark:text-white";
  }
  if (temp >= 60) {
    return "bg-[#D97706] text-[#FFFFFF] dark:bg-[#F97316] dark:text-white";
  }
  if (temp >= 40) {
    return "bg-[#CA8A04] text-[#FFFFFF] dark:bg-[#F59E0B] dark:text-white";
  }
  return "bg-[#0F766E] text-[#FFFFFF] dark:bg-[#10B981] dark:text-white";
}

function getTopListBarFill(temp: number, isConcluded = false): string {
  if (isConcluded) return "var(--top-bar-concluded)";
  if (temp >= 80) return "var(--top-bar-red)";
  if (temp >= 60) return "var(--top-bar-orange)";
  if (temp >= 40) return "var(--top-bar-yellow)";
  return "var(--top-bar-green)";
}

function tempToRadarRadius(temp: number, rank: number): number {
  const clamped = Math.max(20, Math.min(100, temp));
  // Kuumin (100°) vähintään ~32 % säteestä keskustasta + porrastus sijoituksen mukaan (rank * 8 px)
  const baseRadius = 136 - ((clamped - 20) / 80) * (136 - MIN_RADAR_RADIUS);
  return Math.max(
    MIN_RADAR_RADIUS,
    Math.min(MAX_RADAR_RADIUS, Math.round(baseRadius + rank * 8))
  );
}

function formatRelativeFinnishTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return "Päivitetty hiljattain";
  const diffMin = Math.max(0, Math.floor((Date.now() - ts) / 60_000));
  if (diffMin < 2) return "Juuri päivitetty";
  if (diffMin < 60) return `Päivitetty ${diffMin} min sitten`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `Päivitetty ${diffHours} h sitten`;
  const diffDays = Math.floor(diffHours / 24);
  return `Päivitetty ${diffDays} pv sitten`;
}

export function RadarTopFive({
  companies,
  activeCompanyId,
  lastUpdatedIso,
  onSelectCompany,
}: RadarTopFiveProps) {
  const [activeTab, setActiveTab] = useState<RadarTabKey>("early");
  const [radarMode, setRadarMode] = useState<"all" | Industry>("all");
  const [lockedIndex, setLockedIndex] = useState(0);
  const [isCardHovered, setIsCardHovered] = useState(false);
  const [relativeUpdateLabel, setRelativeUpdateLabel] =
    useState("Päivitetty tänään");

  useEffect(() => {
    const fallbackIso =
      lastUpdatedIso ||
      companies.reduce<string | null>((latest, c) => {
        if (!latest) return c.updated_at;
        return Date.parse(c.updated_at) > Date.parse(latest)
          ? c.updated_at
          : latest;
      }, null);

    if (fallbackIso) {
      setRelativeUpdateLabel(formatRelativeFinnishTime(fallbackIso));
    }
  }, [lastUpdatedIso, companies]);

  const telemetry = useMemo(() => {
    // Ennustetutka: jätä `YT päättyneet` pois hälytys- ja kuumimman toimialan laskureista
    const forecastPool = companies.filter((c) => !isConcludedCompany(c));
    const activeCompanies = forecastPool.filter(
      (c) => c.current_temp > 10 || c.signal_count_12m > 0 || c.pulse_count > 0
    );
    const criticalCount = forecastPool.filter(
      (c) => c.current_temp >= 80
    ).length;
    const highCount = forecastPool.filter((c) => c.current_temp >= 60).length;

    const industryStats = new Map<
      Industry,
      {
        industry: Industry;
        activeCount: number;
        totalTemp: number;
        maxTemp: number;
      }
    >();

    for (const c of activeCompanies) {
      const prev = industryStats.get(c.industry) ?? {
        industry: c.industry,
        activeCount: 0,
        totalTemp: 0,
        maxTemp: 0,
      };
      prev.activeCount += 1;
      prev.totalTemp += c.current_temp;
      prev.maxTemp = Math.max(prev.maxTemp, c.current_temp);
      industryStats.set(c.industry, prev);
    }

    const rankedIndustries = Array.from(industryStats.values())
      .map((s) => ({
        ...s,
        avgTemp: Math.round(s.totalTemp / Math.max(1, s.activeCount)),
      }))
      .sort((a, b) => {
        const scoreB = b.avgTemp * 0.65 + b.activeCount * 8 + b.maxTemp * 0.2;
        const scoreA = a.avgTemp * 0.65 + a.activeCount * 8 + a.maxTemp * 0.2;
        return scoreB - scoreA;
      });

    return {
      activeCount: activeCompanies.length,
      criticalCount,
      highCount,
      hottestIndustry: rankedIndustries[0] ?? null,
      topFilterIndustries: rankedIndustries.slice(0, 3).map((i) => i.industry),
    };
  }, [companies]);

  const { earlyAllPool, criticalAllPool } = useMemo(() => {
    // Suodata `YT päättyneet` kokonaan pois RADAR & TOP 5 PIKALISTA -ennustelistalta
    const forecastPool = companies.filter((c) => !isConcludedCompany(c));

    const primaryEarly = forecastPool
      .filter(isEarlySignalCandidate)
      .sort(compareEarlySignals);

    // Jos 40–79° / nousijoita on tilapäisesti 0, näytä aktiiviset alle 80° työnantajat varalistana
    const early =
      primaryEarly.length > 0
        ? primaryEarly
        : forecastPool
            .filter(
              (c) =>
                c.current_temp < 80 &&
                (c.current_temp > 10 ||
                  getRecentRise(c) > 0 ||
                  c.signal_count_30d > 0 ||
                  c.pulse_count > 0)
            )
            .sort(compareEarlySignals);

    const critical = forecastPool
      .filter((c) => c.current_temp >= 80)
      .sort(compareCriticalCompanies);

    return { earlyAllPool: early, criticalAllPool: critical };
  }, [companies]);

  const activeTabPool =
    activeTab === "early" ? earlyAllPool : criticalAllPool;

  const topTabIndustries = useMemo(() => {
    const counts = new Map<Industry, { industry: Industry; count: number; maxScore: number }>();
    for (const c of activeTabPool) {
      const prev = counts.get(c.industry) ?? {
        industry: c.industry,
        count: 0,
        maxScore: 0,
      };
      prev.count += 1;
      prev.maxScore = Math.max(
        prev.maxScore,
        c.current_temp + Math.max(0, getRecentRise(c))
      );
      counts.set(c.industry, prev);
    }
    const ranked = Array.from(counts.values())
      .sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        return b.maxScore - a.maxScore;
      })
      .slice(0, 3)
      .map((item) => item.industry);

    return ranked.length > 0 ? ranked : telemetry.topFilterIndustries;
  }, [activeTabPool, telemetry.topFilterIndustries]);

  const radarTargets = useMemo(() => {
    const industryPool =
      radarMode === "all"
        ? activeTabPool
        : activeTabPool.filter((c) => c.industry === radarMode);

    return industryPool.slice(0, 5);
  }, [activeTabPool, radarMode]);

  const safeLockedIndex =
    radarTargets.length > 0 ? lockedIndex % radarTargets.length : 0;
  const lockedCompany = radarTargets[safeLockedIndex] ?? null;

  const isAutoCyclePaused =
    isCardHovered || Boolean(activeCompanyId) || radarTargets.length <= 1;

  useEffect(() => {
    if (isAutoCyclePaused) return;
    const timer = setInterval(() => {
      setLockedIndex((prev) => (prev + 1) % radarTargets.length);
    }, AUTO_CYCLE_MS);
    return () => clearInterval(timer);
  }, [isAutoCyclePaused, radarTargets.length]);

  if (companies.length === 0) {
    return null;
  }

  // 60° tutkasäde (220, 220) -> uloin rengas r = 200
  const sweepEndX = +(
    CENTER +
    OUTER_RADIUS * Math.cos((-30 * Math.PI) / 180)
  ).toFixed(2);
  const sweepEndY = +(
    CENTER +
    OUTER_RADIUS * Math.sin((-30 * Math.PI) / 180)
  ).toFixed(2);

  function handleTabChange(tab: RadarTabKey) {
    setActiveTab(tab);
    setRadarMode("all");
    setLockedIndex(0);
  }

  function handleModeChange(mode: "all" | Industry) {
    setRadarMode(mode);
    setLockedIndex(0);
  }

  const filterButtons: Array<{ key: "all" | Industry; label: string }> = [
    { key: "all", label: "Kaikki" },
    ...topTabIndustries.map((ind) => ({
      key: ind,
      label: ind,
    })),
  ];

  return (
    <section
      id="kuumin-viisikko"
      className="scroll-mt-20"
      onMouseEnter={() => setIsCardHovered(true)}
      onMouseLeave={() => setIsCardHovered(false)}
    >
      {/* Osion otsikkorivi + tilavaihtaja (välilehdet) + dynaaminen alaotsikko */}
      <div className="mb-4 flex flex-col lg:flex-row lg:items-end justify-between gap-3">
        <div className="space-y-1 max-w-2xl">
          <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-widest text-[#1E3A8A] dark:text-[#F59E0B]">
            <Activity className="h-3.5 w-3.5" />
            <span>Tilannekuva · Päivitetty</span>
            <span className="text-[#CBD5E1] dark:text-[#334155]">·</span>
            <span className="normal-case tracking-normal text-[#475569] dark:text-[#94A3B8]">
              {relativeUpdateLabel}
            </span>
          </div>
          <h2 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
            Tutkan kuumin viisikko
          </h2>
          <p className="text-xs sm:text-sm leading-relaxed text-[#475569] dark:text-[#94A3B8]">
            {TAB_DESCRIPTIONS[activeTab]}
          </p>
        </div>

        {/* Kahden välilehden tilavaihtaja */}
        <div className="flex flex-col items-start lg:items-end gap-1.5 shrink-0">
          <div
            role="tablist"
            aria-label="Tutkan näkymätila"
            className="inline-flex flex-wrap sm:flex-nowrap items-center gap-1 rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32] p-1 shadow-sm dark:shadow-none"
          >
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "early"}
              onClick={() => handleTabChange("early")}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs sm:text-[13px] font-medium transition-colors whitespace-nowrap ${
                activeTab === "early"
                  ? "bg-[#FFF7ED] text-[#9A3412] ring-1 ring-[#FED7AA] shadow-sm dark:bg-[#F59E0B]/15 dark:text-[#F8FAFC] dark:ring-[#F59E0B]/50 dark:shadow-none"
                  : "text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] dark:hover:bg-[#1E293B]/60"
              }`}
            >
              <TrendingUp
                className={`h-3.5 w-3.5 shrink-0 ${
                  activeTab === "early"
                    ? "text-[#D97706] dark:text-[#F59E0B]"
                    : "text-[#64748B] dark:text-[#94A3B8]"
                }`}
              />
              <span>Ennakkosignaalit &amp; nousijat</span>
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                  activeTab === "early"
                    ? "bg-[#FFEDD5] text-[#9A3412] dark:bg-[#F59E0B]/20 dark:text-[#FDE68A]"
                    : "bg-[#F1F5F9] text-[#475569] dark:bg-[#0B1120] dark:text-[#94A3B8]"
                }`}
              >
                {earlyAllPool.length}
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "critical"}
              onClick={() => handleTabChange("critical")}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs sm:text-[13px] font-medium transition-colors whitespace-nowrap ${
                activeTab === "critical"
                  ? "bg-[#FEF2F2] text-[#991B1B] ring-1 ring-[#FECACA] shadow-sm dark:bg-[#EF4444]/15 dark:text-[#F8FAFC] dark:ring-[#EF4444]/50 dark:shadow-none"
                  : "text-[#475569] hover:text-[#0F172A] hover:bg-[#F8FAFC] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] dark:hover:bg-[#1E293B]/60"
              }`}
            >
              <Flame
                className={`h-3.5 w-3.5 shrink-0 ${
                  activeTab === "critical"
                    ? "text-[#B91C1C] dark:text-[#EF4444]"
                    : "text-[#64748B] dark:text-[#94A3B8]"
                }`}
              />
              <span>Kriittiset (80°+)</span>
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums ${
                  activeTab === "critical"
                    ? "bg-[#FEE2E2] text-[#991B1B] dark:bg-[#EF4444]/20 dark:text-[#FECACA]"
                    : "bg-[#F1F5F9] text-[#475569] dark:bg-[#0B1120] dark:text-[#94A3B8]"
                }`}
              >
                {criticalAllPool.length}
              </span>
            </button>
          </div>

          <p className="text-[11px] text-[#64748B] dark:text-[#94A3B8]">
            Valitse yritys listalta tai tutkalta tarkastellaksesi signaaleja
          </p>
        </div>
      </div>

      {/* 1. 2-PALSTAINEN RINNAKKAISASETTELU JO md: (768px) LEVEYDELTÄ */}
      <div className="grid grid-cols-1 md:grid-cols-[1.15fr_0.85fr] gap-5 items-stretch">
        {/* ============================================================
            VASEN PALSTA: INTERAKTIIVINEN TUTKA + TILASTOTIEDOT
           ============================================================ */}
        <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32] p-4 flex flex-col justify-between relative overflow-hidden shadow-sm dark:shadow-xl dark:shadow-black/25">
          {/* YLÄREUNA: Seurattujen määrä, live-aikaleima ja toimialan pikavalinnat */}
          <div className="z-10 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
              {/* Vasen yläkulma */}
              <div className="flex items-center gap-2">
                <Radio className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-[#F59E0B]" />
                <span className="font-semibold text-[#1E3A8A] dark:text-[#F8FAFC]">
                  SEURANNASSA {companies.length} TYÖNANTAJAA
                </span>
              </div>

              {/* Oikea yläkulma */}
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-[#15803D] dark:text-[#10B981] font-semibold">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#15803D] dark:bg-[#10B981] opacity-60" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-[#15803D] dark:bg-[#10B981]" />
                  </span>
                  LIVE
                </span>
                <span className="text-[#CBD5E1] dark:text-[#334155]">·</span>
                <span className="text-[#475569] dark:text-[#94A3B8]">
                  {relativeUpdateLabel}
                </span>
              </div>
            </div>

            {/* Toimialan pikavalintapillerit siististi yläpalkissa */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {filterButtons.map((btn) => {
                const active = radarMode === btn.key;
                return (
                  <button
                    key={btn.key}
                    type="button"
                    onClick={() => handleModeChange(btn.key)}
                    className={`shrink-0 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      active
                        ? "border-[#93C5FD] bg-[#EFF6FF] text-[#1E3A8A] dark:border-[#F59E0B]/60 dark:bg-[#F59E0B]/15 dark:text-[#F8FAFC]"
                        : "border-[#E2E8F0] bg-[#F8FAFC] text-[#475569] hover:border-[#CBD5E1] hover:text-[#0F172A] dark:border-[#1E293B] dark:bg-[#0B1120]/70 dark:text-[#94A3B8] dark:hover:border-[#334155] dark:hover:text-[#F8FAFC]"
                    }`}
                  >
                    {btn.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* KESKIOSA: RESPONSIIVINEN TUTKA (w-full max-w-[400px] aspect-square) */}
          <div className="relative w-full max-w-[400px] mx-auto my-2 aspect-square">
            <svg
              viewBox={`0 0 ${VIEWBOX_SIZE} ${VIEWBOX_SIZE}`}
              className="w-full h-full select-none block"
              role="img"
              aria-label="Interaktiivinen YT-tutka"
            >
              <defs>
                <clipPath id="radar-clip">
                  <circle cx={CENTER} cy={CENTER} r={OUTER_RADIUS} />
                </clipPath>

                <linearGradient
                  id="radarSweepGrad"
                  gradientUnits="userSpaceOnUse"
                  x1={CENTER}
                  y1={CENTER - OUTER_RADIUS}
                  x2={sweepEndX}
                  y2={sweepEndY}
                >
                  <stop
                    offset="0%"
                    style={{
                      stopColor: "var(--radar-sweep-color)",
                      stopOpacity: 0,
                    }}
                  />
                  <stop
                    offset="55%"
                    style={{
                      stopColor: "var(--radar-sweep-color)",
                      stopOpacity: "var(--radar-sweep-mid-opacity)",
                    }}
                  />
                  <stop
                    offset="100%"
                    style={{
                      stopColor: "var(--radar-sweep-color)",
                      stopOpacity: "var(--radar-sweep-end-opacity)",
                    }}
                  />
                </linearGradient>

                <radialGradient id="radarSurfaceGrad" cx="50%" cy="50%" r="50%">
                  <stop
                    offset="0%"
                    style={{ stopColor: "var(--radar-surface-inner)" }}
                    stopOpacity="1"
                  />
                  <stop
                    offset="100%"
                    style={{ stopColor: "var(--radar-surface-outer)" }}
                    stopOpacity="1"
                  />
                </radialGradient>
              </defs>

              {/* Tutkan ulkokehä (r = 200) */}
              <circle
                cx={CENTER}
                cy={CENTER}
                r={OUTER_RADIUS}
                fill="url(#radarSurfaceGrad)"
                style={{ stroke: "var(--radar-outer-stroke)" }}
                strokeWidth="1.25"
              />

              {/* Sisäruudukko ja pyörivä säde clipPathin sisällä */}
              <g clipPath="url(#radar-clip)">
                <circle
                  cx={CENTER}
                  cy={CENTER}
                  r={150}
                  fill="none"
                  style={{ stroke: "var(--radar-ring)" }}
                  strokeWidth="1"
                  strokeDasharray="3 4"
                />
                <circle
                  cx={CENTER}
                  cy={CENTER}
                  r={108}
                  fill="none"
                  style={{ stroke: "var(--radar-ring)" }}
                  strokeWidth="1"
                  strokeDasharray="3 4"
                />
                <circle
                  cx={CENTER}
                  cy={CENTER}
                  r={66}
                  fill="none"
                  style={{ stroke: "var(--radar-critical-ring)" }}
                  strokeOpacity="0.65"
                  strokeWidth="1"
                />

                <line
                  x1={CENTER}
                  y1={CENTER - OUTER_RADIUS}
                  x2={CENTER}
                  y2={CENTER + OUTER_RADIUS}
                  style={{ stroke: "var(--radar-axis)" }}
                  strokeWidth="1"
                />
                <line
                  x1={CENTER - OUTER_RADIUS}
                  y1={CENTER}
                  x2={CENTER + OUTER_RADIUS}
                  y2={CENTER}
                  style={{ stroke: "var(--radar-axis)" }}
                  strokeWidth="1"
                />

                {/* Natiivi SVG animateTransform: tarkasti keskipisteen (220, 220) ympäri */}
                <g>
                  <animateTransform
                    attributeName="transform"
                    type="rotate"
                    from="0 220 220"
                    to="360 220 220"
                    dur="8s"
                    repeatCount="indefinite"
                  />
                  <path
                    d={`M ${CENTER} ${CENTER} L ${CENTER} ${CENTER - OUTER_RADIUS} A ${OUTER_RADIUS} ${OUTER_RADIUS} 0 0 1 ${sweepEndX} ${sweepEndY} Z`}
                    fill="url(#radarSweepGrad)"
                  />
                  <line
                    x1={CENTER}
                    y1={CENTER}
                    x2={sweepEndX}
                    y2={sweepEndY}
                    style={{
                      stroke: "var(--radar-sweep-color)",
                      strokeOpacity: "var(--radar-sweep-line-opacity)",
                    }}
                    strokeWidth="1.5"
                  />
                </g>
              </g>

              {/* Keskipiste */}
              <circle
                cx={CENTER}
                cy={CENTER}
                r="3.5"
                style={{ fill: "var(--radar-center-fill)" }}
              />
              <circle
                cx={CENTER}
                cy={CENTER}
                r="8"
                fill="none"
                style={{
                  stroke: "var(--radar-center-fill)",
                  strokeOpacity: "var(--radar-center-ring-opacity)",
                }}
                strokeWidth="1"
              />

              {/* Hillityt asteikkotekstit pystyakselin alaosassa (vapaa vyöhyke 90°) */}
              <g opacity="0.65" className="pointer-events-none">
                <text
                  x={CENTER + 5}
                  y={CENTER + 150 - 4}
                  style={{ fill: "var(--radar-scale-text)" }}
                  fontSize="10"
                  fontFamily="monospace"
                >
                  40°
                </text>
                <text
                  x={CENTER + 5}
                  y={CENTER + 108 - 4}
                  style={{ fill: "var(--radar-scale-text)" }}
                  fontSize="10"
                  fontFamily="monospace"
                >
                  60°
                </text>
                <text
                  x={CENTER + 5}
                  y={CENTER + 66 - 4}
                  style={{ fill: "var(--radar-scale-text)" }}
                  fontSize="10"
                  fontFamily="monospace"
                >
                  80°
                </text>
              </g>

              {/* 5 yrityspistettä (SVG-hehku, sonar-ping ja target lock) */}
              {radarTargets.map((company, index) => {
                const style = getTempStyle(
                  company.current_temp,
                  company.is_yt_concluded
                );
                const angleDeg =
                  SECTOR_ANGLES_DEG[index % SECTOR_ANGLES_DEG.length];
                const angleRad = (angleDeg * Math.PI) / 180;
                const dist = tempToRadarRadius(company.current_temp, index);

                const cx = +(CENTER + Math.cos(angleRad) * dist).toFixed(1);
                const cy = +(CENTER + Math.sin(angleRad) * dist).toFixed(1);
                const isLocked = lockedCompany?.id === company.id;

                // Ytimen pisteen säde lämpötilan mukaan: 10 / 12 / 14
                const dotR = Math.min(14, getTargetDotRadius(company.current_temp));
                const haloR = dotR + 8;
                const lockR = dotR + 11;
                const bracketArm = 7;

                return (
                  <g
                    key={company.id}
                    aria-label={`${company.name} (${company.current_temp}°)`}
                    onClick={() => {
                      setLockedIndex(index);
                      onSelectCompany(company);
                    }}
                    onMouseEnter={() => setLockedIndex(index)}
                    className="cursor-pointer"
                    style={{
                      transform: `translate(${cx}px, ${cy}px)`,
                      transition:
                        "transform 550ms cubic-bezier(0.22, 1, 0.36, 1)",
                    }}
                  >
                    {/* ============================================================
                        VAALEA PÄIVÄ-TILA: murretut mattapisteet ilman neonhehkua
                       ============================================================ */}
                    <g className="dark:hidden">
                      {isLocked && (
                        <g className="pointer-events-none">
                          <circle
                            cx="0"
                            cy="0"
                            r={14}
                            fill="none"
                            stroke="#93C5FD"
                            strokeWidth="1.25"
                            strokeDasharray="3 3"
                          />
                          <path
                            d="M -17 -12 L -17 -17 L -12 -17 M 12 -17 L 17 -17 L 17 -12 M 17 12 L 17 17 L 12 17 M -12 17 L -17 17 L -17 12"
                            fill="none"
                            stroke="#1E3A8A"
                            strokeWidth="1.75"
                            strokeLinecap="round"
                          />
                        </g>
                      )}

                      <circle
                        cx="0"
                        cy="0"
                        r={9}
                        fill={getLightMatteDotHex(
                          company.current_temp,
                          company.is_yt_concluded
                        )}
                        stroke="#FFFFFF"
                        strokeWidth="2"
                      />
                    </g>

                    {/* ============================================================
                        ALKUPERÄINEN TUMMA YÖ-TILA: täysin ennallaan
                       ============================================================ */}
                    <g className="hidden dark:block">
                      {/* Pehmeä hehkukehä (r + 8) */}
                      <circle
                        cx="0"
                        cy="0"
                        r={haloR}
                        fill={style.darkHex}
                        fillOpacity={isLocked ? 0.32 : 0.22}
                      />

                      {/* Laajeneva sonar-ping -rengas */}
                      <circle
                        cx="0"
                        cy="0"
                        r={dotR}
                        fill="none"
                        stroke={style.darkHex}
                        strokeWidth={isLocked ? "2" : "1.4"}
                        opacity="0.65"
                      >
                        <animate
                          attributeName="r"
                          from={String(dotR)}
                          to={String(dotR + (isLocked ? 26 : 16))}
                          dur={isLocked ? "2.1s" : `${2.7 + index * 0.25}s`}
                          repeatCount="indefinite"
                        />
                        <animate
                          attributeName="opacity"
                          from={isLocked ? "0.8" : "0.45"}
                          to="0"
                          dur={isLocked ? "2.1s" : `${2.7 + index * 0.25}s`}
                          repeatCount="indefinite"
                        />
                      </circle>

                      {/* Valitun kohteen näkyvä tähtäinkehys (target lock) */}
                      {isLocked && (
                        <g className="pointer-events-none">
                          <circle
                            cx="0"
                            cy="0"
                            r={lockR - 3}
                            fill="none"
                            stroke="#F8FAFC"
                            strokeOpacity="0.55"
                            strokeWidth="1.2"
                            strokeDasharray="4 3"
                          />
                          <path
                            d={`M ${-lockR} ${-lockR + bracketArm} L ${-lockR} ${-lockR} L ${-lockR + bracketArm} ${-lockR} M ${lockR - bracketArm} ${-lockR} L ${lockR} ${-lockR} L ${lockR} ${-lockR + bracketArm} M ${lockR} ${lockR - bracketArm} L ${lockR} ${lockR} L ${lockR - bracketArm} ${lockR} M ${-lockR + bracketArm} ${lockR} L ${-lockR} ${lockR} L ${-lockR} ${lockR - bracketArm}`}
                            fill="none"
                            stroke="#F59E0B"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                          />
                        </g>
                      )}

                      {/* Ytimen piste */}
                      <circle
                        cx="0"
                        cy="0"
                        r={dotR}
                        fill={style.darkHex}
                        stroke="#0B1120"
                        strokeWidth="2.2"
                      />
                      {/* Hienovarainen sisävalo pisteen ytimessä */}
                      <circle
                        cx={-dotR * 0.28}
                        cy={-dotR * 0.28}
                        r={Math.max(2.5, dotR * 0.28)}
                        fill="#FFFFFF"
                        fillOpacity="0.35"
                        className="pointer-events-none"
                      />
                    </g>
                  </g>
                );
              })}
            </svg>

            {/* Kompakti HTML-pillerikerros (yhdistetty `Nimi · 93°`, max-w-[115px] truncate, z-20 lukitulle) */}
            <div className="pointer-events-none absolute inset-0">
              {radarTargets.map((company, index) => {
                const angleDeg =
                  SECTOR_ANGLES_DEG[index % SECTOR_ANGLES_DEG.length];
                const angleRad = (angleDeg * Math.PI) / 180;
                const dist = tempToRadarRadius(company.current_temp, index);
                const cx = CENTER + Math.cos(angleRad) * dist;
                const cy = CENTER + Math.sin(angleRad) * dist;
                const dotR = Math.min(14, getTargetDotRadius(company.current_temp));
                const isLocked = lockedCompany?.id === company.id;
                const shortLabel = getShortName(company.name);
                const pillBadgeClasses = getRadarPillBadgeClasses(
                  company.current_temp,
                  company.is_yt_concluded
                );

                // Sijoita pilleri säteen suuntaan ulospäin: ylin kohde (-90°) ylös, muut pisteen alapuolelle ja hieman ulospäin
                const isTopTarget = angleDeg === -90;
                const radialNudgeX = isTopTarget
                  ? 0
                  : Math.cos(angleRad) > 0
                    ? angleDeg === 54
                      ? 22
                      : 10
                    : angleDeg === 126
                      ? -22
                      : -10;

                const pillX = Math.max(
                  78,
                  Math.min(VIEWBOX_SIZE - 78, cx + radialNudgeX)
                );
                const pillY = isTopTarget
                  ? Math.max(18, cy - dotR - 20)
                  : Math.min(VIEWBOX_SIZE - 18, cy + dotR + 20);

                return (
                  <button
                    key={company.id}
                    type="button"
                    title={`${company.name} (${company.current_temp}°)`}
                    onClick={() => {
                      setLockedIndex(index);
                      onSelectCompany(company);
                    }}
                    onMouseEnter={() => setLockedIndex(index)}
                    style={{
                      left: `${((pillX / VIEWBOX_SIZE) * 100).toFixed(2)}%`,
                      top: `${((pillY / VIEWBOX_SIZE) * 100).toFixed(2)}%`,
                    }}
                    className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 inline-flex items-center gap-1.5 rounded-full border pl-2.5 pr-1.5 py-0.5 shadow-none dark:shadow-lg dark:shadow-black/60 transition-all duration-300 cursor-pointer whitespace-nowrap ${
                      isLocked
                        ? "z-20 border-[#93C5FD] bg-[#EFF6FF] dark:border-[#F59E0B]/70 dark:bg-[#0B1120]/95 scale-[1.03]"
                        : "z-10 border-[#CBD5E1] bg-[#FFFFFF] hover:z-20 hover:border-[#94A3B8] dark:border-[#334155]/90 dark:bg-[#0B1120]/95 dark:hover:border-[#475569]"
                    }`}
                  >
                    <span
                      title={company.name}
                      className="max-w-[115px] truncate text-[11px] sm:text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] leading-tight"
                    >
                      {shortLabel}
                    </span>
                    <span
                      className="text-[#94A3B8] dark:text-[#475569] text-[10px]"
                      aria-hidden="true"
                    >
                      ·
                    </span>
                    <span
                      className={`inline-flex items-center rounded-full px-1.5 py-0.5 font-mono text-[10px] sm:text-[11px] font-bold leading-none tabular-nums ${pillBadgeClasses}`}
                    >
                      {company.current_temp}°
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* ALAREUNAN TILASTORIVI */}
          <div className="z-10 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] dark:border-[#1E293B]/80 pt-2.5 text-[11px] font-mono">
            {/* Vasen alakulma */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[#475569] dark:text-[#94A3B8]">
              <span>
                AKTIIVISIA:{" "}
                <strong className="text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
                  {telemetry.activeCount} / {companies.length}
                </strong>
              </span>
              {telemetry.hottestIndustry && (
                <>
                  <span className="text-[#CBD5E1] dark:text-[#334155]">·</span>
                  <span>
                    KUUMIN:{" "}
                    <strong className="text-[#1E3A8A] dark:text-[#F59E0B]">
                      {telemetry.hottestIndustry.industry}
                    </strong>
                  </span>
                </>
              )}
            </div>

            {/* Oikea alakulma */}
            <div className="flex items-center gap-2 text-[#475569] dark:text-[#94A3B8] tabular-nums">
              <span>
                KRIITTISET ≥80°:{" "}
                <strong className="text-[#B91C1C] dark:text-[#EF4444]">
                  {telemetry.criticalCount}
                </strong>
              </span>
              <span className="text-[#CBD5E1] dark:text-[#334155]">·</span>
              <span>
                KORKEAT ≥60°:{" "}
                <strong className="text-[#C2410C] dark:text-[#F97316]">
                  {telemetry.highCount}
                </strong>
              </span>
            </div>
          </div>
        </div>

        {/* ============================================================
            OIKEA PALSTA: VALITTU TYÖNANTAJAKORTTI + TOP 5 PIKALISTA
           ============================================================ */}
        <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32] flex flex-col justify-between overflow-hidden shadow-sm dark:shadow-xl dark:shadow-black/25">
          {/* YLÄOSA: Kompakti "VALITTU TYÖNANTAJAKORTTI" */}
          {lockedCompany && (
            <div className="relative border-b border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#1E293B] dark:bg-[#0B1120]/40 p-4 sm:p-5">
              {/* 6s seurannan etenemispalkki */}
              <div className="absolute inset-x-0 top-0 h-[2px] bg-[#E2E8F0] dark:bg-[#1E293B] overflow-hidden">
                {!isAutoCyclePaused ? (
                  <motion.div
                    key={`${activeTab}-${radarMode}-${lockedCompany.id}`}
                    initial={{ width: "0%" }}
                    animate={{ width: "100%" }}
                    transition={{
                      duration: AUTO_CYCLE_MS / 1000,
                      ease: "linear",
                    }}
                    className="h-full bg-[#1E3A8A] dark:bg-[#F59E0B]"
                  />
                ) : (
                  <div className="h-full w-full bg-[#93C5FD] dark:bg-[#F59E0B]/35" />
                )}
              </div>

              <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-widest mb-2.5">
                <span className="inline-flex items-center gap-1.5 text-[#1E3A8A] dark:text-[#F59E0B] font-semibold">
                  <Crosshair className="h-3 w-3" />
                  Valittu työnantajakortti
                </span>
                <span className="inline-flex items-center gap-1 text-[#475569] dark:text-[#64748B]">
                  {isAutoCyclePaused
                    ? "Klikkaa lukitaksesi"
                    : "Automaattinen seuranta"}
                </span>
              </div>

              <AnimatePresence mode="wait">
                <motion.div
                  key={lockedCompany.id}
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16 }}
                  className="space-y-3"
                >
                  {(() => {
                    const style = getTempStyle(
                      lockedCompany.current_temp,
                      lockedCompany.is_yt_concluded
                    );
                    const eventTag = lockedCompany.is_yt_concluded
                      ? "YT päättyneet"
                      : lockedCompany.latest_event_type
                        ? SHORT_EVENT_LABELS[lockedCompany.latest_event_type]
                        : null;
                    const riseDisplay = getRiseDisplay(lockedCompany);

                    return (
                      <>
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h3
                              title={lockedCompany.name}
                              className="font-semibold text-lg text-[#0F172A] dark:text-[#F8FAFC] leading-tight truncate"
                            >
                              {lockedCompany.name}
                            </h3>
                            <p className="mt-0.5 text-xs text-[#475569] dark:text-[#94A3B8] truncate">
                              {lockedCompany.industry}
                            </p>
                          </div>

                          <div className="flex flex-col items-end shrink-0">
                            <span
                              className={`inline-flex items-center rounded-lg border px-2.5 py-1 font-mono text-xl font-bold tabular-nums leading-none ${style.bgClass} ${style.textClass} ${style.borderClass}`}
                            >
                              {lockedCompany.current_temp}°
                            </span>
                            {riseDisplay && (
                              <span className="mt-1 font-mono text-[10px] text-[#475569] dark:text-[#94A3B8] tabular-nums">
                                {formatTempChange(riseDisplay.value)}{" "}
                                {riseDisplay.period}
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          {eventTag && (
                            <span
                              className={`inline-flex items-center rounded border px-2 py-0.5 font-medium ${style.bgClass} ${style.textClass} ${style.borderClass}`}
                            >
                              {eventTag}
                            </span>
                          )}
                          {lockedCompany.latest_source_name && (
                            <span className="rounded border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#0B1120] px-2 py-0.5 text-[#475569] dark:text-[#94A3B8]">
                              {lockedCompany.latest_source_name}
                            </span>
                          )}
                        </div>

                        {/* 2 rivin tiivistelmä */}
                        <p className="text-xs leading-relaxed text-[#475569] dark:text-[#94A3B8] line-clamp-2 min-h-[2.45rem]">
                          {lockedCompany.latest_summary ??
                            "Ei tuoretta uutistiivistelmää. Seuraamme julkisia tiedotteita reaaliajassa."}
                        </p>

                        <button
                          type="button"
                          onClick={() => onSelectCompany(lockedCompany)}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#0F172A] bg-[#0F172A] hover:bg-[#1E293B] text-[#FFFFFF] dark:border-[#F59E0B]/45 dark:bg-[#F59E0B]/15 dark:hover:bg-[#F59E0B]/25 dark:text-[#F59E0B] px-3.5 py-2 text-xs font-semibold transition-colors"
                        >
                          Avaa tiedot
                          <ArrowRight className="h-3.5 w-3.5" />
                        </button>
                      </>
                    );
                  })()}
                </motion.div>
              </AnimatePresence>
            </div>
          )}

          {/* ALAOSA: Tiivis TOP 5 PIKALISTA (kompaktit rivit 1:1 korkeudelle) */}
          <div className="p-4 flex-1 flex flex-col justify-between">
            <div className="mb-2 flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-[#475569] dark:text-[#94A3B8]">
              <span>
                {activeTab === "early"
                  ? radarMode === "all"
                    ? `Ennakkosignaalit · Top ${radarTargets.length}`
                    : `${radarMode} · Ennakko ${radarTargets.length}`
                  : radarMode === "all"
                    ? `Kriittiset (80°+) · Top ${radarTargets.length}`
                    : `${radarMode} · Kriittiset ${radarTargets.length}`}
              </span>
              <span>{activeTab === "early" ? "Nousu / Lämpö" : "Lämpö"}</span>
            </div>

            {radarTargets.length === 0 ? (
              <div className="my-auto py-8 px-4 text-center space-y-2.5">
                <p className="text-xs font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                  {activeTab === "early"
                    ? "Ei ennakkosignaaleja (40–79°) tällä suodatuksella."
                    : "Ei kriittisiä (80°+) kohteita tällä suodatuksella."}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2">
                  {radarMode !== "all" && (
                    <button
                      type="button"
                      onClick={() => handleModeChange("all")}
                      className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-xs font-medium text-[#0F172A] hover:bg-[#F1F5F9] dark:border-[#1E293B] dark:bg-[#0B1120] dark:text-[#F8FAFC] dark:hover:bg-[#1E293B]"
                    >
                      Näytä kaikki toimialat
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      handleTabChange(
                        activeTab === "early" ? "critical" : "early"
                      )
                    }
                    className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#1E3A8A] hover:bg-[#EFF6FF] dark:border-[#334155] dark:bg-[#0B1120] dark:text-[#F59E0B] dark:hover:bg-[#1E293B]"
                  >
                    {activeTab === "early"
                      ? "Siirry kriittisiin (80°+)"
                      : "Siirry ennakkosignaaleihin"}
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-1.5 my-auto">
                {radarTargets.map((company, index) => {
                  const style = getTempStyle(
                    company.current_temp,
                    company.is_yt_concluded
                  );
                  const isLocked = lockedCompany?.id === company.id;
                  const rise = getRiseDisplay(company);

                  return (
                    <button
                      key={company.id}
                      type="button"
                      onClick={() => {
                        setLockedIndex(index);
                        onSelectCompany(company);
                      }}
                      onMouseEnter={() => setLockedIndex(index)}
                      className={`w-full flex items-center gap-2.5 rounded-lg border px-2.5 py-2 text-left transition-colors ${
                        isLocked
                          ? "bg-[#EFF6FF] border-[#93C5FD] dark:bg-[#1E293B]/85 dark:border-[#F59E0B]/45"
                          : "bg-[#F8FAFC] border-transparent hover:bg-[#F1F5F9] dark:bg-[#0B1120]/40 dark:hover:bg-[#1E293B]/50"
                      }`}
                    >
                      <span
                        className={`flex h-5 w-5 shrink-0 items-center justify-center rounded font-mono text-[11px] font-semibold ${
                          isLocked
                            ? "bg-[#DBEAFE] text-[#1E3A8A] dark:bg-[#F59E0B]/20 dark:text-[#F59E0B]"
                            : "bg-[#FFFFFF] border border-[#E2E8F0] text-[#475569] dark:bg-[#0B1120] dark:border-transparent dark:text-[#94A3B8]"
                        }`}
                      >
                        {index + 1}
                      </span>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span
                            title={company.name}
                            className="truncate text-xs sm:text-sm font-medium text-[#0F172A] dark:text-[#F8FAFC]"
                          >
                            {getShortName(company.name)}
                          </span>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {activeTab === "early" && rise && rise.value > 0 && (
                              <span className="rounded border border-[#FDE68A] bg-[#FFFBEB] px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none text-[#92400E] dark:border-[#F59E0B]/35 dark:bg-[#F59E0B]/15 dark:text-[#FCD34D] tabular-nums">
                                +{rise.value}° {rise.period}
                              </span>
                            )}
                            <span
                              className="font-mono text-xs sm:text-sm font-bold tabular-nums"
                              style={{ color: style.cssColor }}
                            >
                              {company.current_temp}°
                            </span>
                          </div>
                        </div>
                        <div className="mt-1 h-[4px] w-full overflow-hidden rounded-full bg-[#E2E8F0] dark:bg-[#0B1120]">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{
                              width: `${company.current_temp}%`,
                              backgroundColor: getTopListBarFill(
                                company.current_temp,
                                company.is_yt_concluded
                              ),
                            }}
                          />
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
