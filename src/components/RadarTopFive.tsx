"use client";

import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Activity,
  ArrowRight,
  Crosshair,
  Pause,
  Radio,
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

function getTargetDotRadius(temp: number): number {
  if (temp >= 80) return 15;
  if (temp >= 60) return 12;
  return 10;
}

function getFilledBadgeFill(temp: number, isConcluded = false): string {
  if (isConcluded) return "#475569";
  if (temp >= 80) return "#DC2626";
  if (temp >= 60) return "#EA580C";
  if (temp >= 30) return "#D97706";
  return "#059669";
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

  const radarTargets = useMemo(() => {
    const industryPool =
      radarMode === "all"
        ? companies
        : companies.filter((c) => c.industry === radarMode);

    // Suodata `YT päättyneet` kokonaan pois RADAR & TOP 5 PIKALISTA -ennustelistalta
    const forecastPool = industryPool
      .filter((c) => !isConcludedCompany(c))
      .sort((a, b) => {
        if (b.current_temp !== a.current_temp) {
          return b.current_temp - a.current_temp;
        }
        if (b.signal_count_30d !== a.signal_count_30d) {
          return b.signal_count_30d - a.signal_count_30d;
        }
        return a.name.localeCompare(b.name, "fi");
      });

    return forecastPool.slice(0, 5);
  }, [companies, radarMode]);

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

  function handleModeChange(mode: "all" | Industry) {
    setRadarMode(mode);
    setLockedIndex(0);
  }

  const filterButtons: Array<{ key: "all" | Industry; label: string }> = [
    { key: "all", label: "Kaikki" },
    ...telemetry.topFilterIndustries.map((ind) => ({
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
      {/* Osion otsikkorivi */}
      <div className="mb-3.5 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-widest text-[#F59E0B]">
            <Activity className="h-3.5 w-3.5" />
            <span>Mission Control · Live-tutka</span>
          </div>
          <h2 className="mt-0.5 text-xl sm:text-2xl font-semibold tracking-tight text-[#F8FAFC]">
            Tutkan kuumin viisikko
          </h2>
        </div>
        <p className="text-xs text-[#94A3B8]">
          Hover lukitsee kohteen · klikkaus avaa pikakortin
        </p>
      </div>

      {/* 1. 2-PALSTAINEN RINNAKKAISASETTELU JO md: (768px) LEVEYDELTÄ */}
      <div className="grid grid-cols-1 md:grid-cols-[1.15fr_0.85fr] gap-5 items-stretch">
        {/* ============================================================
            VASEN PALSTA: TÄYTELÄINEN TUTKA + 4 KULMAN HUD-TELEMETRIA
           ============================================================ */}
        <div className="rounded-2xl border border-[#1E293B] bg-[#151E32] p-4 flex flex-col justify-between relative overflow-hidden shadow-xl shadow-black/25">
          {/* YLÄREUNA: Vasen & oikea kulma + toimialan pikavalintapillerit */}
          <div className="z-10 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
              {/* Vasen yläkulma */}
              <div className="flex items-center gap-2">
                <Radio className="h-3.5 w-3.5 text-[#F59E0B]" />
                <span className="font-semibold text-[#F8FAFC]">
                  RADAR // FIN-{companies.length}
                </span>
              </div>

              {/* Oikea yläkulma */}
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1.5 text-[#10B981] font-semibold">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10B981] opacity-75" />
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-[#10B981]" />
                  </span>
                  LIVE
                </span>
                <span className="text-[#334155]">·</span>
                <span className="text-[#94A3B8]">{relativeUpdateLabel}</span>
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
                        ? "border-[#F59E0B]/60 bg-[#F59E0B]/15 text-[#F8FAFC]"
                        : "border-[#1E293B] bg-[#0B1120]/70 text-[#94A3B8] hover:border-[#334155] hover:text-[#F8FAFC]"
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
                  id="amberSweepGrad"
                  gradientUnits="userSpaceOnUse"
                  x1={CENTER}
                  y1={CENTER - OUTER_RADIUS}
                  x2={sweepEndX}
                  y2={sweepEndY}
                >
                  <stop offset="0%" stopColor="#F59E0B" stopOpacity="0" />
                  <stop offset="55%" stopColor="#F59E0B" stopOpacity="0.14" />
                  <stop offset="100%" stopColor="#F97316" stopOpacity="0.35" />
                </linearGradient>

                <radialGradient id="radarSurfaceGrad" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#151E32" stopOpacity="0.95" />
                  <stop offset="100%" stopColor="#0B1120" stopOpacity="1" />
                </radialGradient>
              </defs>

              {/* Tutkan ulkokehä (r = 200) */}
              <circle
                cx={CENTER}
                cy={CENTER}
                r={OUTER_RADIUS}
                fill="url(#radarSurfaceGrad)"
                stroke="#1E293B"
                strokeWidth="1.5"
              />

              {/* Sisäruudukko ja pyörivä säde clipPathin sisällä */}
              <g clipPath="url(#radar-clip)">
                <circle
                  cx={CENTER}
                  cy={CENTER}
                  r={150}
                  fill="none"
                  stroke="#1E293B"
                  strokeWidth="1"
                  strokeDasharray="3 4"
                />
                <circle
                  cx={CENTER}
                  cy={CENTER}
                  r={108}
                  fill="none"
                  stroke="#1E293B"
                  strokeWidth="1"
                  strokeDasharray="3 4"
                />
                <circle
                  cx={CENTER}
                  cy={CENTER}
                  r={66}
                  fill="none"
                  stroke="#EF4444"
                  strokeOpacity="0.28"
                  strokeWidth="1"
                />

                <line
                  x1={CENTER}
                  y1={CENTER - OUTER_RADIUS}
                  x2={CENTER}
                  y2={CENTER + OUTER_RADIUS}
                  stroke="#1E293B"
                  strokeWidth="1"
                />
                <line
                  x1={CENTER - OUTER_RADIUS}
                  y1={CENTER}
                  x2={CENTER + OUTER_RADIUS}
                  y2={CENTER}
                  stroke="#1E293B"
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
                    fill="url(#amberSweepGrad)"
                  />
                  <line
                    x1={CENTER}
                    y1={CENTER}
                    x2={sweepEndX}
                    y2={sweepEndY}
                    stroke="#F59E0B"
                    strokeOpacity="0.82"
                    strokeWidth="2"
                  />
                </g>
              </g>

              {/* Keskipiste */}
              <circle cx={CENTER} cy={CENTER} r="3.5" fill="#F59E0B" />
              <circle
                cx={CENTER}
                cy={CENTER}
                r="8"
                fill="none"
                stroke="#F59E0B"
                strokeOpacity="0.32"
                strokeWidth="1"
              />

              {/* Hillityt asteikkotekstit pystyakselin alaosassa (vapaa vyöhyke 90°) */}
              <g opacity="0.4" className="pointer-events-none">
                <text
                  x={CENTER + 5}
                  y={CENTER + 150 - 4}
                  fill="#94A3B8"
                  fontSize="10"
                  fontFamily="monospace"
                >
                  30°
                </text>
                <text
                  x={CENTER + 5}
                  y={CENTER + 108 - 4}
                  fill="#94A3B8"
                  fontSize="10"
                  fontFamily="monospace"
                >
                  60°
                </text>
                <text
                  x={CENTER + 5}
                  y={CENTER + 66 - 4}
                  fill="#94A3B8"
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
                    <title>
                      {company.name} ({company.current_temp}°)
                    </title>
                    {/* Pehmeä hehkukehä (r + 8) jokaisen pisteen ympärillä */}
                    <circle
                      cx="0"
                      cy="0"
                      r={haloR}
                      fill={style.hex}
                      fillOpacity={isLocked ? 0.32 : 0.22}
                    />

                    {/* Laajeneva sonar-ping -rengas */}
                    <circle
                      cx="0"
                      cy="0"
                      r={dotR}
                      fill="none"
                      stroke={style.hex}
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
                      fill={style.hex}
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
                const badgeFill = getFilledBadgeFill(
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
                    className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 inline-flex items-center gap-1.5 rounded-full border bg-[#0B1120]/95 pl-2.5 pr-1.5 py-0.5 shadow-lg shadow-black/60 transition-all duration-300 cursor-pointer whitespace-nowrap ${
                      isLocked
                        ? "z-20 border-[#F59E0B]/70 ring-1 ring-[#F59E0B]/40 scale-[1.04]"
                        : "z-10 border-[#334155]/90 hover:z-20 hover:border-[#475569]"
                    }`}
                  >
                    <span
                      title={company.name}
                      className="max-w-[115px] truncate text-[11px] sm:text-xs font-semibold text-[#F8FAFC] leading-tight"
                    >
                      {shortLabel}
                    </span>
                    <span className="text-[#475569] text-[10px]" aria-hidden="true">
                      ·
                    </span>
                    <span
                      style={{ backgroundColor: badgeFill }}
                      className="inline-flex items-center rounded-full px-1.5 py-0.5 font-mono text-[10px] sm:text-[11px] font-bold leading-none text-white tabular-nums"
                    >
                      {company.current_temp}°
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* ALAREUNAN 2 HUD-NURKKAA: Vasen alakulma + Oikea alakulma */}
          <div className="z-10 flex flex-wrap items-center justify-between gap-2 border-t border-[#1E293B]/80 pt-2.5 text-[11px] font-mono">
            {/* Vasen alakulma */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[#94A3B8]">
              <span>
                AKTIIVISIA:{" "}
                <strong className="text-[#F8FAFC] tabular-nums">
                  {telemetry.activeCount} / {companies.length}
                </strong>
              </span>
              {telemetry.hottestIndustry && (
                <>
                  <span className="text-[#334155]">·</span>
                  <span>
                    KUUMIN:{" "}
                    <strong className="text-[#F59E0B]">
                      {telemetry.hottestIndustry.industry}
                    </strong>
                  </span>
                </>
              )}
            </div>

            {/* Oikea alakulma */}
            <div className="flex items-center gap-2 text-[#94A3B8] tabular-nums">
              <span>
                KRIITTISET ≥80°:{" "}
                <strong className="text-[#EF4444]">
                  {telemetry.criticalCount}
                </strong>
              </span>
              <span className="text-[#334155]">·</span>
              <span>
                KORKEAT ≥60°:{" "}
                <strong className="text-[#F97316]">
                  {telemetry.highCount}
                </strong>
              </span>
            </div>
          </div>
        </div>

        {/* ============================================================
            OIKEA PALSTA: LUKITTU KOHDE + TIIVIS TOP 5 PIKALISTA (1:1 korkeus)
           ============================================================ */}
        <div className="rounded-2xl border border-[#1E293B] bg-[#151E32] flex flex-col justify-between overflow-hidden shadow-xl shadow-black/25">
          {/* YLÄOSA: Kompakti "LUKITTU KOHDE" -kortti + 6s automaattikierto */}
          {lockedCompany && (
            <div className="relative border-b border-[#1E293B] bg-[#0B1120]/40 p-4 sm:p-5">
              {/* 6s skannauskierron etenemispalkki */}
              <div className="absolute inset-x-0 top-0 h-[2px] bg-[#1E293B] overflow-hidden">
                {!isAutoCyclePaused ? (
                  <motion.div
                    key={`${radarMode}-${lockedCompany.id}`}
                    initial={{ width: "0%" }}
                    animate={{ width: "100%" }}
                    transition={{
                      duration: AUTO_CYCLE_MS / 1000,
                      ease: "linear",
                    }}
                    className="h-full bg-[#F59E0B]"
                  />
                ) : (
                  <div className="h-full w-full bg-[#F59E0B]/35" />
                )}
              </div>

              <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-widest mb-2.5">
                <span className="inline-flex items-center gap-1.5 text-[#F59E0B]">
                  <Crosshair className="h-3 w-3" />
                  Lukittu kohde
                </span>
                <span className="inline-flex items-center gap-1 text-[#64748B]">
                  {isAutoCyclePaused ? (
                    <>
                      <Pause className="h-2.5 w-2.5" />
                      Pysäytetty
                    </>
                  ) : (
                    "Auto 6s"
                  )}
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

                    return (
                      <>
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <h3
                              title={lockedCompany.name}
                              className="font-semibold text-lg text-[#F8FAFC] leading-tight truncate"
                            >
                              {lockedCompany.name}
                            </h3>
                            <p className="mt-0.5 text-xs text-[#94A3B8] truncate">
                              {lockedCompany.industry}
                            </p>
                          </div>

                          <div className="flex flex-col items-end shrink-0">
                            <span
                              className={`inline-flex items-center rounded-lg border px-2.5 py-1 font-mono text-xl font-bold tabular-nums leading-none ${style.bgClass} ${style.textClass} ${style.borderClass}`}
                            >
                              {lockedCompany.current_temp}°
                            </span>
                            {lockedCompany.temp_delta_24h !== 0 && (
                              <span className="mt-1 font-mono text-[10px] text-[#94A3B8] tabular-nums">
                                {formatTempChange(lockedCompany.temp_delta_24h)}{" "}
                                24h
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
                            <span className="rounded border border-[#1E293B] bg-[#0B1120] px-2 py-0.5 text-[#94A3B8]">
                              {lockedCompany.latest_source_name}
                            </span>
                          )}
                        </div>

                        {/* 2 rivin AI-tiivistelmä */}
                        <p className="text-xs leading-relaxed text-[#94A3B8] line-clamp-2 min-h-[2.45rem]">
                          {lockedCompany.latest_summary ??
                            "Ei tuoretta uutistiivistelmää. Seuraamme julkisia tiedotteita reaaliajassa."}
                        </p>

                        <button
                          type="button"
                          onClick={() => onSelectCompany(lockedCompany)}
                          className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#F59E0B]/45 bg-[#F59E0B]/12 hover:bg-[#F59E0B]/22 px-3.5 py-2 text-xs font-semibold text-[#F59E0B] transition-colors"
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
            <div className="mb-2 flex items-center justify-between text-[10px] font-mono uppercase tracking-widest text-[#94A3B8]">
              <span>
                {radarMode === "all"
                  ? "Top 5 pikalista"
                  : `${radarMode} · Top ${radarTargets.length}`}
              </span>
              <span>Lämpö</span>
            </div>

            <div className="space-y-1.5 my-auto">
              {radarTargets.map((company, index) => {
                const style = getTempStyle(
                  company.current_temp,
                  company.is_yt_concluded
                );
                const isLocked = lockedCompany?.id === company.id;

                return (
                  <button
                    key={company.id}
                    type="button"
                    onClick={() => {
                      setLockedIndex(index);
                      onSelectCompany(company);
                    }}
                    onMouseEnter={() => setLockedIndex(index)}
                    className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                      isLocked
                        ? "bg-[#1E293B]/85 ring-1 ring-[#F59E0B]/45"
                        : "bg-[#0B1120]/40 hover:bg-[#1E293B]/50"
                    }`}
                  >
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded font-mono text-[11px] font-semibold ${
                        isLocked
                          ? "bg-[#F59E0B]/20 text-[#F59E0B]"
                          : "bg-[#0B1120] text-[#94A3B8]"
                      }`}
                    >
                      {index + 1}
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          title={company.name}
                          className="truncate text-xs sm:text-sm font-medium text-[#F8FAFC]"
                        >
                          {getShortName(company.name)}
                        </span>
                        <span
                          className="shrink-0 font-mono text-xs sm:text-sm font-bold tabular-nums"
                          style={{ color: style.hex }}
                        >
                          {company.current_temp}°
                        </span>
                      </div>
                      <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-[#0B1120]">
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${company.current_temp}%`,
                            backgroundColor: style.hex,
                          }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
