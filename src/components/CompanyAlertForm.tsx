"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertCircle, Bell, CheckCircle2, Loader2 } from "lucide-react";
import { trackEvent } from "@/lib/analytics";

interface CompanyAlertFormProps {
  companySlug: string;
  companyName: string;
}

export function CompanyAlertForm({
  companySlug,
  companyName,
}: CompanyAlertFormProps) {
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<{
    type: "success" | "info" | "error";
    text: string;
  } | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setStatus({
        type: "error",
        text: "Syötä sähköpostiosoitteesi.",
      });
      return;
    }

    setSubmitting(true);
    setStatus(null);

    try {
      const res = await fetch("/api/alerts/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmedEmail,
          companySlug,
          website,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setStatus({
          type: "error",
          text:
            data.error ||
            "Tilauksen lähettäminen epäonnistui. Yritä hetken kuluttua uudelleen.",
        });
        return;
      }

      trackEvent("alert_signup", { company: companySlug });

      setStatus({
        type: data.alreadyVerified ? "info" : "success",
        text:
          data.message ||
          "Lähetimme vahvistuslinkin sähköpostiisi. Tarkista postilaatikkosi.",
      });
      setEmail("");
      setWebsite("");
    } catch {
      setStatus({
        type: "error",
        text: "Yhteysvirhe. Yritä hetken kuluttua uudelleen.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32] p-5 space-y-3.5 shadow-sm dark:shadow-none">
      <div className="space-y-1">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-emerald-200 bg-emerald-50 text-[#059669] dark:border-[#10B981]/30 dark:bg-[#10B981]/10 dark:text-[#10B981]">
            <Bell className="h-3.5 w-3.5" />
          </span>
          <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
            Seuraa työnantajaa
          </h3>
        </div>
        <p className="text-xs leading-relaxed text-[#475569] dark:text-[#94A3B8]">
          Saat sähköpostiin ilmoituksen, jos yrityksestä ({companyName})
          havaitaan uusi muutosneuvottelu- tai riskisignaali.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-2.5" noValidate>
        {/* Piilotettu honeypot-kenttä boteille */}
        <div
          aria-hidden="true"
          className="absolute left-[-9999px] top-auto h-0 w-0 overflow-hidden opacity-0 pointer-events-none"
        >
          <label htmlFor={`alert-website-${companySlug}`}>Verkkosivu</label>
          <input
            id={`alert-website-${companySlug}`}
            name="website"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={website}
            onChange={(e) => setWebsite(e.target.value)}
          />
        </div>

        <div className="flex flex-col sm:flex-row lg:flex-col xl:flex-row gap-2">
          <label htmlFor={`alert-email-${companySlug}`} className="sr-only">
            Sähköpostiosoite
          </label>
          <input
            id={`alert-email-${companySlug}`}
            name="email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="nimi@esimerkki.fi"
            disabled={submitting}
            className="min-w-0 flex-1 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-2 text-xs text-[#0F172A] placeholder-[#64748B] focus:border-slate-500 focus:bg-[#FFFFFF] focus:outline-none dark:border-[#1E293B] dark:bg-[#0B1120] dark:text-[#F8FAFC] dark:placeholder-[#94A3B8]/60 dark:focus:border-[#10B981]/60 disabled:opacity-60"
          />

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#0F172A] px-3.5 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-slate-800 dark:bg-[#10B981] dark:text-[#0B1120] dark:hover:bg-[#34D399] transition-colors disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Lähetetään...</span>
              </>
            ) : (
              <span>Tilaa ilmoitus</span>
            )}
          </button>
        </div>

        {status && (
          <div
            role="status"
            className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs leading-snug ${
              status.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-[#10B981]/30 dark:bg-[#10B981]/10 dark:text-[#10B981]"
                : status.type === "info"
                  ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-[#F59E0B]/30 dark:bg-[#F59E0B]/10 dark:text-[#F59E0B]"
                  : "border-rose-200 bg-rose-50 text-rose-800 dark:border-[#EF4444]/30 dark:bg-[#EF4444]/10 dark:text-[#EF4444]"
            }`}
          >
            {status.type === "error" ? (
              <AlertCircle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
            )}
            <span>{status.text}</span>
          </div>
        )}
      </form>

      <p className="text-[11px] leading-relaxed text-[#64748B] dark:text-[#94A3B8]">
        Ei käyttäjätilejä. Voit perua seurannan yhdellä klikkauksella.{" "}
        <Link
          href="/tietosuoja"
          className="underline decoration-[#CBD5E1] underline-offset-2 hover:text-[#0F172A] dark:decoration-[#334155] dark:hover:text-[#F8FAFC] transition-colors"
        >
          Tietosuoja
        </Link>
      </p>
    </div>
  );
}
