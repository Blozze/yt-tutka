"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  Calendar,
  ExternalLink,
  History,
  Repeat,
  ShieldCheck,
} from "lucide-react";
import type {
  CompanyHistoryResponse,
  CompanyWithMetrics,
  Signal,
  SignalEventType,
} from "@/types/database";
import { classifySignalStage, getSignalSpecificLabel } from "@/lib/scoring";
import { resolveNewsSourceLabel, trackEvent } from "@/lib/analytics";
import { formatRelativeDaysAgoFi } from "@/lib/history";
import { formatFinnishDate, getTempStyle } from "@/lib/temperature";

interface CompanyHistorySectionProps {
  company: CompanyWithMetrics;
}

interface TimelineChartPoint {
  date: string;
  shortLabel: string;
  fullDate: string;
  temp: number;
  signals: Signal[];
  primarySignalColor: string | null;
}

const EVENT_TYPE_BADGES: Record<
  SignalEventType,
  { label: string; dotColor: string; badgeClass: string }
> = {
  layoff_start: {
    label: "Muutosneuvottelut",
    dotColor: "#B91C1C",
    badgeClass:
      "border-rose-200 bg-rose-50 text-rose-800 dark:border-[#EF4444]/45 dark:bg-[#EF4444]/15 dark:text-[#FCA5A5]",
  },
  layoff_end: {
    label: "YT päättyneet",
    dotColor: "#64748B",
    badgeClass:
      "border-slate-300 bg-slate-100 text-slate-700 dark:border-slate-400/45 dark:bg-slate-500/20 dark:text-slate-200",
  },
  furlough: {
    label: "Lomautus",
    dotColor: "#D97706",
    badgeClass:
      "border-orange-200 bg-orange-50 text-orange-800 dark:border-[#F97316]/45 dark:bg-[#F97316]/15 dark:text-[#FDBA74]",
  },
  profit_warning: {
    label: "Tulosvaroitus",
    dotColor: "#EA580C",
    badgeClass:
      "border-orange-200 bg-orange-50 text-orange-800 dark:border-[#F97316]/45 dark:bg-[#F97316]/15 dark:text-[#FDBA74]",
  },
  rumor: {
    label: "Keskusteluhuhu",
    dotColor: "#CA8A04",
    badgeClass:
      "border-amber-200 bg-amber-50 text-amber-800 dark:border-[#F59E0B]/45 dark:bg-[#F59E0B]/15 dark:text-[#FCD34D]",
  },
  hiring: {
    label: "Rekrytointi",
    dotColor: "#0F766E",
    badgeClass:
      "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-[#10B981]/45 dark:bg-[#10B981]/15 dark:text-[#6EE7B7]",
  },
};

// Kevyt istuntokohtainen välimuisti saman yrityskortin nopeaan uudelleenavaukseen
const historyCache = new Map<string, CompanyHistoryResponse>();

function formatShortDay(isoDate: string): string {
  const parts = isoDate.slice(0, 10).split("-");
  if (parts.length !== 3) return isoDate;
  const day = Number.parseInt(parts[2], 10);
  const month = Number.parseInt(parts[1], 10);
  if (Number.isNaN(day) || Number.isNaN(month)) return isoDate;
  return `${day}.${month}.`;
}

function getSignalDotColor(signal: Signal): string {
  const stage = classifySignalStage(signal);
  if (stage === "active_yt") return "#DC2626";
  if (stage === "early_warning") return "#EA580C";
  if (stage === "finished_yt") return "#64748B";
  return EVENT_TYPE_BADGES[signal.event_type]?.dotColor ?? "#D97706";
}

function estimateTempFromSignal(signal: Signal): number {
  const stage = classifySignalStage(signal);
  if (stage === "active_yt") return Math.max(85, Math.min(98, signal.severity || 88));
  if (stage === "early_warning") return Math.max(60, Math.min(82, signal.severity || 68));
  if (stage === "finished_yt") return 35;
  if (signal.event_type === "hiring") return 10;
  return Math.max(15, Math.min(50, signal.severity || 25));
}

