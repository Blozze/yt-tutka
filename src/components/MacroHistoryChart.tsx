"use client";

import { useMemo, useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Activity, Calendar, Flame, TrendingDown, TrendingUp } from "lucide-react";
import type { MacroHistoryPoint } from "@/types/database";
import { formatFinnishDate } from "@/lib/temperature";

interface MacroHistoryChartProps {
  points: MacroHistoryPoint[];
  totalCompanies: number;
}

type RangeKey = "7d" | "30d" | "all";

const RANGE_OPTIONS: Array<{ key: RangeKey; label: string }> = [
  { key: "7d", label: "7 pv" },
  { key: "30d", label: "30 pv" },
  { key: "all", label: "Kaikki" },
];

function formatShortFinnishDay(isoDate: string): string {
  const parts = isoDate.slice(0, 10).split("-");
  if (parts.length !== 3) return isoDate;
  const day = Number.parseInt(parts[2], 10);
  const month = Number.parseInt(parts[1], 10);
  if (Number.isNaN(day) || Number.isNaN(month)) return isoDate;
  return `${day}.${month}.`;
}

function formatTempFi(value: number): string {
  return value.toFixed(1).replace(".", ",");
}

function formatDeltaFi(delta: number, suffix: string, decimals = 1): string {
  const rounded =
    decimals === 0
      ? Math.round(delta)
      : Math.round(delta * 10) / 10;
  const absFormatted =
    decimals === 0
      ? String(Math.abs(rounded))
      : Math.abs(rounded).toFixed(1).replace(".", ",");
  if (rounded > 0) return `+${absFormatted}${suffix}`;
  if (rounded < 0) return `-${absFormatted}${suffix}`;
  return `0${suffix}`;
}

