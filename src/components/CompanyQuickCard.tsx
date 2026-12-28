"use client";

import { useEffect } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowRight,
  ExternalLink,
  Minus,
  TrendingDown,
  TrendingUp,
  X,
} from "lucide-react";
import type { CompanyWithMetrics, TimeframeKey } from "@/types/database";
import { resolveNewsSourceLabel, trackEvent } from "@/lib/analytics";
import { formatTempChange, getTempStyle } from "@/lib/temperature";
import { CompanyHistorySection } from "@/components/CompanyHistorySection";
import { PulseWidget } from "@/components/PulseWidget";

interface CompanyQuickCardProps {
  company: CompanyWithMetrics | null;
  timeframe?: TimeframeKey;
  onClose: () => void;
}

function resolveDisplayTemp(
  company: CompanyWithMetrics,
  timeframe: TimeframeKey
): number {
  if (timeframe === "6m") return company.temp_6m || company.current_temp;
  if (timeframe === "12m") return company.temp_12m || company.current_temp;
  return company.current_temp;
}

export function CompanyQuickCard({
  company,
  timeframe = "30d",
  onClose,
}: CompanyQuickCardProps) {
  // Sulje Esc-näppäimellä + estä taustasivun vieritys kortin ollessa auki
  useEffect(() => {
    if (!company) return;

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [company, onClose]);

  return (
    <AnimatePresence>
      {company && (
        <motion.div
          key="quick-card-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          onClick={onClose}
          role="dialog"
          aria-modal="true"
          aria-label={`${company.name} pikakortti`}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 dark:bg-[#0B1120]/75 backdrop-blur-sm sm:p-4"
        >
          {/* Mobiilissa alhaalta liukuva Bottom Sheet, desktopilla keskitetty modal */}
          <motion.div
            key={company.id}
            initial={{ opacity: 0, y: 48 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 36 }}
            transition={{ type: "spring", damping: 28, stiffness: 320 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-2xl max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl border-t sm:border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32] shadow-2xl shadow-slate-900/20 dark:shadow-black/75"
          >
            {/* Mobiilin bottom sheet -vetokahva */}
            <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
              <div className="h-1 w-10 rounded-full bg-[#CBD5E1] dark:bg-[#334155]" />
            </div>

            {(() => {
              const temp = resolveDisplayTemp(company, timeframe);
              const style = getTempStyle(temp, company.is_yt_concluded);
              const delta = company.temp_delta_24h;
              const tfLabel =
                timeframe === "6m"
                  ? "6 kk"
                  : timeframe === "12m"
                    ? "12 kk"
                    : "Nykyinen";

              return (
                <div className="p-5 sm:p-6 space-y-5">
                  {/* Otsikko ja sulkunappi */}
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="rounded bg-[#F8FAFC] border border-[#E2E8F0] dark:bg-[#0B1120] dark:border-[#1E293B] px-2 py-0.5 text-[11px] text-[#475569] dark:text-[#94A3B8]">
                          {company.industry}
                        </span>
                        <span className="font-mono text-[11px] text-[#475569] dark:text-[#94A3B8]">
                          Y-tunnus {company.business_id}
                        </span>
                        {company.employee_count_band && (
                          <span className="hidden sm:inline-block font-mono text-[11px] text-[#475569] dark:text-[#94A3B8]">
                            · {company.employee_count_band} hlö
                          </span>
                        )}
                      </div>
                      <h3 className="mt-2 text-xl font-semibold text-[#0F172A] dark:text-[#F8FAFC] truncate">
                        {company.name}
                      </h3>
                    </div>

                    <button
                      type="button"
                      onClick={onClose}
                      aria-label="Sulje pikakortti"
                      className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] p-1.5 text-[#475569] hover:text-[#0F172A] hover:border-[#CBD5E1] dark:border-[#1E293B] dark:bg-[#0B1120] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] dark:hover:border-[#334155] transition-colors shrink-0"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Lämpömittari */}
                  <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#1E293B] dark:bg-[#0B1120]/85 p-4">
                    <div className="flex items-end justify-between gap-4">
                      <div>
                        <span className="text-[11px] font-mono uppercase tracking-wider text-[#475569] dark:text-[#94A3B8]">
                          YT-lämpötila ({tfLabel})
                        </span>
                        <div className="mt-1 flex items-baseline gap-2.5">
                          <span
                            className="font-mono text-4xl font-bold tabular-nums leading-none"
                            style={{ color: style.cssColor }}
                          >
                            {temp}°
                          </span>
                          <span
                            className={`inline-flex items-center gap-0.5 font-mono text-xs tabular-nums ${
                              delta > 0
                                ? "text-[#BE123C] dark:text-[#EF4444]"
                                : delta < 0
                                  ? "text-[#059669] dark:text-[#10B981]"
                                  : "text-[#475569] dark:text-[#94A3B8]"
                            }`}
                          >
                            {delta > 0 ? (
                              <TrendingUp className="h-3.5 w-3.5" />
                            ) : delta < 0 ? (
                              <TrendingDown className="h-3.5 w-3.5" />
                            ) : (
                              <Minus className="h-3.5 w-3.5" />
                            )}
                            {formatTempChange(delta)} (24h)
                          </span>
                        </div>
                      </div>

                      <span
                        className={`inline-flex items-center rounded-md border px-2.5 py-1 text-xs font-medium ${style.bgClass} ${style.textClass} ${style.borderClass}`}
                      >
                        {company.status_label || style.shortLabel}
                      </span>
                    </div>

                    <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0] dark:bg-[#151E32]">
                      <div
                        className="h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${temp}%`,
                          backgroundColor: style.cssColor,
                        }}
                      />
                    </div>
                  </div>

                  {/* Viimeisin tiivistelmä + lähdelinkki */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-[#475569] dark:text-[#94A3B8]">
                        Tiivistelmä julkisista lähteistä
                      </h4>
                      {company.latest_source_url && (
                        <a
                          href={company.latest_source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() =>
                            trackEvent("news_source_click", {
                              company: company.slug,
                              source: resolveNewsSourceLabel(
                                company.latest_source_name,
                                company.latest_source_url
                              ),
                            })
                          }
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#0284C7] hover:text-[#0369A1] dark:text-[#38BDF8] dark:hover:text-[#7DD3FC] transition-colors"
                        >
                          {company.latest_source_name || "Lähde"}
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                    <p className="text-sm leading-relaxed text-[#0F172A]/90 dark:text-[#F8FAFC]/90">
                      {company.latest_summary ??
                        "Ei tuoreita muutosneuvottelu- tai säästösignaaleja julkisissa lähteissä. Tilanne arvioitu vakaaksi."}
                    </p>
                  </div>

                  {/* YT-historia ja syklisyys (avainluvut + aikajanagraafi + tapahtumaloki) */}
                  <CompanyHistorySection company={company} />

                  {/* 1-klikkauksen Pulssi-äänestys */}
                  <div className="border-t border-[#E2E8F0] dark:border-[#1E293B] pt-4">
                    <PulseWidget
                      companyId={company.id}
                      companyName={company.name}
                      compact
                    />
                  </div>

                  {/* Toiminnot */}
                  <div className="flex items-center justify-between gap-3 border-t border-[#E2E8F0] dark:border-[#1E293B] pt-4">
                    <button
                      type="button"
                      onClick={onClose}
                      className="rounded-lg border border-[#E2E8F0] px-3.5 py-2 text-xs font-medium text-[#475569] hover:text-[#0F172A] dark:border-[#1E293B] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] transition-colors"
                    >
                      Sulje
                    </button>
                    <Link
                      href={`/yritys/${company.slug}`}
                      onClick={onClose}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#059669] px-4 py-2 text-xs font-semibold text-white hover:bg-[#047857] dark:bg-[#10B981] dark:text-[#0B1120] dark:hover:bg-[#34D399] transition-colors"
                    >
                      Avaa koko yrityssivu
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  </div>
                </div>
              );
            })()}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
