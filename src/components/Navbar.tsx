"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Radio, Search, X, ArrowUpRight, ShieldAlert } from "lucide-react";
import type { CompanyWithMetrics } from "@/types/database";
import { getTempStyle } from "@/lib/temperature";
import { trackEvent } from "@/lib/analytics";
import { ThemeToggle } from "@/components/ThemeToggle";

interface NavbarProps {
  companies: CompanyWithMetrics[];
  isDemoMode?: boolean;
}

export function Navbar({ companies, isDemoMode = false }: NavbarProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const lastLoggedMissRef = useRef<string | null>(null);
  const lastTrackedNoResultsRef = useRef<string | null>(null);

  const normalizedQuery = query.trim().toLowerCase();

  const results = useMemo(() => {
    if (!normalizedQuery) return [];
    const digitsOnly = normalizedQuery.replace(/[^0-9-]/g, "");

    return companies
      .filter((c) => {
        if (c.name.toLowerCase().includes(normalizedQuery)) return true;
        if (c.slug.toLowerCase().includes(normalizedQuery)) return true;
        if (
          digitsOnly.length >= 2 &&
          c.business_id.toLowerCase().includes(digitsOnly)
        ) {
          return true;
        }
        if (c.business_id.toLowerCase().includes(normalizedQuery)) return true;
        if (
          c.aliases.some((alias) =>
            alias.toLowerCase().includes(normalizedQuery)
          )
        ) {
          return true;
        }
        return false;
      })
      .slice(0, 8);
  }, [companies, normalizedQuery]);

  useEffect(() => {
    setActiveIndex(0);
  }, [normalizedQuery]);

  // Hiljainen tyhjien hakujen lokitus (1500 ms debounce aina kun >= 3 merkkiä ja 0 hakutulosta)
  useEffect(() => {
    if (normalizedQuery.length < 3 || results.length > 0) {
      lastLoggedMissRef.current = null;
      return;
    }
    if (lastLoggedMissRef.current === normalizedQuery) return;

    const trimmedQuery = query.trim();
    const timer = setTimeout(() => {
      lastLoggedMissRef.current = normalizedQuery;
      fetch("/api/search-miss", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: trimmedQuery }),
        keepalive: true,
      }).catch(() => {
        // Hiljainen taustalokitus — virheet eivät häiritse käyttäjää
      });
    }, 1500);

    return () => clearTimeout(timer);
  }, [query, normalizedQuery, results.length]);

  // Umami-tapahtuma tyhjille yrityshauille (800 ms debounce, >= 3 merkkiä, 0 tulosta, ei duplikaattia peräkkäin)
  useEffect(() => {
    const cleanedQuery = query
      .replace(/[\u0000-\u001F\u007F]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase()
      .slice(0, 60);

    if (cleanedQuery.length < 3 || results.length > 0) {
      return;
    }
    if (lastTrackedNoResultsRef.current === cleanedQuery) {
      return;
    }

    const timer = setTimeout(() => {
      if (lastTrackedNoResultsRef.current === cleanedQuery) return;
      lastTrackedNoResultsRef.current = cleanedQuery;
      trackEvent("search_no_results", { query: cleanedQuery });
    }, 800);

    return () => clearTimeout(timer);
  }, [query, results.length]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Pikanäppäin "/" avaa haun
  useEffect(() => {
    function handleSlashKey(e: KeyboardEvent) {
      if (
        e.key === "/" &&
        document.activeElement?.tagName !== "INPUT" &&
        document.activeElement?.tagName !== "TEXTAREA"
      ) {
        e.preventDefault();
        inputRef.current?.focus();
        setIsOpen(true);
      }
    }
    window.addEventListener("keydown", handleSlashKey);
    return () => window.removeEventListener("keydown", handleSlashKey);
  }, []);

  function handleKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!isOpen || results.length === 0) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const selected = results[activeIndex];
      if (selected) {
        setIsOpen(false);
        setQuery("");
        router.push(`/yritys/${selected.slug}`);
      }
    } else if (e.key === "Escape") {
      setIsOpen(false);
      inputRef.current?.blur();
    }
  }

  return (
    <header className="sticky top-0 z-40 border-b border-[#E2E8F0] bg-[#FFFFFF]/95 dark:border-[#1E293B] dark:bg-[#0B1120]/90 backdrop-blur-md">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between gap-3 sm:gap-4">
          {/* Logo */}
          <Link
            href="/"
            className="flex items-center gap-2.5 shrink-0 group focus:outline-none"
          >
            <div className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] group-hover:border-[#059669]/50 dark:border-[#1E293B] dark:bg-[#151E32] dark:group-hover:border-[#10B981]/50 transition-colors">
              <Radio className="h-[18px] w-[18px] text-[#059669] dark:text-[#10B981]" />
              <span className="absolute -right-0.5 -top-0.5 flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#059669] dark:bg-[#10B981] opacity-60" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#059669] dark:bg-[#10B981]" />
              </span>
            </div>
            <div className="leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="text-base font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
                  YT-tutka<span className="text-[#059669] dark:text-[#10B981]">.fi</span>
                </span>
                {isDemoMode && (
                  <span
                    title="Supabase-yhteyttä ei ole konfiguroitu — näytetään esimerkkidata"
                    className="hidden sm:inline-flex items-center rounded border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider text-amber-800 dark:border-[#F59E0B]/30 dark:bg-[#F59E0B]/10 dark:text-[#F59E0B]"
                  >
                    Demo
                  </span>
                )}
              </div>
              <p className="hidden sm:block text-[11px] text-[#475569] dark:text-[#94A3B8] tracking-wide">
                Suomen työnantajien YT-lämpömittari
              </p>
            </div>
          </Link>

          {/* Live-hakupalkki */}
          <div ref={containerRef} className="relative flex-1 max-w-xl">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B] dark:text-[#94A3B8]" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setIsOpen(true);
                }}
                onFocus={() => setIsOpen(true)}
                onKeyDown={handleKeyDown}
                placeholder="Hae työnantajaa, aliasta (esim. K-ryhmä) tai Y-tunnusta..."
                aria-label="Hae työnantajaa nimellä, aliaksella tai Y-tunnuksella"
                className="w-full rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] py-2 pl-10 pr-10 text-sm text-[#0F172A] placeholder-[#64748B] transition-colors focus:border-[#0284C7] focus:bg-[#FFFFFF] focus:outline-none focus:ring-1 focus:ring-[#0284C7]/30 dark:border-[#1E293B] dark:bg-[#151E32] dark:text-[#F8FAFC] dark:placeholder-[#94A3B8]/80 dark:focus:border-[#38BDF8]/60 dark:focus:bg-[#151E32] dark:focus:ring-[#38BDF8]/40"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    inputRef.current?.focus();
                  }}
                  aria-label="Tyhjennä haku"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#64748B] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : (
                <kbd className="pointer-events-none hidden sm:inline-flex absolute right-3 top-1/2 -translate-y-1/2 items-center rounded border border-[#E2E8F0] bg-[#FFFFFF] px-1.5 py-0.5 font-mono text-[10px] text-[#64748B] dark:border-[#1E293B] dark:bg-[#0B1120] dark:text-[#94A3B8]">
                  /
                </kbd>
              )}
            </div>

            {/* Hakutulosten pudotusvalikko */}
            {isOpen && normalizedQuery.length > 0 && (
              <div className="absolute left-0 right-0 mt-2 overflow-hidden rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] shadow-xl shadow-slate-900/10 dark:border-[#1E293B] dark:bg-[#151E32] dark:shadow-2xl dark:shadow-black/60">
                {results.length === 0 ? (
                  <div className="px-4 py-6 text-center text-sm text-[#475569] dark:text-[#94A3B8]">
                    Ei hakutuloksia haulla{" "}
                    <span className="text-[#0F172A] dark:text-[#F8FAFC] font-medium">
                      &ldquo;{query}&rdquo;
                    </span>
                    . Kokeile yrityksen nimeä, aliasta tai Y-tunnusta.
                  </div>
                ) : (
                  <ul className="divide-y divide-[#E2E8F0] dark:divide-[#1E293B]/70" role="listbox">
                    {results.map((company, index) => {
                      const style = getTempStyle(
                        company.current_temp,
                        company.is_yt_concluded
                      );
                      const isActive = index === activeIndex;
                      const matchedAlias = company.aliases.find((a) =>
                        a.toLowerCase().includes(normalizedQuery)
                      );

                      return (
                        <li key={company.id} role="option" aria-selected={isActive}>
                          <Link
                            href={`/yritys/${company.slug}`}
                            onClick={() => {
                              setIsOpen(false);
                              setQuery("");
                            }}
                            onMouseEnter={() => setActiveIndex(index)}
                            className={`flex items-center justify-between gap-3 px-4 py-2.5 transition-colors ${
                              isActive
                                ? "bg-[#F1F5F9] dark:bg-[#1E293B]/80"
                                : "hover:bg-[#F8FAFC] dark:hover:bg-[#1E293B]/40"
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="truncate font-medium text-sm text-[#0F172A] dark:text-[#F8FAFC]">
                                  {company.name}
                                </span>
                                <span className="shrink-0 font-mono text-[11px] text-[#64748B] dark:text-[#94A3B8]">
                                  {company.business_id}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 text-xs text-[#475569] dark:text-[#94A3B8] truncate">
                                <span>{company.industry}</span>
                                {matchedAlias && (
                                  <>
                                    <span>·</span>
                                    <span className="text-[#0F172A]/80 dark:text-[#F8FAFC]/80">
                                      alias: {matchedAlias}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums ${style.bgClass} ${style.textClass} ${style.borderClass}`}
                              >
                                {company.current_temp}°
                              </span>
                              <ArrowUpRight className="h-3.5 w-3.5 text-[#64748B] dark:text-[#94A3B8]" />
                            </div>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>

          {/* Oikean reunan pikavalikko + teemavaihtaja */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <nav className="hidden md:flex items-center gap-4 text-xs font-medium text-[#475569] dark:text-[#94A3B8]">
              <Link
                href="/#kuumin-viisikko"
                className="hover:text-[#0F172A] dark:hover:text-[#F8FAFC] transition-colors"
              >
                Tilannekuva
              </Link>
              <Link
                href="/#lampokartta"
                className="hover:text-[#0F172A] dark:hover:text-[#F8FAFC] transition-colors"
              >
                Lämpökartta
              </Link>
              <Link
                href="/#viimeisimmat-signaalit"
                className="hover:text-[#0F172A] dark:hover:text-[#F8FAFC] transition-colors"
              >
                Signaalit
              </Link>
              <Link
                href="/oikaisu"
                className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#FFFFFF] px-2.5 py-1.5 text-[#0F172A] hover:border-[#CBD5E1] dark:border-[#1E293B] dark:bg-[#151E32] dark:text-[#F8FAFC] dark:hover:border-[#334155] transition-colors"
              >
                <ShieldAlert className="h-3.5 w-3.5 text-[#475569] dark:text-[#94A3B8]" />
                Oikaisupyyntö
              </Link>
            </nav>

            <ThemeToggle />
          </div>
        </div>
      </div>
    </header>
  );
}
