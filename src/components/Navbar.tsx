"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Radio, Search, X, ArrowUpRight, ShieldAlert } from "lucide-react";
import type { CompanyWithMetrics } from "@/types/database";
import { getTempStyle } from "@/lib/temperature";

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
    <header className="sticky top-0 z-40 border-b border-[#1E293B] bg-[#0B1120]/90 backdrop-blur-md">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between gap-4">
          {/* Logo */}
          <Link
            href="/"
            className="flex items-center gap-2.5 shrink-0 group focus:outline-none"
          >
            <div className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-[#1E293B] bg-[#151E32] group-hover:border-[#10B981]/50 transition-colors">
              <Radio className="h-[18px] w-[18px] text-[#10B981]" />
              <span className="absolute -right-0.5 -top-0.5 flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#10B981] opacity-60" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#10B981]" />
              </span>
            </div>
            <div className="leading-tight">
              <div className="flex items-center gap-1.5">
                <span className="text-base font-semibold tracking-tight text-[#F8FAFC]">
                  YT-tutka<span className="text-[#10B981]">.fi</span>
                </span>
                {isDemoMode && (
                  <span
                    title="Supabase-yhteyttä ei ole konfiguroitu — näytetään esimerkkidata"
                    className="hidden sm:inline-flex items-center rounded border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-1.5 py-0.5 text-[10px] font-mono uppercase tracking-wider text-[#F59E0B]"
                  >
                    Demo
                  </span>
                )}
              </div>
              <p className="hidden sm:block text-[11px] text-[#94A3B8] tracking-wide">
                Suomen työnantajien YT-lämpömittari
              </p>
            </div>
          </Link>

          {/* Live-hakupalkki */}
          <div ref={containerRef} className="relative flex-1 max-w-xl">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" />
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
                className="w-full rounded-lg border border-[#1E293B] bg-[#151E32] py-2 pl-10 pr-10 text-sm text-[#F8FAFC] placeholder-[#94A3B8]/80 transition-colors focus:border-[#38BDF8]/60 focus:outline-none focus:ring-1 focus:ring-[#38BDF8]/40"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => {
                    setQuery("");
                    inputRef.current?.focus();
                  }}
                  aria-label="Tyhjennä haku"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#94A3B8] hover:text-[#F8FAFC]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : (
                <kbd className="pointer-events-none hidden sm:inline-flex absolute right-3 top-1/2 -translate-y-1/2 items-center rounded border border-[#1E293B] bg-[#0B1120] px-1.5 py-0.5 font-mono text-[10px] text-[#94A3B8]">
                  /
                </kbd>
              )}
            </div>

            {/* Hakutulosten pudotusvalikko */}
            {isOpen && normalizedQuery.length > 0 && (
              <div className="absolute left-0 right-0 mt-2 overflow-hidden rounded-xl border border-[#1E293B] bg-[#151E32] shadow-2xl shadow-black/60">
                {results.length === 0 ? (
                  <div className="px-4 py-6 text-center text-sm text-[#94A3B8]">
                    Ei hakutuloksia haulla{" "}
                    <span className="text-[#F8FAFC] font-medium">
                      &ldquo;{query}&rdquo;
                    </span>
                    . Kokeile yrityksen nimeä, aliasta tai Y-tunnusta.
                  </div>
                ) : (
                  <ul className="divide-y divide-[#1E293B]/70" role="listbox">
                    {results.map((company, index) => {
                      const style = getTempStyle(company.current_temp);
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
                              isActive ? "bg-[#1E293B]/80" : "hover:bg-[#1E293B]/40"
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-2">
                                <span className="truncate font-medium text-sm text-[#F8FAFC]">
                                  {company.name}
                                </span>
                                <span className="shrink-0 font-mono text-[11px] text-[#94A3B8]">
                                  {company.business_id}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 text-xs text-[#94A3B8] truncate">
                                <span>{company.industry}</span>
                                {matchedAlias && (
                                  <>
                                    <span>·</span>
                                    <span className="text-[#F8FAFC]/80">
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
                              <ArrowUpRight className="h-3.5 w-3.5 text-[#94A3B8]" />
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

          {/* Oikean reunan pikavalikko */}
          <nav className="hidden md:flex items-center gap-4 text-xs font-medium text-[#94A3B8]">
            <Link
              href="/#kuumin-viisikko"
              className="hover:text-[#F8FAFC] transition-colors"
            >
              Tutka
            </Link>
            <Link
              href="/#lampokartta"
              className="hover:text-[#F8FAFC] transition-colors"
            >
              Lämpökartta
            </Link>
            <Link
              href="/#viimeisimmat-signaalit"
              className="hover:text-[#F8FAFC] transition-colors"
            >
              Signaalit
            </Link>
            <Link
              href="/oikaisu"
              className="inline-flex items-center gap-1.5 rounded-md border border-[#1E293B] bg-[#151E32] px-2.5 py-1.5 text-[#F8FAFC] hover:border-[#334155] transition-colors"
            >
              <ShieldAlert className="h-3.5 w-3.5 text-[#94A3B8]" />
              Oikaisupyyntö
            </Link>
          </nav>
        </div>
      </div>
    </header>
  );
}
