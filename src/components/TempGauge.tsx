"use client";

import { motion } from "framer-motion";
import { TrendingUp, TrendingDown, Minus } from "lucide-react";
import { formatTempChange, getTempStyle } from "@/lib/temperature";

interface TempGaugeProps {
  temperature: number;
  tempChange24h: number;
  statusLabel: string;
  isConcluded?: boolean;
}

export function TempGauge({
  temperature,
  tempChange24h,
  statusLabel,
  isConcluded = false,
}: TempGaugeProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(temperature)));
  const style = getTempStyle(clamped, isConcluded);

  // Puoliympyrämittarin geometria (180 astetta)
  const radius = 84;
  const circumference = Math.PI * radius;
  const strokeDashoffset = circumference * (1 - clamped / 100);

  return (
    <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32] p-6 flex flex-col justify-between gap-4 shadow-sm dark:shadow-none">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-mono uppercase tracking-wider text-[#475569] dark:text-[#94A3B8]">
          YT-lämpömittari
        </span>
        <span
          className={`inline-flex items-center rounded-md border px-2.5 py-0.5 text-xs font-semibold ${style.bgClass} ${style.textClass} ${style.borderClass}`}
        >
          {statusLabel || style.shortLabel}
        </span>
      </div>

      {/* Kaarimittari */}
      <div className="relative mx-auto w-full max-w-[240px] pt-2">
        <svg viewBox="0 0 220 128" className="w-full h-auto overflow-visible">
          {/* Taustakaari */}
          <path
            d="M 26 112 A 84 84 0 0 1 194 112"
            fill="none"
            style={{ stroke: "var(--bg-inset)" }}
            strokeWidth="14"
            strokeLinecap="round"
          />
          {/* Lämpötilavyöhykkeiden hienovarainen kehys */}
          <path
            d="M 26 112 A 84 84 0 0 1 194 112"
            fill="none"
            style={{ stroke: "var(--border-subtle)" }}
            strokeWidth="14"
            strokeLinecap="round"
            strokeOpacity="0.8"
          />
          {/* Animoitu arvo-kaari */}
          <motion.path
            d="M 26 112 A 84 84 0 0 1 194 112"
            fill="none"
            stroke={style.cssColor}
            strokeWidth="14"
            strokeLinecap="round"
            strokeDasharray={circumference}
            initial={{ strokeDashoffset: circumference }}
            animate={{ strokeDashoffset }}
            transition={{ duration: 0.9, ease: "easeOut" }}
          />

          {/* Asteikkoluvut */}
          <text x="18" y="126" fill="#64748B" fontSize="10" fontFamily="monospace">
            0°
          </text>
          <text
            x="110"
            y="16"
            textAnchor="middle"
            fill="#64748B"
            fontSize="10"
            fontFamily="monospace"
          >
            50°
          </text>
          <text
            x="202"
            y="126"
            textAnchor="end"
            fill="#64748B"
            fontSize="10"
            fontFamily="monospace"
          >
            100°
          </text>
        </svg>

        {/* Keskilukema */}
        <div className="absolute inset-x-0 bottom-2 flex flex-col items-center">
          <span
            className="font-mono text-5xl font-bold tabular-nums leading-none"
            style={{ color: style.cssColor }}
          >
            {clamped}°
          </span>
          <span
            className={`mt-1.5 inline-flex items-center gap-1 font-mono text-xs tabular-nums ${
              tempChange24h > 0
                ? "text-[#EF4444]"
                : tempChange24h < 0
                  ? "text-[#10B981]"
                  : "text-[#94A3B8]"
            }`}
          >
            {tempChange24h > 0 ? (
              <TrendingUp className="h-3.5 w-3.5" />
            ) : tempChange24h < 0 ? (
              <TrendingDown className="h-3.5 w-3.5" />
            ) : (
              <Minus className="h-3.5 w-3.5" />
            )}
            {formatTempChange(tempChange24h)} / 24h
          </span>
        </div>
      </div>

      <p className="text-center text-xs text-[#475569] dark:text-[#94A3B8] border-t border-[#E2E8F0] dark:border-[#1E293B] pt-3">
        {style.label}
      </p>
    </div>
  );
}
