"use client";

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
import type { TemperatureSnapshot } from "@/types/database";
import { formatFinnishDate, formatFinnishMonth, getTempStyle } from "@/lib/temperature";

interface TempHistoryChartProps {
  snapshots: TemperatureSnapshot[];
  currentTemp: number;
}

export function TempHistoryChart({
  snapshots,
  currentTemp,
}: TempHistoryChartProps) {
  const style = getTempStyle(currentTemp);

  const chartData = snapshots.map((point) => ({
    date: point.snapshot_date,
    label: formatFinnishMonth(point.snapshot_date),
    fullDate: formatFinnishDate(point.snapshot_date),
    temperature: point.temp,
  }));

  return (
    <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32] p-6 flex flex-col justify-between shadow-sm dark:shadow-none">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <span className="text-xs font-mono uppercase tracking-wider text-[#475569] dark:text-[#94A3B8]">
            12 kk lämpötilahistoria
          </span>
          <h2 className="text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC] mt-0.5">
            YT-indeksin kehitys (0–100°)
          </h2>
        </div>

        <div className="flex items-center gap-3 font-mono text-[10px] text-[#475569] dark:text-[#94A3B8]">
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-3 bg-[#D97706] dark:bg-[#F59E0B]" /> 40°
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-3 bg-[#EA580C] dark:bg-[#F97316]" /> 60°
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-0.5 w-3 bg-[#BE123C] dark:bg-[#EF4444]" /> 80°
          </span>
        </div>
      </div>

      <div className="h-[240px] w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart
            data={chartData}
            margin={{ top: 10, right: 12, left: -18, bottom: 0 }}
          >
            <defs>
              <linearGradient id="tempAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={style.hex} stopOpacity={0.35} />
                <stop offset="95%" stopColor={style.hex} stopOpacity={0.02} />
              </linearGradient>
            </defs>

            <CartesianGrid
              stroke="var(--border-subtle)"
              strokeDasharray="3 3"
              vertical={false}
            />

            <XAxis
              dataKey="label"
              tick={{ fill: "var(--text-meta)", fontSize: 11 }}
              axisLine={{ stroke: "var(--border-subtle)" }}
              tickLine={false}
              minTickGap={24}
            />

            <YAxis
              domain={[0, 100]}
              ticks={[0, 40, 60, 80, 100]}
              tick={{ fill: "var(--text-meta)", fontSize: 11 }}
              axisLine={false}
              tickLine={false}
              tickFormatter={(v) => `${v}°`}
            />

            <ReferenceLine
              y={40}
              stroke="#D97706"
              strokeOpacity={0.32}
              strokeDasharray="4 4"
            />
            <ReferenceLine
              y={60}
              stroke="#F97316"
              strokeOpacity={0.32}
              strokeDasharray="4 4"
            />
            <ReferenceLine
              y={80}
              stroke="#EF4444"
              strokeOpacity={0.35}
              strokeDasharray="4 4"
            />

            <Tooltip
              content={({ active, payload }) => {
                if (!active || !payload || payload.length === 0) return null;
                const item = payload[0].payload as {
                  fullDate: string;
                  temperature: number;
                };
                const tStyle = getTempStyle(item.temperature);
                return (
                  <div className="rounded-lg border border-[#CBD5E1] bg-[#FFFFFF]/95 dark:border-[#334155] dark:bg-[#0B1120]/95 px-3 py-2 shadow-xl">
                    <p className="font-mono text-[11px] text-[#475569] dark:text-[#94A3B8]">
                      {item.fullDate}
                    </p>
                    <p
                      className="mt-0.5 font-mono text-sm font-bold tabular-nums"
                      style={{ color: tStyle.hex }}
                    >
                      {item.temperature}° · {tStyle.shortLabel}
                    </p>
                  </div>
                );
              }}
            />

            <Area
              type="monotone"
              dataKey="temperature"
              stroke={style.hex}
              strokeWidth={2.25}
              fill="url(#tempAreaGrad)"
              activeDot={{
                r: 5,
                fill: style.hex,
                stroke: "#0B1120",
                strokeWidth: 2,
              }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
