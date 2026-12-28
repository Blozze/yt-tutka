"use client";

import { useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  BellOff,
  CheckCircle2,
  Loader2,
} from "lucide-react";

interface UnsubscribeCardProps {
  token: string;
  companyName: string;
  companySlug: string;
}

export function UnsubscribeCard({
  token,
  companyName,
  companySlug,
}: UnsubscribeCardProps) {
  const [submitting, setSubmitting] = useState(false);
  const [unsubscribed, setUnsubscribed] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleUnsubscribe() {
    if (submitting || unsubscribed) return;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/alerts/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          data.error ||
            "Ilmoitusten peruuttaminen epäonnistui. Yritä hetken kuluttua uudelleen."
        );
        return;
      }

      setUnsubscribed(true);
    } catch {
      setError("Yhteysvirhe. Yritä hetken kuluttua uudelleen.");
    } finally {
      setSubmitting(false);
    }
  }

  if (unsubscribed) {
    return (
      <div className="space-y-6">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 dark:border-[#10B981]/30 dark:bg-[#10B981]/10 dark:text-[#10B981]">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Ilmoitukset peruutettu</span>
          </div>

          <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
            Seuranta yrityksestä {companyName} on poistettu
          </h1>

          <p className="text-sm leading-relaxed text-[#475569] dark:text-[#94A3B8]">
            Sähköpostiosoitteesi ja tähän työnantajaan liittyvä hälytystilaus on
            poistettu pysyvästi tietokannasta. Et saa enää ilmoituksia tästä
            työnantajasta.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <Link
            href={`/yritys/${companySlug}`}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2.5 text-sm font-semibold text-[#FFFFFF] hover:bg-slate-800 dark:bg-[#10B981] dark:text-[#0B1120] dark:hover:bg-[#34D399] transition-colors"
          >
            <span>Takaisin yrityssivulle</span>
            <ArrowRight className="h-4 w-4" />
          </Link>

          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-2.5 text-sm font-medium text-[#0F172A] hover:bg-[#F1F5F9] dark:border-[#1E293B] dark:bg-[#0B1120] dark:text-[#F8FAFC] dark:hover:border-[#334155] transition-colors"
          >
            Etusivulle
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#475569] dark:text-[#94A3B8]">
          <BellOff className="h-4 w-4 text-rose-600 dark:text-[#EF4444]" />
          <span>Sähköposti-ilmoitusten peruutus</span>
        </div>

        <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
          Peruuta ilmoitukset: {companyName}
        </h1>

        <p className="text-sm leading-relaxed text-[#475569] dark:text-[#94A3B8]">
          Olet perumassa työnantajaa{" "}
          <span className="font-medium text-[#0F172A] dark:text-[#F8FAFC]">
            {companyName}
          </span>{" "}
          koskevat sähköpostihälytykset. Vahvista peruutus painamalla alla
          olevaa painiketta — samalla sähköpostiosoitteesi poistetaan pysyvästi
          tämän seurannan osalta.
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 dark:border-[#EF4444]/40 dark:bg-[#EF4444]/10 dark:text-[#EF4444]">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <button
          type="button"
          onClick={handleUnsubscribe}
          disabled={submitting}
          className="inline-flex items-center gap-2 rounded-lg bg-rose-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-rose-700 dark:bg-[#EF4444] dark:text-[#0B1120] dark:hover:bg-[#F87171] transition-colors disabled:opacity-60"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Peruutetaan...</span>
            </>
          ) : (
            <>
              <BellOff className="h-4 w-4" />
              <span>Peruuta ilmoitukset</span>
            </>
          )}
        </button>

        <Link
          href={`/yritys/${companySlug}`}
          className="inline-flex items-center gap-2 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-2.5 text-sm font-medium text-[#0F172A] hover:bg-[#F1F5F9] dark:border-[#1E293B] dark:bg-[#0B1120] dark:text-[#F8FAFC] dark:hover:border-[#334155] transition-colors"
        >
          Säilytä seuranta
        </Link>
      </div>
    </div>
  );
}
