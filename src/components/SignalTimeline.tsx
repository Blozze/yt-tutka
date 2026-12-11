"use client";

import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flame,
  MessageSquare,
  Newspaper,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import type { CompanyPhase, Signal, SignalStage } from "@/types/database";
import { classifySignalStage, getSignalSpecificLabel } from "@/lib/scoring";
import { formatFinnishDate } from "@/lib/temperature";

interface CompanyPhaseStepperProps {
  phase: CompanyPhase;
  temperature: number;
  signalCount: number;
}

interface SignalTimelineProps {
  signals: Signal[];
  companyName: string;
}

const PHASE_STEPS: Array<{
  key: CompanyPhase;
  stepNum: number;
  label: string;
  shortDesc: string;
  accentHex: string;
  activeBorderClass: string;
  activeBgClass: string;
  activeTextClass: string;
  dotBgClass: string;
}> = [
  {
    key: "stable",
    stepNum: 1,
    label: "Vakaa",
    shortDesc: "Ei havaittuja ennakko- tai YT-signaaleja seurantajaksolla.",
    accentHex: "#10B981",
    activeBorderClass: "border-[#10B981]/60",
    activeBgClass: "bg-[#10B981]/12",
    activeTextClass: "text-[#10B981]",
    dotBgClass: "bg-[#10B981]",
  },
  {
    key: "early_warning",
    stepNum: 2,
    label: "Ennakkosignaali",
    shortDesc:
      "Havaittu ennakoiva signaali (tulosvaroitus, säästö-/tehostamisohjelma tai lomautusuhka).",
    accentHex: "#F97316",
    activeBorderClass: "border-[#F97316]/60",
    activeBgClass: "bg-[#F97316]/12",
    activeTextClass: "text-[#F97316]",
    dotBgClass: "bg-[#F97316]",
  },
  {
    key: "active_yt",
    stepNum: 3,
    label: "Muutosneuvottelut",
    shortDesc:
      "Käynnissä olevat muutosneuvottelut tai tuore neuvottelukutsu julkisissa lähteissä.",
    accentHex: "#EF4444",
    activeBorderClass: "border-[#EF4444]/60",
    activeBgClass: "bg-[#EF4444]/12",
    activeTextClass: "text-[#EF4444]",
    dotBgClass: "bg-[#EF4444]",
  },
  {
    key: "finished_yt",
    stepNum: 4,
    label: "YT päättyneet",
    shortDesc:
      "Viimeisimmät muutosneuvottelut on saatu päätökseen — lämpötila rajattu enintään 45° tasolle.",
    accentHex: "#94A3B8",
    activeBorderClass: "border-slate-400/60",
    activeBgClass: "bg-slate-500/15",
    activeTextClass: "text-slate-200",
    dotBgClass: "bg-slate-400",
  },
];

/**
 * 4-portainen tilannevaiheindikaattori yrityssivun yläosaan:
 * 1. Vakaa -> 2. Ennakkosignaali -> 3. Muutosneuvottelut -> 4. YT päättyneet
 */
