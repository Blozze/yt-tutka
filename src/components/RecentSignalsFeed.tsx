"use client";

import Link from "next/link";
import {
  Building2,
  Calendar,
  ExternalLink,
  Newspaper,
  Radio,
  Tag,
} from "lucide-react";
import type { RecentSignalItem } from "@/lib/data";
import { resolveNewsSourceLabel, trackEvent } from "@/lib/analytics";
import { formatFinnishDate, getTempStyle } from "@/lib/temperature";

interface RecentSignalsFeedProps {
  signals: RecentSignalItem[];
}

const EVENT_TYPE_LABELS: Record<string, string> = {
  layoff_start: "Muutosneuvottelut alkavat",
  layoff_end: "Muutosneuvottelut päättyneet",
  furlough: "Lomautus",
  profit_warning: "Tulosvaroitus / säästöt",
  rumor: "Keskusteluhuhu",
  hiring: "Rekrytointi / kasvu",
};

export function RecentSignalsFeed({ signals }: RecentSignalsFeedProps) {
  if (signals.length === 0) {
    return null;
  }

  return (
    <section id="viimeisimmat-signaalit" className="scroll-mt-20">
      <div className="mb-4 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-widest text-[#059669] dark:text-[#10B981]">
            <Radio className="h-3.5 w-3.5" />
            <span>Signaalisyöte</span>
          </div>
          <h2 className="mt-0.5 text-xl sm:text-2xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
            Viimeisimmät signaalit
          </h2>
        </div>
        <p className="text-xs text-[#475569] dark:text-[#94A3B8]">
          Tuoreimmat pörssitiedotteet, talousuutiset ja työmarkkinahavainnot
        </p>
      </div>

      <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32] divide-y divide-[#E2E8F0] dark:divide-[#1E293B] shadow-sm dark:shadow-none">
        {signals.map((signal) => {
          const companyStyle = getTempStyle(signal.company_temp);
          const eventLabel =
            EVENT_TYPE_LABELS[signal.event_type] || signal.event_type;

          return (
            <article
              key={signal.id}
              className="p-4 sm:p-5 hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/25 transition-colors flex flex-col gap-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    href={`/yritys/${signal.company_slug}`}
                    className="inline-flex items-center gap-1.5 font-semibold text-[#0F172A] hover:text-[#0284C7] dark:text-[#F8FAFC] dark:hover:text-[#38BDF8] transition-colors"
                  >
                    <span>{signal.company_name}</span>
                    <span
                      className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${companyStyle.bgClass} ${companyStyle.textClass} ${companyStyle.borderClass}`}
                    >
                      {signal.company_temp}°
                    </span>
                  </Link>

                  <span className="text-[#CBD5E1] dark:text-[#94A3B8]">·</span>

                  <span
                    className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-medium ${
                      signal.source_type === "official"
                        ? "border-sky-200 bg-sky-50 text-sky-800 dark:border-[#38BDF8]/40 dark:bg-[#38BDF8]/10 dark:text-[#38BDF8]"
                        : signal.source_type === "news"
                          ? "border-[#E2E8F0] bg-[#F8FAFC] text-[#0F172A] dark:border-[#1E293B] dark:bg-[#0B1120] dark:text-[#F8FAFC]"
                          : "border-amber-200 bg-amber-50 text-amber-800 dark:border-[#F59E0B]/40 dark:bg-[#F59E0B]/10 dark:text-[#F59E0B]"
                    }`}
                  >
                    {signal.source_type === "official" ? (
                      <Building2 className="h-3 w-3" />
                    ) : (
                      <Newspaper className="h-3 w-3" />
                    )}
                    {signal.source_name}
                  </span>

                  <span className="inline-flex items-center gap-1 rounded border border-[#E2E8F0] bg-[#F8FAFC] px-2 py-0.5 text-[11px] text-[#475569] dark:border-[#1E293B] dark:bg-[#0B1120] dark:text-[#94A3B8]">
                    <Tag className="h-3 w-3" />
                    {eventLabel}
                  </span>
                </div>

                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                  <Calendar className="h-3 w-3" />
                  {formatFinnishDate(signal.published_at)}
                </span>
              </div>

              <div className="space-y-1">
                <h3 className="text-sm sm:text-base font-semibold leading-snug text-[#0F172A] dark:text-[#F8FAFC]">
                  {signal.title}
                </h3>
                <p className="text-xs sm:text-sm leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                  {signal.ai_summary}
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs">
                <Link
                  href={`/yritys/${signal.company_slug}`}
                  className="text-[#475569] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] transition-colors"
                >
                  Katso yrityksen {signal.company_name} koko historia →
                </Link>
                <a
                  href={signal.source_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() =>
                    trackEvent("news_source_click", {
                      company: signal.company_slug,
                      source: resolveNewsSourceLabel(
                        signal.source_name,
                        signal.source_url
                      ),
                    })
                  }
                  className="inline-flex items-center gap-1 font-medium text-[#0284C7] hover:text-[#0369A1] dark:text-[#38BDF8] dark:hover:text-[#7DD3FC] transition-colors"
                >
                  Alkuperäinen lähde
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
