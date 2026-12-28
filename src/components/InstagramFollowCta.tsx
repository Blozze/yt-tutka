"use client";

import { ArrowUpRight } from "lucide-react";
import { trackEvent } from "@/lib/analytics";

const INSTAGRAM_URL = "https://www.instagram.com/yt.tutka/";

interface InstagramFollowCtaProps {
  variant?: "default" | "compact";
  location?: string;
  className?: string;
}

function InstagramIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <rect width="20" height="20" x="2" y="2" rx="5" ry="5" />
      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
      <line x1="17.5" x2="17.51" y1="6.5" y2="6.5" />
    </svg>
  );
}

export function InstagramFollowCta({
  variant = "default",
  location,
  className = "",
}: InstagramFollowCtaProps) {
  const resolvedLocation =
    location ?? (variant === "compact" ? "footer" : "company_page");

  function handleInstagramClick() {
    trackEvent("ig_cta_click", { location: resolvedLocation });
  }

  if (variant === "compact") {
    return (
      <div
        className={`flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-[#CBD5E1] bg-[#F8FAFC] dark:border-[#26334D] dark:bg-[#151E32]/85 px-4 py-3 ${className}`}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-white shadow-sm">
            <InstagramIcon className="h-4 w-4" />
          </span>
          <p className="text-xs leading-snug text-[#334155] dark:text-[#CBD5E1]">
            <span className="font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
              Haluatko YT-hälytykset heti syötteeseen?
            </span>{" "}
            <span className="text-[#475569] dark:text-[#94A3B8]">
              Seuraa @yt.tutka Instagramissa – näet tuoreimmat
              muutosneuvottelut ja tulosvaroitukset suoraan virrassasi.
            </span>
          </p>
        </div>

        <a
          href={INSTAGRAM_URL}
          target="_blank"
          rel="noopener noreferrer"
          onClick={handleInstagramClick}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[#0F172A] bg-[#0F172A] px-3.5 py-1.5 text-xs font-semibold text-[#F8FAFC] hover:bg-[#1E293B] dark:border-[#38BDF8]/40 dark:bg-[#0B1120] dark:text-[#F8FAFC] dark:hover:border-[#DD2A7B]/70 dark:hover:bg-[#1E293B] transition-colors"
        >
          <InstagramIcon className="h-3.5 w-3.5 text-[#F472B6]" />
          <span>Seuraa @yt.tutka</span>
          <ArrowUpRight className="h-3.5 w-3.5 opacity-80" />
        </a>
      </div>
    );
  }

  return (
    <section
      aria-label="Seuraa @yt.tutka Instagramissa"
      className={`rounded-2xl border border-[#CBD5E1] bg-[#FFFFFF] dark:border-[#26334D] dark:bg-[#151E32] p-5 sm:p-6 shadow-sm dark:shadow-none ${className}`}
    >
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-tr from-[#F58529] via-[#DD2A7B] to-[#8134AF] text-white shadow-sm">
            <InstagramIcon className="h-5 w-5" />
          </span>
          <div className="space-y-1">
            <h2 className="text-sm sm:text-base font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
              Haluatko YT-hälytykset heti syötteeseen?
            </h2>
            <p className="text-xs sm:text-sm leading-relaxed text-[#475569] dark:text-[#CBD5E1] max-w-2xl">
              Seuraa @yt.tutka Instagramissa – näet tuoreimmat
              muutosneuvottelut ja tulosvaroitukset suoraan virrassasi.
            </p>
          </div>
        </div>

        <a
          href={INSTAGRAM_URL}
          target="_blank"
          rel="noopener noreferrer"
          onClick={handleInstagramClick}
          className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-[#0F172A] bg-[#0F172A] px-4 py-2.5 text-xs sm:text-sm font-semibold text-[#F8FAFC] hover:bg-[#1E293B] dark:border-[#DD2A7B]/55 dark:bg-[#0B1120] dark:text-[#F8FAFC] dark:hover:border-[#DD2A7B] dark:hover:bg-[#1E293B] transition-colors"
        >
          <InstagramIcon className="h-4 w-4 text-[#F472B6]" />
          <span>Seuraa @yt.tutka</span>
          <ArrowUpRight className="h-4 w-4 opacity-85" />
        </a>
      </div>
    </section>
  );
}
