"use client";

import { useState } from "react";
import { CheckCircle2, Send } from "lucide-react";

export function CorrectionForm() {
  const [companyName, setCompanyName] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [signalUrl, setSignalUrl] = useState("");
  const [message, setMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setStatus(null);

    try {
      const res = await fetch("/api/corrections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company_name: companyName.trim(),
          contact_email: contactEmail.trim(),
          signal_url: signalUrl.trim() || null,
          message: message.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setStatus({
          type: "error",
          text: data.error || "Oikaisupyynnön lähettäminen epäonnistui.",
        });
        return;
      }

      setStatus({
        type: "success",
        text: "Kiitos! Oikaisupyyntösi on vastaanotettu ja siirtyy toimitukselliseen tarkistukseen.",
      });
      setCompanyName("");
      setContactEmail("");
      setSignalUrl("");
      setMessage("");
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
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label
            htmlFor="company_name"
            className="block text-xs font-medium text-[#0F172A] dark:text-[#F8FAFC]"
          >
            Yrityksen nimi *
          </label>
          <input
            id="company_name"
            type="text"
            required
            value={companyName}
            onChange={(e) => setCompanyName(e.target.value)}
            placeholder="Esim. Esimerkki Oyj"
            className="w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-[#0F172A] placeholder-[#64748B] focus:border-slate-500 focus:bg-[#FFFFFF] focus:outline-none dark:border-[#1E293B] dark:bg-[#0B1120] dark:text-[#F8FAFC] dark:placeholder-[#94A3B8]/60 dark:focus:border-[#38BDF8]/60"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="contact_email"
            className="block text-xs font-medium text-[#0F172A] dark:text-[#F8FAFC]"
          >
            Yhteyshenkilön sähköposti *
          </label>
          <input
            id="contact_email"
            type="email"
            required
            value={contactEmail}
            onChange={(e) => setContactEmail(e.target.value)}
            placeholder="nimi@yritys.fi"
            className="w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-3.5 py-2.5 text-sm text-[#0F172A] placeholder-[#64748B] focus:border-slate-500 focus:bg-[#FFFFFF] focus:outline-none dark:border-[#1E293B] dark:bg-[#0B1120] dark:text-[#F8FAFC] dark:placeholder-[#94A3B8]/60 dark:focus:border-[#38BDF8]/60"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="signal_url"
          className="block text-xs font-medium text-[#F8FAFC]"
        >
          Linkki kyseiseen uutiseen tai yrityssivuun (valinnainen)
        </label>
        <input
          id="signal_url"
          type="url"
          value={signalUrl}
          onChange={(e) => setSignalUrl(e.target.value)}
          placeholder="https://yt-tutka.fi/yritys/..."
          className="w-full rounded-lg border border-[#1E293B] bg-[#0B1120] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/60 focus:border-[#38BDF8]/60 focus:outline-none"
        />
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="message"
          className="block text-xs font-medium text-[#F8FAFC]"
        >
          Kuvaus oikaisupyynnöstä ja lähdeviite *
        </label>
        <textarea
          id="message"
          required
          rows={5}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Kuvaile lyhyesti mikä tieto on virheellinen ja mihin viralliseen lähteeseen korjaus perustuu..."
          className="w-full rounded-lg border border-[#1E293B] bg-[#0B1120] px-3.5 py-2.5 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/60 focus:border-[#38BDF8]/60 focus:outline-none"
        />
      </div>

      {status && (
        <div
          className={`flex items-start gap-2.5 rounded-lg border p-3.5 text-xs ${
            status.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-[#10B981]/40 dark:bg-[#10B981]/10 dark:text-[#10B981]"
              : "border-rose-200 bg-rose-50 text-rose-800 dark:border-[#EF4444]/40 dark:bg-[#EF4444]/10 dark:text-[#EF4444]"
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <span>{status.text}</span>
        </div>
      )}

      <div className="pt-2">
        <button
          type="submit"
          disabled={submitting}
          className="inline-flex items-center gap-2 rounded-lg bg-[#0F172A] px-5 py-2.5 text-sm font-semibold text-[#FFFFFF] hover:bg-slate-800 dark:bg-[#10B981] dark:text-[#0B1120] dark:hover:bg-[#34D399] transition-colors disabled:opacity-60"
        >
          <Send className="h-4 w-4" />
          {submitting ? "Lähetetään..." : "Lähetä oikaisupyyntö"}
        </button>
      </div>
    </form>
  );
}
