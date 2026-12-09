"use client";

import { useState } from "react";
import { CheckCircle2, Flame, AlertTriangle, ShieldCheck } from "lucide-react";
import type { PulseSentiment, PulseSummary } from "@/types/database";

interface PulseWidgetProps {
  companyId: string;
  companyName: string;
  initialPulse?: PulseSummary;
  compact?: boolean;
  onVoted?: (newTemp?: number) => void;
}

const OPTIONS: Array<{
  value: PulseSentiment;
  summaryKey: "vakaa" | "kireaa" | "saastokuuri";
  label: string;
  hint: string;
  accent: string;
  activeBg: string;
  Icon: typeof ShieldCheck;
}> = [
  {
    value: 1,
    summaryKey: "vakaa",
    label: "Vakaa",
    hint: "Normaali tilanne",
    accent: "text-[#10B981]",
    activeBg: "border-[#10B981]/60 bg-[#10B981]/15 text-[#10B981]",
    Icon: ShieldCheck,
  },
  {
    value: 2,
    summaryKey: "kireaa",
    label: "Kireää",
    hint: "Rekrykielto / painetta",
    accent: "text-[#F59E0B]",
    activeBg: "border-[#F59E0B]/60 bg-[#F59E0B]/15 text-[#F59E0B]",
    Icon: AlertTriangle,
  },
  {
    value: 3,
    summaryKey: "saastokuuri",
    label: "Säästökuuri",
    hint: "YT-uhka / leikkauksia",
    accent: "text-[#EF4444]",
    activeBg: "border-[#EF4444]/60 bg-[#EF4444]/15 text-[#EF4444]",
    Icon: Flame,
  },
];

export function PulseWidget({
  companyId,
  companyName,
  initialPulse,
  compact = false,
  onVoted,
}: PulseWidgetProps) {
  const [pulse, setPulse] = useState<PulseSummary | undefined>(initialPulse);
  const [selected, setSelected] = useState<PulseSentiment | null>(null);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "success" | "info" | "error";
    text: string;
  } | null>(null);

  async function handleVote(
    sentiment: PulseSentiment,
    summaryKey: "vakaa" | "kireaa" | "saastokuuri"
  ) {
    if (loading || selected) return;
    setLoading(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/pulse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ companyId, sentiment }),
      });

      const data = await res.json();

      if (res.status === 429) {
        setSelected(sentiment);
        setFeedback({
          type: "info",
          text:
            data.error ||
            "Olet jo äänestänyt tätä yritystä viimeisen 24 tunnin aikana.",
        });
        return;
      }

      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data.error || "Äänen tallennus epäonnistui.",
        });
        return;
      }

      setSelected(sentiment);
      if (pulse) {
        setPulse({
          ...pulse,
          [summaryKey]: pulse[summaryKey] + 1,
          total: pulse.total + 1,
        });
      }
      setFeedback({
        type: "success",
        text: data.demoMode
          ? "Kiitos! Ääni kirjattiin esikatselutilassa."
          : "Kiitos! Anonyymi pulssihavaintosi on kirjattu.",
      });
      if (onVoted) {
        onVoted(typeof data.newTemp === "number" ? data.newTemp : undefined);
      }
    } catch {
      setFeedback({
        type: "error",
        text: "Yhteysvirhe. Yritä hetken kuluttua uudelleen.",
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      className={
        compact
          ? "space-y-2.5"
          : "rounded-xl border border-[#1E293B] bg-[#151E32] p-5 space-y-4"
      }
    >
      <div className="flex items-center justify-between gap-2">
        <div>
          <h3
            className={
              compact
                ? "text-xs font-semibold text-[#F8FAFC]"
                : "text-sm font-semibold text-[#F8FAFC]"
            }
          >
            Fiilis työpaikallasi?
          </h3>
          {!compact && (
            <p className="text-xs text-[#94A3B8] mt-0.5">
              1-klikkauksen anonyymi Pulssi ({companyName}) · max 1 ääni / 24h
            </p>
          )}
        </div>
        {pulse && pulse.total > 0 && (
          <span className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
            {pulse.total} ääntä (30 pv)
          </span>
        )}
      </div>

      <div className="grid grid-cols-3 gap-2">
        {OPTIONS.map(
          ({ value, summaryKey, label, hint, accent, activeBg, Icon }) => {
            const isChosen = selected === value;
            const pct =
              pulse && pulse.total > 0
                ? Math.round((pulse[summaryKey] / pulse.total) * 100)
                : null;

            return (
              <button
                key={value}
                type="button"
                disabled={loading || selected !== null}
                onClick={() => handleVote(value, summaryKey)}
                className={`group flex flex-col items-center justify-center rounded-lg border px-2 transition-all text-center ${
                  compact ? "py-2" : "py-3"
                } ${
                  isChosen
                    ? activeBg
                    : "border-[#1E293B] bg-[#0B1120]/80 text-[#F8FAFC] hover:border-[#334155] hover:bg-[#1E293B]/60 disabled:opacity-60 disabled:cursor-not-allowed"
                }`}
              >
                <Icon className={`h-4 w-4 mb-1 ${isChosen ? "" : accent}`} />
                <span className="text-xs font-medium leading-tight">
                  {label}
                </span>
                {!compact && (
                  <span className="text-[10px] text-[#94A3B8] mt-0.5 hidden sm:block">
                    {hint}
                  </span>
                )}
                {pct !== null && (
                  <span className="mt-1 font-mono text-[10px] text-[#94A3B8] tabular-nums">
                    {pct}%
                  </span>
                )}
              </button>
            );
          }
        )}
      </div>

      {feedback && (
        <div
          className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${
            feedback.type === "success"
              ? "border-[#10B981]/30 bg-[#10B981]/10 text-[#10B981]"
              : feedback.type === "info"
                ? "border-[#F59E0B]/30 bg-[#F59E0B]/10 text-[#F59E0B]"
                : "border-[#EF4444]/30 bg-[#EF4444]/10 text-[#EF4444]"
          }`}
        >
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}
    </div>
  );
}
