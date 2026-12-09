"use client";

import { useState } from "react";
import {
  ExternalLink,
  Newspaper,
  MessageSquare,
  Building2,
  Calendar,
  Tag,
} from "lucide-react";
import type { Signal } from "@/types/database";
import { formatFinnishDate, getTempStyle } from "@/lib/temperature";

interface SignalTabsProps {
  signals: Signal[];
  companyName: string;
}

const EVENT_TYPE_LABELS: Record<string, string> = {
  layoff_start: "Muutosneuvottelut alkavat",
  layoff_end: "Muutosneuvottelut päättyneet",
  furlough: "Lomautus",
  profit_warning: "Tulosvaroitus / säästöt",
  rumor: "Keskusteluhuhu",
  hiring: "Rekrytointi / kasvu",
};

function formatEventType(eventType: string): string {
  const key = eventType.trim().toLowerCase();
  return (
    EVENT_TYPE_LABELS[key] ||
    (eventType ? eventType.charAt(0).toUpperCase() + eventType.slice(1) : "Signaali")
  );
}

export function SignalTabs({ signals, companyName }: SignalTabsProps) {
  const [activeTab, setActiveTab] = useState<"verified" | "social">("verified");

  const verifiedSignals = signals.filter(
    (s) => s.source_type === "official" || s.source_type === "news"
  );
  const socialSignals = signals.filter((s) => s.source_type === "social");

  const visibleSignals =
    activeTab === "verified" ? verifiedSignals : socialSignals;

  return (
    <div className="rounded-2xl border border-[#1E293B] bg-[#151E32] overflow-hidden">
      {/* Välilehtipalkki */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[#1E293B] bg-[#0B1120]/50 p-3">
        <button
          type="button"
          onClick={() => setActiveTab("verified")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs sm:text-sm font-medium transition-colors ${
            activeTab === "verified"
              ? "bg-[#1E293B] text-[#F8FAFC]"
              : "text-[#94A3B8] hover:text-[#F8FAFC]"
          }`}
        >
          <Newspaper className="h-4 w-4 text-[#38BDF8]" />
          <span>Vahvistetut uutiset &amp; tiedotteet</span>
          <span className="rounded bg-[#0B1120] px-1.5 py-0.5 font-mono text-[11px] text-[#94A3B8]">
            {verifiedSignals.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("social")}
          className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs sm:text-sm font-medium transition-colors ${
            activeTab === "social"
              ? "bg-[#1E293B] text-[#F8FAFC]"
              : "text-[#94A3B8] hover:text-[#F8FAFC]"
          }`}
        >
          <MessageSquare className="h-4 w-4 text-[#F59E0B]" />
          <span>Keskustelupulssi</span>
          <span className="rounded bg-[#0B1120] px-1.5 py-0.5 font-mono text-[11px] text-[#94A3B8]">
            {socialSignals.length}
          </span>
        </button>
      </div>

      {/* Signaalikortit */}
      <div className="divide-y divide-[#1E293B]">
        {visibleSignals.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-2">
            <p className="text-sm font-medium text-[#F8FAFC]">
              {activeTab === "verified"
                ? `Ei vahvistettuja uutisia tai tiedotteita yritykselle ${companyName}.`
                : `Ei julkisia keskustelupulssihavaintoja yritykselle ${companyName}.`}
            </p>
            <p className="text-xs text-[#94A3B8] max-w-md mx-auto">
              Seuraamme suomalaisia talousmedioita ja pörssitiedotteita
              automaattisesti. Signaalit ilmestyvät tänne heti niiden
              vahvistuttua.
            </p>
          </div>
        ) : (
          visibleSignals.map((signal) => {
            const sevStyle = getTempStyle(signal.severity);

            return (
              <article
                key={signal.id}
                className="p-5 sm:p-6 hover:bg-[#1E293B]/25 transition-colors space-y-3"
              >
                {/* Metatiedot */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${
                        signal.source_type === "official"
                          ? "border-[#38BDF8]/40 bg-[#38BDF8]/10 text-[#38BDF8]"
                          : signal.source_type === "news"
                            ? "border-[#1E293B] bg-[#0B1120] text-[#F8FAFC]"
                            : "border-[#F59E0B]/40 bg-[#F59E0B]/10 text-[#F59E0B]"
                      }`}
                    >
                      {signal.source_type === "official" && (
                        <Building2 className="h-3 w-3" />
                      )}
                      {signal.source_type === "official"
                        ? "Virallinen tiedote"
                        : signal.source_type === "news"
                          ? "Talousuutinen"
                          : "Keskustelu"}
                    </span>

                    <span className="font-medium text-[#F8FAFC]">
                      {signal.source_name}
                    </span>

                    <span className="text-[#94A3B8]">·</span>

                    <span className="inline-flex items-center gap-1 font-mono text-[#94A3B8]">
                      <Calendar className="h-3 w-3" />
                      {formatFinnishDate(signal.published_at)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    {signal.event_type && (
                      <span className="inline-flex items-center gap-1 rounded border border-[#1E293B] bg-[#0B1120] px-2 py-0.5 text-[11px] text-[#94A3B8]">
                        <Tag className="h-3 w-3" />
                        {formatEventType(signal.event_type)}
                      </span>
                    )}

                    <span
                      className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[11px] font-semibold ${
                        signal.severity === 0
                          ? "bg-[#0B1120] text-[#94A3B8] border-[#1E293B]"
                          : signal.severity < 0
                            ? "bg-[#10B981]/15 text-[#10B981] border-[#10B981]/40"
                            : `${sevStyle.bgClass} ${sevStyle.textClass} ${sevStyle.borderClass}`
                      }`}
                      title={
                        signal.severity === 0
                          ? "Vahvistava lisälähde samasta tapahtumasta (ei tuplaa lämpötilaa)"
                          : "Signaalin vakavuusaste (-20..100)"
                      }
                    >
                      {signal.severity === 0
                        ? "Lisälähde"
                        : `Vaikutus ${signal.severity > 0 ? `+${signal.severity}` : signal.severity}`}
                    </span>
                  </div>
                </div>

                {/* Otsikko & AI-tiivistelmä */}
                <div className="space-y-1.5">
                  <h3 className="text-base font-semibold leading-snug text-[#F8FAFC]">
                    {signal.title}
                  </h3>
                  <p className="text-sm leading-relaxed text-[#94A3B8]">
                    {signal.ai_summary}
                  </p>
                </div>

                {/* Suora linkki alkuperäiseen lähteeseen (`source_url`) */}
                <div className="pt-1 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono text-[#94A3B8]/80">
                    AI-tiivistelmä · luottamus{" "}
                    {Math.round(Number(signal.confidence) * 100)}%
                  </span>
                  <a
                    href={signal.source_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-[#38BDF8] hover:text-[#7DD3FC] transition-colors"
                  >
                    Lue alkuperäinen lähde ({signal.source_name})
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </article>
            );
          })
        )}
      </div>
    </div>
  );
}