export function MacroHistoryChart({
  points,
  totalCompanies,
}: MacroHistoryChartProps) {
  // Valitse oletusaikajänne saatavilla olevan datan pituuden mukaan (30 pv jos dataa > 30 pv, muuten Kaikki)
  const initialRange = useMemo<RangeKey>(() => {
    if (points.length < 2) return "all";
    const firstTs = Date.parse(points[0].date);
    const lastTs = Date.parse(points[points.length - 1].date);
    if (Number.isNaN(firstTs) || Number.isNaN(lastTs)) return "all";
    const spanDays = (lastTs - firstTs) / (24 * 60 * 60 * 1000);
    return spanDays > 35 ? "30d" : "all";
  }, [points]);

  const [range, setRange] = useState<RangeKey>(initialRange);
  const [showAvgLine, setShowAvgLine] = useState(true);
  const [showElevatedLine, setShowElevatedLine] = useState(true);

  const filteredPoints = useMemo(() => {
    if (points.length === 0) return [];
    if (range === "all") return points;

    const latestTs = Date.parse(points[points.length - 1].date);
    if (Number.isNaN(latestTs)) return points;

    const days = range === "7d" ? 7 : 30;
    const cutoff = latestTs - (days - 1) * 24 * 60 * 60 * 1000;
    const inRange = points.filter((p) => {
      const ts = Date.parse(p.date);
      return !Number.isNaN(ts) && ts >= cutoff;
    });

    // Varmista vähintään 2 pistettä viivagraafille, jos historiassa on useampi päivä
    if (inRange.length < 2 && points.length >= 2) {
      return points.slice(-Math.min(points.length, days));
    }
    return inRange;
  }, [points, range]);

  const chartData = useMemo(
    () =>
      filteredPoints.map((p) => ({
        ...p,
        shortLabel: formatShortFinnishDay(p.date),
        fullDate: formatFinnishDate(p.date),
      })),
    [filteredPoints]
  );

  const { tempDomain, countDomain, latestPoint, firstPoint } = useMemo(() => {
    if (filteredPoints.length === 0) {
      return {
        tempDomain: [0, 30] as [number, number],
        countDomain: [0, 10] as [number, number],
        latestPoint: null as MacroHistoryPoint | null,
        firstPoint: null as MacroHistoryPoint | null,
      };
    }

    const temps = filteredPoints.map((p) => p.avg_temp);
    const counts = filteredPoints.map((p) => p.elevated_count);
    const minT = Math.min(...temps);
    const maxT = Math.max(...temps);
    const maxC = Math.max(...counts);

    const tFloor = Math.max(0, Math.floor(minT - 2));
    const tCeil = Math.min(100, Math.ceil(Math.max(maxT + 2, tFloor + 6)));
    const cCeil = Math.max(5, Math.ceil(maxC * 1.18 + 1));

    return {
      tempDomain: [tFloor, tCeil] as [number, number],
      countDomain: [0, cCeil] as [number, number],
      latestPoint: filteredPoints[filteredPoints.length - 1] ?? null,
      firstPoint: filteredPoints[0] ?? null,
    };
  }, [filteredPoints]);

  if (points.length === 0 || !latestPoint) {
    return null;
  }

  const avgDelta =
    firstPoint && filteredPoints.length > 1
      ? latestPoint.avg_temp - firstPoint.avg_temp
      : 0;
  const elevatedDelta =
    firstPoint && filteredPoints.length > 1
      ? latestPoint.elevated_count - firstPoint.elevated_count
      : 0;

  const showStaticDots = chartData.length <= 16;

  function toggleSeries(series: "avg" | "elevated") {
    if (series === "avg") {
      // Älä anna molempien sarjojen sammua yhtä aikaa
      if (showAvgLine && !showElevatedLine) return;
      setShowAvgLine((v) => !v);
    } else {
      if (showElevatedLine && !showAvgLine) return;
      setShowElevatedLine((v) => !v);
    }
  }

  return (
    <section id="yt-kehitys" className="scroll-mt-20">
      {/* Osion otsikkorivi + aikajännevalitsin */}
      <div className="mb-3.5 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-widest text-[#1E3A8A] dark:text-[#38BDF8]">
            <Activity className="h-3.5 w-3.5" />
            <span>Makroindeksi · Aikasarja</span>
          </div>
          <h2 className="mt-0.5 text-xl sm:text-2xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
            Suomen YT-tilanne ja kehitys
          </h2>
          <p className="mt-0.5 text-xs sm:text-sm text-[#475569] dark:text-[#94A3B8]">
            Koko seurantajoukon ({totalCompanies} työnantajaa) keskilämpö sekä
            koholla olevien (≥60°) työnantajien lukumäärä.
          </p>
        </div>

        {/* Aikajännevalitsin: 7 pv · 30 pv · Kaikki */}
        <div
          role="group"
          aria-label="Makrograafin aikajänne"
          className="inline-flex items-center gap-1 self-start sm:self-end rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32] p-1 shadow-sm dark:shadow-none shrink-0"
        >
          <Calendar className="ml-2 mr-1 h-3.5 w-3.5 text-[#64748B] dark:text-[#94A3B8]" />
          {RANGE_OPTIONS.map((opt) => {
            const active = range === opt.key;
            return (
              <button
                key={opt.key}
                type="button"
                aria-pressed={active}
                onClick={() => setRange(opt.key)}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? "bg-[#EFF6FF] text-[#1E3A8A] ring-1 ring-[#BFDBFE] dark:bg-[#1E293B] dark:text-[#F8FAFC] dark:ring-0"
                    : "text-[#475569] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC]"
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Pääkortti */}
      <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32] overflow-hidden shadow-sm dark:shadow-none">
        {/* Yläpalkki: keskeiset luvut + klikattavat sarjaselitteet */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#1E293B] dark:bg-[#0B1120]/60 px-4 sm:px-5 py-3">
          <div className="flex flex-wrap items-center gap-2 sm:gap-3">
            {/* Sarja 1: Koko seurantajoukon keskilämpö */}
            <button
              type="button"
              onClick={() => toggleSeries("avg")}
              aria-pressed={showAvgLine}
              className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
                showAvgLine
                  ? "border-[#CBD5E1] bg-[#FFFFFF] text-[#0F172A] dark:border-[#334155] dark:bg-[#151E32] dark:text-[#F8FAFC]"
                  : "border-transparent bg-transparent text-[#64748B] opacity-60 hover:opacity-90 dark:text-[#94A3B8]"
              }`}
            >
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: "var(--chart-macro-avg)" }}
              />
              <span className="font-medium">Keskilämpö</span>
              <strong className="font-mono font-bold tabular-nums">
                {formatTempFi(latestPoint.avg_temp)}°
              </strong>
              {filteredPoints.length > 1 && avgDelta !== 0 && (
                <span
                  className={`inline-flex items-center gap-0.5 font-mono text-[10px] tabular-nums ${
                    avgDelta > 0
                      ? "text-[#B91C1C] dark:text-[#EF4444]"
                      : "text-[#0F766E] dark:text-[#10B981]"
                  }`}
                >
                  {avgDelta > 0 ? (
                    <TrendingUp className="h-3 w-3" />
                  ) : (
                    <TrendingDown className="h-3 w-3" />
                  )}
                  {formatDeltaFi(avgDelta, "°")}
                </span>
              )}
            </button>

            {/* Sarja 2: Koholla >= 60° yhtiöt */}
            <button
              type="button"
              onClick={() => toggleSeries("elevated")}
              aria-pressed={showElevatedLine}
              className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
                showElevatedLine
                  ? "border-[#CBD5E1] bg-[#FFFFFF] text-[#0F172A] dark:border-[#334155] dark:bg-[#151E32] dark:text-[#F8FAFC]"
                  : "border-transparent bg-transparent text-[#64748B] opacity-60 hover:opacity-90 dark:text-[#94A3B8]"
              }`}
            >
              <span
                className="h-2.5 w-2.5 rounded-full shrink-0"
                style={{ backgroundColor: "var(--chart-macro-elevated)" }}
              />
              <span className="font-medium">Koholla ≥60°</span>
              <strong className="font-mono font-bold tabular-nums">
                {latestPoint.elevated_count}
              </strong>
              {filteredPoints.length > 1 && elevatedDelta !== 0 && (
                <span
                  className={`inline-flex items-center gap-0.5 font-mono text-[10px] tabular-nums ${
                    elevatedDelta > 0
                      ? "text-[#B91C1C] dark:text-[#EF4444]"
                      : "text-[#0F766E] dark:text-[#10B981]"
                  }`}
                >
                  {formatDeltaFi(elevatedDelta, "", 0)}
                </span>
              )}
            </button>

            {/* Viitetieto: Kriittiset >= 80° */}
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#FFFFFF]/70 dark:border-[#1E293B] dark:bg-[#0B1120]/70 px-2.5 py-1.5 text-xs text-[#475569] dark:text-[#94A3B8]">
              <Flame className="h-3.5 w-3.5 text-[#B91C1C] dark:text-[#EF4444]" />
              <span>Kriittiset ≥80°</span>
              <strong className="font-mono font-semibold text-[#B91C1C] dark:text-[#EF4444] tabular-nums">
                {latestPoint.critical_count}
              </strong>
            </div>
          </div>

          <span className="font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8] tabular-nums">
            {filteredPoints.length}{" "}
            {filteredPoints.length === 1 ? "mittauspäivä" : "mittauspäivää"}
          </span>
        </div>

        {/* Viivagraafi (kaksois-Y-akseli, ilman neonhehkua) */}
        <div className="p-4 sm:p-5">
          <div className="h-[250px] sm:h-[270px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={chartData}
                margin={{ top: 10, right: 8, left: -12, bottom: 2 }}
              >
                <CartesianGrid
                  stroke="var(--border-subtle)"
                  strokeDasharray="3 3"
                  vertical={false}
                />

                <XAxis
                  dataKey="shortLabel"
                  tick={{ fill: "var(--text-meta)", fontSize: 11 }}
                  axisLine={{ stroke: "var(--border-subtle)" }}
                  tickLine={false}
                  minTickGap={28}
                />

                {showAvgLine && (
                  <YAxis
                    yAxisId="temp"
                    orientation="left"
                    domain={tempDomain}
                    tick={{ fill: "var(--chart-macro-avg)", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) => `${v}°`}
                    width={42}
                  />
                )}

                {showElevatedLine && (
                  <YAxis
                    yAxisId="count"
                    orientation="right"
                    domain={countDomain}
                    allowDecimals={false}
                    tick={{ fill: "var(--chart-macro-elevated)", fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                    tickFormatter={(v: number) => `${v}`}
                    width={36}
                  />
                )}

                <Tooltip
                  cursor={{
                    stroke: "var(--text-meta)",
                    strokeWidth: 1,
                    strokeDasharray: "3 3",
                  }}
                  content={({ active, payload }) => {
                    if (!active || !payload || payload.length === 0) {
                      return null;
                    }
                    const item = payload[0].payload as MacroHistoryPoint & {
                      fullDate: string;
                    };

                    return (
                      <div className="min-w-[205px] rounded-xl border border-[#CBD5E1] bg-[#FFFFFF]/95 dark:border-[#334155] dark:bg-[#0B1120]/95 px-3.5 py-2.5 shadow-lg shadow-slate-900/10 dark:shadow-black/60 backdrop-blur-sm">
                        <p className="font-mono text-[11px] font-medium text-[#475569] dark:text-[#94A3B8] border-b border-[#E2E8F0] dark:border-[#1E293B] pb-1.5 mb-2">
                          {item.fullDate}
                        </p>

                        <div className="space-y-1.5 text-xs">
                          <div className="flex items-center justify-between gap-4">
                            <span className="inline-flex items-center gap-1.5 text-[#334155] dark:text-[#CBD5E1]">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{
                                  backgroundColor: "var(--chart-macro-avg)",
                                }}
                              />
                              Keskilämpö
                            </span>
                            <span
                              className="font-mono font-bold tabular-nums"
                              style={{ color: "var(--chart-macro-avg)" }}
                            >
                              {formatTempFi(item.avg_temp)}°
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-4">
                            <span className="inline-flex items-center gap-1.5 text-[#334155] dark:text-[#CBD5E1]">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{
                                  backgroundColor:
                                    "var(--chart-macro-elevated)",
                                }}
                              />
                              Koholla (≥60°)
                            </span>
                            <span
                              className="font-mono font-bold tabular-nums"
                              style={{ color: "var(--chart-macro-elevated)" }}
                            >
                              {item.elevated_count} yhtiötä
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-4">
                            <span className="inline-flex items-center gap-1.5 text-[#334155] dark:text-[#CBD5E1]">
                              <span
                                className="h-2 w-2 rounded-full"
                                style={{
                                  backgroundColor:
                                    "var(--chart-macro-critical)",
                                }}
                              />
                              Kriittiset (≥80°)
                            </span>
                            <span
                              className="font-mono font-bold tabular-nums"
                              style={{ color: "var(--chart-macro-critical)" }}
                            >
                              {item.critical_count} yhtiötä
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  }}
                />

                {showAvgLine && (
                  <Line
                    yAxisId="temp"
                    type="monotone"
                    dataKey="avg_temp"
                    name="Keskilämpö (°)"
                    stroke="var(--chart-macro-avg)"
                    strokeWidth={2.25}
                    dot={
                      showStaticDots
                        ? {
                            r: 3.5,
                            fill: "var(--chart-macro-avg)",
                            stroke: "var(--chart-dot-stroke)",
                            strokeWidth: 1.5,
                          }
                        : false
                    }
                    activeDot={{
                      r: 5,
                      fill: "var(--chart-macro-avg)",
                      stroke: "var(--chart-dot-stroke)",
                      strokeWidth: 2,
                    }}
                    isAnimationActive={false}
                  />
                )}

                {showElevatedLine && (
                  <Line
                    yAxisId="count"
                    type="monotone"
                    dataKey="elevated_count"
                    name="Koholla ≥60° (kpl)"
                    stroke="var(--chart-macro-elevated)"
                    strokeWidth={2}
                    strokeDasharray="5 3"
                    dot={
                      showStaticDots
                        ? {
                            r: 3.5,
                            fill: "var(--chart-macro-elevated)",
                            stroke: "var(--chart-dot-stroke)",
                            strokeWidth: 1.5,
                          }
                        : false
                    }
                    activeDot={{
                      r: 5,
                      fill: "var(--chart-macro-elevated)",
                      stroke: "var(--chart-dot-stroke)",
                      strokeWidth: 2,
                    }}
                    isAnimationActive={false}
                  />
                )}
              </LineChart>
            </ResponsiveContainer>
          </div>

          {/* Alaviite: akselien selite ja laskentaperiaate */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[#E2E8F0] dark:border-[#1E293B]/80 pt-2.5 text-[11px] text-[#64748B] dark:text-[#94A3B8]">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block h-[2px] w-4"
                  style={{ backgroundColor: "var(--chart-macro-avg)" }}
                />
                Vasen akseli: koko Suomen keskilämpö (°)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="inline-block h-[2px] w-4 border-t-2 border-dashed"
                  style={{ borderColor: "var(--chart-macro-elevated)" }}
                />
                Oikea akseli: koholla ≥60° työnantajat (kpl)
              </span>
            </div>
            <span className="font-mono text-[10px]">
              Perustaso 10° · {totalCompanies} yhtiötä
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