function buildTimelinePoints(
  data: CompanyHistoryResponse,
  currentTemp: number
): TimelineChartPoint[] {
  const snapshotByDate = new Map<string, number>();
  for (const snap of data.snapshots) {
    const key = String(snap.snapshot_date).slice(0, 10);
    if (key) snapshotByDate.set(key, Number(snap.temp));
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  snapshotByDate.set(todayIso, currentTemp);

  const signalsByDate = new Map<string, Signal[]>();
  for (const sig of data.signals) {
    const key = String(sig.published_at).slice(0, 10);
    if (!key) continue;
    const list = signalsByDate.get(key) ?? [];
    list.push(sig);
    signalsByDate.set(key, list);
  }

  const allDates = Array.from(
    new Set([...snapshotByDate.keys(), ...signalsByDate.keys()])
  ).sort();

  // Jos aikajanalla on vain 1 piste (esim. vakaa perustason yritys), lisää 30 pv takainen vertailupiste
  if (allDates.length === 1) {
    const d = new Date(Date.parse(allDates[0]) - 30 * 24 * 60 * 60 * 1000);
    const prevIso = d.toISOString().slice(0, 10);
    snapshotByDate.set(prevIso, Math.min(currentTemp, 10));
    allDates.unshift(prevIso);
  }

  const knownSnapDates = Array.from(snapshotByDate.entries()).sort((a, b) =>
    a[0].localeCompare(b[0])
  );

  return allDates.map((date) => {
    const daySignals = signalsByDate.get(date) ?? [];
    let temp = snapshotByDate.get(date);

    if (temp === undefined) {
      // Etsi edeltävä tai lähin snapshot; jos signaali edeltää kaikkia snapshoteja, arvioi signaalista
      const prevSnap = [...knownSnapDates]
        .reverse()
        .find(([snapDate]) => snapDate <= date);
      if (prevSnap) {
        temp = prevSnap[1];
      } else if (daySignals.length > 0) {
        temp = Math.max(...daySignals.map(estimateTempFromSignal));
      } else {
        temp = knownSnapDates[0]?.[1] ?? currentTemp;
      }
    }

    const primarySignalColor =
      daySignals.length > 0 ? getSignalDotColor(daySignals[0]) : null;

    return {
      date,
      shortLabel: formatShortDay(date),
      fullDate: formatFinnishDate(date),
      temp: Math.max(0, Math.min(100, Math.round(temp))),
      signals: daySignals,
      primarySignalColor,
    };
  });
}

export function CompanyHistorySection({
  company,
}: CompanyHistorySectionProps) {
  const cached = historyCache.get(company.slug) ?? null;
  const [history, setHistory] = useState<CompanyHistoryResponse | null>(cached);
  const [isLoading, setIsLoading] = useState<boolean>(!cached);
  const [hasError, setHasError] = useState<boolean>(false);

  useEffect(() => {
    const hit = historyCache.get(company.slug);
    if (hit) {
      setHistory(hit);
      setIsLoading(false);
      setHasError(false);
      return;
    }

    const controller = new AbortController();
    setHistory(null);
    setIsLoading(true);
    setHasError(false);

    fetch(`/api/companies/${encodeURIComponent(company.slug)}/history`, {
      signal: controller.signal,
    })
      .then((res) => {
        if (!res.ok) throw new Error("Historiahaku epäonnistui");
        return res.json() as Promise<CompanyHistoryResponse>;
      })
      .then((payload) => {
        historyCache.set(company.slug, payload);
        setHistory(payload);
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if ((err as { name?: string })?.name === "AbortError") return;
        setHasError(true);
        setIsLoading(false);
      });

    return () => controller.abort();
  }, [company.slug]);

  const timelineData = useMemo(() => {
    if (!history) return [];
    return buildTimelinePoints(history, company.current_temp);
  }, [history, company.current_temp]);

  const sortedEvents = useMemo(() => {
    if (!history) return [];
    return [...history.signals].sort(
      (a, b) => Date.parse(b.published_at) - Date.parse(a.published_at)
    );
  }, [history]);

  const lineStyle = getTempStyle(company.current_temp, company.is_yt_concluded);
  const gradId = `quickHistGrad-${company.slug.replace(/[^a-z0-9]/gi, "")}`;

  return (
    <div className="border-t border-[#E2E8F0] dark:border-[#1E293B] pt-4 space-y-3.5">
      {/* Osion otsikko */}
      <div className="flex items-center justify-between gap-2">
        <div className="inline-flex items-center gap-1.5">
          <History className="h-3.5 w-3.5 text-[#1E3A8A] dark:text-[#38BDF8]" />
          <h4 className="text-xs font-semibold uppercase tracking-wider text-[#0F172A] dark:text-[#F8FAFC]">
            YT-historia ja syklisyys
          </h4>
        </div>
        {history && (
          <span className="font-mono text-[10px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
            {history.snapshots.length} päivämittausta
          </span>
        )}
      </div>

      {/* Lataustila */}
      {isLoading && (
        <div className="space-y-2.5 animate-pulse">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div className="h-14 rounded-xl bg-[#F1F5F9] dark:bg-[#0B1120]/70" />
            <div className="h-14 rounded-xl bg-[#F1F5F9] dark:bg-[#0B1120]/70" />
            <div className="h-14 rounded-xl bg-[#F1F5F9] dark:bg-[#0B1120]/70" />
          </div>
          <div className="h-[155px] rounded-xl bg-[#F1F5F9] dark:bg-[#0B1120]/70" />
        </div>
      )}

      {/* Virhetila */}
      {!isLoading && hasError && (
        <p className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#1E293B] dark:bg-[#0B1120]/60 px-3.5 py-3 text-xs text-[#475569] dark:text-[#94A3B8]">
          Historiatietojen lataus ei onnistunut juuri nyt. Avaa koko yrityssivu
          alta tarkastellaksesi täyttä aikajanaa.
        </p>
      )}

      {/* Ladattu sisältö */}
      {!isLoading && !hasError && history && (
        <>
          {/* 1. Kolme tiivistä avainlukua */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {/* Avainluku 1: Viimeisin signaali / YT */}
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#1E293B] dark:bg-[#0B1120]/70 px-3 py-2.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
                Viimeisin signaali / YT
              </div>
              <div className="mt-1 text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
                {history.summary.latest_signal_at ? (
                  <>
                    <span>
                      {formatFinnishDate(history.summary.latest_signal_at)}
                    </span>{" "}
                    <span className="font-normal text-[#475569] dark:text-[#94A3B8]">
                      ({formatRelativeDaysAgoFi(history.summary.latest_signal_at)})
                    </span>
                  </>
                ) : (
                  <span className="text-[#475569] dark:text-[#94A3B8]">
                    Ei merkintöjä
                  </span>
                )}
              </div>
            </div>

            {/* Avainluku 2: Havainnot seuranta-aikana */}
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#1E293B] dark:bg-[#0B1120]/70 px-3 py-2.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
                Havainnot seuranta-aikana
              </div>
              <div className="mt-1 text-xs font-semibold text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
                {history.summary.signal_count}{" "}
                {history.summary.signal_count === 1 ? "signaali" : "signaalia"}{" "}
                <span className="text-[#94A3B8]">·</span> huippu{" "}
                <span className="font-mono font-bold">
                  {history.summary.peak_temp}°
                </span>
              </div>
            </div>

            {/* Avainluku 3: Syklisyysarvio */}
            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#1E293B] dark:bg-[#0B1120]/70 px-3 py-2.5">
              <div className="text-[10px] font-mono uppercase tracking-wider text-[#64748B] dark:text-[#94A3B8]">
                Syklisyysarvio
              </div>
              <div className="mt-1 flex items-center gap-1.5">
                {history.summary.cyclicity_status === "recurring" ? (
                  <span className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-800 dark:border-[#EF4444]/45 dark:bg-[#EF4444]/15 dark:text-[#FCA5A5]">
                    <Repeat className="h-3 w-3 shrink-0" />
                    Toistuva riskisykli
                  </span>
                ) : history.summary.cyclicity_status === "single_spike" ? (
                  <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-800 dark:border-[#F59E0B]/45 dark:bg-[#F59E0B]/15 dark:text-[#FCD34D]">
                    <Activity className="h-3 w-3 shrink-0" />
                    Yksittäinen piikki
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-800 dark:border-[#10B981]/45 dark:bg-[#10B981]/15 dark:text-[#6EE7B7]">
                    <ShieldCheck className="h-3 w-3 shrink-0" />
                    Vakaa historia
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* 2. Kompakti aikajanagraafi (lämpötilakehitys + signaalipisteet) */}
          <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#1E293B] dark:bg-[#0B1120]/75 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono text-[#64748B] dark:text-[#94A3B8]">
              <span>Lämpötilakehitys &amp; signaalipisteet</span>
              <div className="flex items-center gap-2.5">
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[#DC2626]" />
                  YT
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[#EA580C]" />
                  Ennakko
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="h-2 w-2 rounded-full bg-[#64748B]" />
                  Päättynyt
                </span>
              </div>
            </div>

            <div className="h-[155px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={timelineData}
                  margin={{ top: 8, right: 8, left: -24, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="5%"
                        stopColor={lineStyle.cssColor}
                        stopOpacity={0.22}
                      />
                      <stop
                        offset="95%"
                        stopColor={lineStyle.cssColor}
                        stopOpacity={0.01}
                      />
                    </linearGradient>
                  </defs>

                  <CartesianGrid
                    stroke="var(--border-subtle)"
                    strokeDasharray="3 3"
                    vertical={false}
                  />

                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fill: "var(--text-meta)", fontSize: 10 }}
                    axisLine={{ stroke: "var(--border-subtle)" }}
                    tickLine={false}
                    minTickGap={22}
                  />

                  <YAxis
                    domain={[0, 100]}
                    ticks={[0, 40, 60, 80, 100]}
                    tick={{ fill: "var(--text-meta)", fontSize: 10 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) => `${v}°`}
                  />

                  <ReferenceLine
                    y={60}
                    stroke="#EA580C"
                    strokeOpacity={0.28}
                    strokeDasharray="3 3"
                  />
                  <ReferenceLine
                    y={80}
                    stroke="#DC2626"
                    strokeOpacity={0.32}
                    strokeDasharray="3 3"
                  />

                  <Tooltip
                    content={({ active, payload }) => {
                      if (!active || !payload || payload.length === 0) {
                        return null;
                      }
                      const pt = payload[0].payload as TimelineChartPoint;
                      const ptStyle = getTempStyle(pt.temp);
                      return (
                        <div className="max-w-[250px] rounded-lg border border-[#CBD5E1] bg-[#FFFFFF]/95 dark:border-[#334155] dark:bg-[#0B1120]/95 px-3 py-2 shadow-lg">
                          <div className="flex items-center justify-between gap-3">
                            <span className="font-mono text-[10px] text-[#475569] dark:text-[#94A3B8]">
                              {pt.fullDate}
                            </span>
                            <span
                              className="font-mono text-xs font-bold tabular-nums"
                              style={{ color: ptStyle.cssColor }}
                            >
                              {pt.temp}°
                            </span>
                          </div>

                          {pt.signals.length > 0 && (
                            <div className="mt-1.5 space-y-1 border-t border-[#E2E8F0] dark:border-[#1E293B] pt-1.5">
                              {pt.signals.slice(0, 2).map((sig) => (
                                <div key={sig.id} className="space-y-0.5">
                                  <div className="text-[10px] font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                                    {getSignalSpecificLabel(sig)} ·{" "}
                                    <span className="font-normal text-[#475569] dark:text-[#94A3B8]">
                                      {sig.source_name}
                                    </span>
                                  </div>
                                  <p className="text-[10px] leading-snug text-[#475569] dark:text-[#94A3B8] line-clamp-2">
                                    {sig.title}
                                  </p>
                                </div>
                              ))}
                              {pt.signals.length > 2 && (
                                <p className="text-[10px] font-mono text-[#64748B]">
                                  +{pt.signals.length - 2} muuta signaalia
                                </p>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    }}
                  />

                  <Area
                    type="monotone"
                    dataKey="temp"
                    stroke={lineStyle.cssColor}
                    strokeWidth={2}
                    fill={`url(#${gradId})`}
                    isAnimationActive={false}
                    dot={(dotProps) => {
                      const { cx, cy, payload } = dotProps as {
                        cx?: number;
                        cy?: number;
                        payload?: TimelineChartPoint;
                      };
                      if (
                        typeof cx !== "number" ||
                        typeof cy !== "number" ||
                        !payload
                      ) {
                        return <g key={`empty-${cx ?? 0}-${cy ?? 0}`} />;
                      }

                      if (payload.primarySignalColor) {
                        return (
                          <circle
                            key={`sig-${payload.date}`}
                            cx={cx}
                            cy={cy}
                            r={4.5}
                            fill={payload.primarySignalColor}
                            stroke="var(--chart-dot-stroke)"
                            strokeWidth={1.75}
                          />
                        );
                      }

                      if (timelineData.length <= 8) {
                        return (
                          <circle
                            key={`pt-${payload.date}`}
                            cx={cx}
                            cy={cy}
                            r={2.5}
                            fill={lineStyle.cssColor}
                            stroke="var(--chart-dot-stroke)"
                            strokeWidth={1}
                          />
                        );
                      }

                      return <g key={`none-${payload.date}`} />;
                    }}
                    activeDot={{
                      r: 5,
                      fill: lineStyle.cssColor,
                      stroke: "var(--chart-dot-stroke)",
                      strokeWidth: 2,
                    }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* 3. Aikajärjestyksessä oleva tapahtumaloki */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-mono text-[#64748B] dark:text-[#94A3B8]">
              <span className="uppercase tracking-wider">Tapahtumaloki</span>
              <span className="tabular-nums">
                {sortedEvents.length}{" "}
                {sortedEvents.length === 1 ? "tapahtuma" : "tapahtumaa"}
              </span>
            </div>

            {sortedEvents.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] dark:border-[#1E293B] dark:bg-[#0B1120]/40 px-3.5 py-4 text-center text-xs text-[#475569] dark:text-[#94A3B8]">
                Ei kirjattuja YT- tai ennakkosignaaleja seuranta-aikana.
              </div>
            ) : (
              <div className="max-h-52 overflow-y-auto divide-y divide-[#E2E8F0] dark:divide-[#1E293B] rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#0B1120]/50">
                {sortedEvents.map((sig) => {
                  const eventMeta =
                    EVENT_TYPE_BADGES[sig.event_type] ?? EVENT_TYPE_BADGES.rumor;
                  const specificLabel = getSignalSpecificLabel(sig);

                  return (
                    <div
                      key={sig.id}
                      className="px-3 py-2.5 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/35 transition-colors space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 font-mono text-[10px] text-[#475569] dark:text-[#94A3B8] tabular-nums">
                            <Calendar className="h-3 w-3 text-[#64748B]" />
                            {formatFinnishDate(sig.published_at)}
                          </span>
                          <span
                            className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none ${eventMeta.badgeClass}`}
                          >
                            {specificLabel || eventMeta.label}
                          </span>
                        </div>

                        {sig.source_url ? (
                          <a
                            href={sig.source_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() =>
                              trackEvent("news_source_click", {
                                company: company.slug,
                                source: resolveNewsSourceLabel(
                                  sig.source_name,
                                  sig.source_url
                                ),
                              })
                            }
                            className="inline-flex items-center gap-1 text-[10px] font-medium text-[#0284C7] hover:text-[#0369A1] dark:text-[#38BDF8] dark:hover:text-[#7DD3FC] transition-colors"
                          >
                            {sig.source_name}
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        ) : (
                          <span className="text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                            {sig.source_name}
                          </span>
                        )}
                      </div>

                      <p className="text-xs font-medium leading-snug text-[#0F172A] dark:text-[#F8FAFC]">
                        {sig.title}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