export function CompanyPhaseStepper({
  phase,
  temperature,
  signalCount,
}: CompanyPhaseStepperProps) {
  const activeIdx = Math.max(
    0,
    PHASE_STEPS.findIndex((s) => s.key === phase)
  );
  const currentStep = PHASE_STEPS[activeIdx] ?? PHASE_STEPS[0];

  return (
    <section
      aria-label="Työnantajan YT-tilannevaihe"
      className="rounded-2xl border border-[#1E293B] bg-[#151E32] p-5 sm:p-6 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
            Tilannevaihe
          </span>
          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-semibold ${currentStep.activeBorderClass} ${currentStep.activeBgClass} ${currentStep.activeTextClass}`}
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${currentStep.dotBgClass}`}
            />
            {currentStep.stepNum}. {currentStep.label}
          </span>
        </div>

        <span className="font-mono text-[11px] text-[#94A3B8] tabular-nums">
          Lämpötila {temperature}° · {signalCount}{" "}
          {signalCount === 1 ? "signaali" : "signaalia"}
        </span>
      </div>

      {/* 4 askeleen vaakajana */}
      <ol className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-3">
        {PHASE_STEPS.map((step, idx) => {
          const isCurrent = idx === activeIdx;
          const isPassed = idx < activeIdx;

          return (
            <li
              key={step.key}
              aria-current={isCurrent ? "step" : undefined}
              className={`relative rounded-xl border px-3.5 py-3 transition-colors ${
                isCurrent
                  ? `${step.activeBorderClass} ${step.activeBgClass}`
                  : isPassed
                    ? "border-[#334155]/80 bg-[#0B1120]/70"
                    : "border-[#1E293B] bg-[#0B1120]/40 opacity-65"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-bold ${
                      isCurrent
                        ? `${step.dotBgClass} text-[#0B1120]`
                        : isPassed
                          ? "bg-[#1E293B] text-[#CBD5E1]"
                          : "bg-[#151E32] border border-[#1E293B] text-[#64748B]"
                    }`}
                  >
                    {step.stepNum}
                  </span>
                  <span
                    className={`truncate text-xs sm:text-sm font-semibold ${
                      isCurrent
                        ? "text-[#F8FAFC]"
                        : isPassed
                          ? "text-[#CBD5E1]"
                          : "text-[#94A3B8]"
                    }`}
                  >
                    {step.label}
                  </span>
                </div>

                {isCurrent && (
                  <span
                    className={`shrink-0 h-2 w-2 rounded-full ${step.dotBgClass} animate-pulse`}
                  />
                )}
              </div>

              {/* Alareunan korostuspalkki */}
              <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-[#1E293B]">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: isCurrent || isPassed ? "100%" : "0%",
                    backgroundColor: isCurrent
                      ? step.accentHex
                      : isPassed
                        ? "#475569"
                        : "transparent",
                  }}
                />
              </div>
            </li>
          );
        })}
      </ol>

      <p className="text-xs text-[#94A3B8] leading-relaxed">
        {currentStep.shortDesc}
      </p>
    </section>
  );
}

interface StageStyle {
  label: string;
  dotColor: string;
  dotRingColor: string;
  badgeClass: string;
  cardAccentBorder: string;
}

function getStageStyle(stage: SignalStage, eventType: string): StageStyle {
  if (stage === "active_yt") {
    return {
      label: "Muutosneuvottelut",
      dotColor: "#EF4444",
      dotRingColor: "rgba(239, 68, 68, 0.28)",
      badgeClass:
        "border-[#EF4444]/50 bg-[#EF4444]/15 text-[#FCA5A5]",
      cardAccentBorder: "border-[#EF4444]/30",
    };
  }
  if (stage === "early_warning") {
    return {
      label: "Ennakkosignaali",
      dotColor: "#F97316",
      dotRingColor: "rgba(249, 115, 22, 0.28)",
      badgeClass:
        "border-[#F97316]/50 bg-[#F97316]/15 text-[#FDBA74]",
      cardAccentBorder: "border-[#F97316]/30",
    };
  }
  if (stage === "finished_yt") {
    return {
      label: "YT päättyneet",
      dotColor: "#94A3B8",
      dotRingColor: "rgba(148, 163, 184, 0.28)",
      badgeClass:
        "border-slate-400/50 bg-slate-500/20 text-slate-200",
      cardAccentBorder: "border-slate-500/35",
    };
  }
  if (eventType === "hiring") {
    return {
      label: "Kasvusignaali",
      dotColor: "#10B981",
      dotRingColor: "rgba(16, 185, 129, 0.25)",
      badgeClass:
        "border-[#10B981]/45 bg-[#10B981]/15 text-[#6EE7B7]",
      cardAccentBorder: "border-[#10B981]/25",
    };
  }
  return {
    label: "Keskustelupulssi",
    dotColor: "#F59E0B",
    dotRingColor: "rgba(245, 158, 11, 0.25)",
    badgeClass:
      "border-[#F59E0B]/45 bg-[#F59E0B]/15 text-[#FCD34D]",
    cardAccentBorder: "border-[#1E293B]",
  };
}

type TimelineFilter = "all" | "early_warning" | "active_yt" | "finished_yt" | "social";

/**
 * Kronologinen pystysuuntainen Signaaliaikajana yrityssivulle (tuorein ylimpänä).
 */
export function SignalTimeline({ signals, companyName }: SignalTimelineProps) {
  const [filter, setFilter] = useState<TimelineFilter>("all");

  const enrichedSignals = useMemo(() => {
    return [...signals]
      .sort(
        (a, b) =>
          new Date(b.published_at).getTime() -
          new Date(a.published_at).getTime()
      )
      .map((signal) => ({
        signal,
        stage: classifySignalStage(signal),
        specificLabel: getSignalSpecificLabel(signal),
      }));
  }, [signals]);

  const counts = useMemo(() => {
    let earlyWarning = 0;
    let activeYt = 0;
    let finishedYt = 0;
    let social = 0;

    for (const item of enrichedSignals) {
      if (item.stage === "early_warning") earlyWarning++;
      else if (item.stage === "active_yt") activeYt++;
      else if (item.stage === "finished_yt") finishedYt++;
      if (item.signal.source_type === "social") social++;
    }

    return {
      all: enrichedSignals.length,
      earlyWarning,
      activeYt,
      finishedYt,
      social,
    };
  }, [enrichedSignals]);

  const visibleItems = useMemo(() => {
    if (filter === "all") return enrichedSignals;
    if (filter === "social") {
      return enrichedSignals.filter((i) => i.signal.source_type === "social");
    }
    return enrichedSignals.filter((i) => i.stage === filter);
  }, [enrichedSignals, filter]);

  const filterOptions: Array<{
    key: TimelineFilter;
    label: string;
    count: number;
    dotColor?: string;
  }> = [
    { key: "all", label: "Kaikki", count: counts.all },
    ...(counts.earlyWarning > 0
      ? [
          {
            key: "early_warning" as const,
            label: "Ennakkosignaalit",
            count: counts.earlyWarning,
            dotColor: "#F97316",
          },
        ]
      : []),
    ...(counts.activeYt > 0
      ? [
          {
            key: "active_yt" as const,
            label: "Muutosneuvottelut",
            count: counts.activeYt,
            dotColor: "#EF4444",
          },
        ]
      : []),
    ...(counts.finishedYt > 0
      ? [
          {
            key: "finished_yt" as const,
            label: "YT päättyneet",
            count: counts.finishedYt,
            dotColor: "#94A3B8",
          },
        ]
      : []),
    ...(counts.social > 0
      ? [
          {
            key: "social" as const,
            label: "Keskustelupulssi",
            count: counts.social,
            dotColor: "#F59E0B",
          },
        ]
      : []),
  ];

  return (
    <div className="rounded-2xl border border-[#1E293B] bg-[#151E32] overflow-hidden">
      {/* Otsikko & suodattimet */}
      <div className="border-b border-[#1E293B] bg-[#0B1120]/60 px-5 py-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#38BDF8]">
              <Clock className="h-3.5 w-3.5" />
              <span>Kronologinen seuranta</span>
            </div>
            <h2 className="mt-0.5 text-lg font-semibold text-[#F8FAFC]">
              Signaaliaikajana
            </h2>
          </div>

          <span className="font-mono text-xs text-[#94A3B8] tabular-nums">
            {counts.all} {counts.all === 1 ? "havainto" : "havaintoa"} · tuorein
            ylimpänä
          </span>
        </div>

        {counts.all > 0 && filterOptions.length > 1 && (
          <div className="flex flex-wrap items-center gap-1.5">
            {filterOptions.map((opt) => {
              const active = filter === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setFilter(opt.key)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "border-[#38BDF8]/50 bg-[#1E293B] text-[#F8FAFC]"
                      : "border-[#1E293B] bg-[#0B1120]/50 text-[#94A3B8] hover:border-[#334155] hover:text-[#F8FAFC]"
                  }`}
                >
                  {opt.dotColor && (
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: opt.dotColor }}
                    />
                  )}
                  <span>{opt.label}</span>
                  <span className="font-mono text-[10px] text-[#94A3B8] tabular-nums">
                    {opt.count}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Aikajanan sisältö */}
      <div className="p-5 sm:p-6">
        {counts.all === 0 ? (
          <div className="rounded-xl border border-dashed border-[#1E293B] bg-[#0B1120]/40 px-6 py-12 text-center space-y-2.5">
            <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-[#10B981]/30 bg-[#10B981]/10 text-[#10B981]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <p className="text-sm font-semibold text-[#F8FAFC]">
              Ei havaittuja ennakko- tai YT-signaaleja seurantajaksolla
            </p>
            <p className="text-xs text-[#94A3B8] max-w-md mx-auto leading-relaxed">
              YT-tutka seuraa automaattisesti työnantajaa {companyName} koskevia
              pörssi- ja lehdistötiedotteita sekä talousuutisia. Uudet
              ennakkosignaalit ja muutosneuvottelu-uutiset ilmestyvät tälle
              aikajanalle heti niiden julkaisun jälkeen.
            </p>
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#94A3B8]">
            Valitulla suodattimella ei löytynyt signaaleja.
          </div>
        ) : (
          <ol className="relative space-y-5 before:absolute before:left-[11px] before:top-3 before:bottom-3 before:w-[2px] before:bg-[#1E293B]">
            {visibleItems.map(({ signal, stage, specificLabel }) => {
              const stageStyle = getStageStyle(stage, signal.event_type);

              return (
                <li key={signal.id} className="relative pl-9">
                  {/* Aikajanan värikoodattu vaihepiste */}
                  <span
                    aria-hidden="true"
                    style={{
                      backgroundColor: stageStyle.dotColor,
                      boxShadow: `0 0 0 4px ${stageStyle.dotRingColor}`,
                    }}
                    className="absolute left-[5px] top-4 h-3.5 w-3.5 rounded-full border-2 border-[#0B1120]"
                  />

                  <article
                    className={`rounded-xl border ${stageStyle.cardAccentBorder} bg-[#0B1120]/70 hover:bg-[#0B1120] p-4 sm:p-5 transition-colors space-y-3`}
                  >
                    {/* Ylärivi: päivämäärä, vaihemerkki, tarkka signaalityyppi */}
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-[#CBD5E1] tabular-nums">
                          <Calendar className="h-3 w-3 text-[#64748B]" />
                          {formatFinnishDate(signal.published_at)}
                        </span>

                        <span
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${stageStyle.badgeClass}`}
                        >
                          {stage === "active_yt" ? (
                            <Flame className="h-3 w-3" />
                          ) : stage === "early_warning" ? (
                            <AlertTriangle className="h-3 w-3" />
                          ) : stage === "finished_yt" ? (
                            <CheckCircle2 className="h-3 w-3" />
                          ) : (
                            <TrendingUp className="h-3 w-3" />
                          )}
                          {stageStyle.label}
                        </span>

                        {specificLabel !== stageStyle.label && (
                          <span className="inline-flex items-center rounded border border-[#1E293B] bg-[#151E32] px-2 py-0.5 text-[11px] font-medium text-[#CBD5E1]">
                            {specificLabel}
                          </span>
                        )}
                      </div>

                      {/* Lähdemerkki */}
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-medium ${
                            signal.source_type === "official"
                              ? "border-[#38BDF8]/40 bg-[#38BDF8]/10 text-[#38BDF8]"
                              : signal.source_type === "news"
                                ? "border-[#1E293B] bg-[#151E32] text-[#CBD5E1]"
                                : "border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]"
                          }`}
                        >
                          {signal.source_type === "official" ? (
                            <Building2 className="h-3 w-3" />
                          ) : signal.source_type === "news" ? (
                            <Newspaper className="h-3 w-3" />
                          ) : (
                            <MessageSquare className="h-3 w-3" />
                          )}
                          {signal.source_name}
                        </span>

                        {signal.severity === 0 && (
                          <span
                            title="Vahvistava lisälähde samasta tapahtumasta (ei tuplaa lämpötilaa)"
                            className="rounded border border-[#1E293B] bg-[#151E32] px-1.5 py-0.5 font-mono text-[10px] text-[#94A3B8]"
                          >
                            Lisälähde
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Uutisen otsikko & AI-tiivistelmä */}
                    <div className="space-y-1.5">
                      <h3 className="text-sm sm:text-base font-semibold leading-snug text-[#F8FAFC]">
                        {signal.title}
                      </h3>
                      <p className="text-xs sm:text-sm leading-relaxed text-[#94A3B8]">
                        {signal.ai_summary}
                      </p>
                    </div>

                    {/* Alarivi: luottamus & suora linkki alkuperäiseen uutiseen */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1E293B]/80 pt-2.5">
                      <span className="font-mono text-[10px] text-[#64748B]">
                        {signal.source_type === "official"
                          ? "Virallinen tiedote"
                          : signal.source_type === "news"
                            ? "Talousuutinen"
                            : "Keskustelu"}{" "}
                        · luottamus {Math.round(Number(signal.confidence) * 100)}%
                      </span>

                      <a
                        href={signal.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#38BDF8] hover:text-[#7DD3FC] transition-colors"
                      >
                        Avaa alkuperäinen uutinen
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    </div>
                  </article>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}
