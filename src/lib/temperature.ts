export interface TempStyle {
  hex: string;
  darkHex: string;
  cssColor: string;
  bgClass: string;
  textClass: string;
  borderClass: string;
  glowRgba: string;
  label: string;
  shortLabel: string;
}

/**
 * Palauttaa lämpötilavärit ja statustekstit (vaalea Päivä-oletus + alkuperäinen tumma Yö-tila):
 * - 0–39° Vakaa (vihreä)
 * - 40–59° Tarkkailussa (meripihka)
 * - 60–79° Koholla (oranssi)
 * - 80–100° Kriittinen (punainen)
 * sekä erillinen siniharmaa tyyli päättyneille muutosneuvotteluille (`YT päättyneet`).
 */
export function getTempStyle(temp: number, isConcluded = false): TempStyle {
  if (isConcluded) {
    return {
      hex: "#64748B",
      darkHex: "#64748B",
      cssColor: "var(--temp-concluded)",
      bgClass: "bg-[#F1F5F9] dark:bg-slate-500/20",
      textClass: "text-[#475569] dark:text-slate-300",
      borderClass: "border-[#CBD5E1] dark:border-slate-400/50",
      glowRgba: "rgba(100, 116, 139, 0.25)",
      label: "YT päättyneet — neuvottelut saatu päätökseen",
      shortLabel: "YT päättyneet",
    };
  }

  const clamped = Math.max(0, Math.min(100, Math.round(temp)));

  if (clamped >= 80) {
    return {
      hex: "#B91C1C",
      darkHex: "#EF4444",
      cssColor: "var(--temp-red)",
      bgClass: "bg-[#FEF2F2] dark:bg-[#EF4444]/15",
      textClass: "text-[#991B1B] dark:text-[#EF4444]",
      borderClass: "border-[#FECACA] dark:border-[#EF4444]/40",
      glowRgba: "rgba(239, 68, 68, 0.28)",
      label: "Kriittinen — YT-uhka tai neuvottelut käynnissä",
      shortLabel: "Kriittinen",
    };
  }

  if (clamped >= 60) {
    return {
      hex: "#C2410C",
      darkHex: "#F97316",
      cssColor: "var(--temp-orange)",
      bgClass: "bg-[#FFF7ED] dark:bg-[#F97316]/15",
      textClass: "text-[#9A3412] dark:text-[#F97316]",
      borderClass: "border-[#FED7AA] dark:border-[#F97316]/40",
      glowRgba: "rgba(249, 115, 22, 0.26)",
      label: "Koholla — ennakkosignaaleja havaittu",
      shortLabel: "Koholla",
    };
  }

  if (clamped >= 40) {
    return {
      hex: "#A16207",
      darkHex: "#F59E0B",
      cssColor: "var(--temp-yellow)",
      bgClass: "bg-[#FFFBEB] dark:bg-[#F59E0B]/15",
      textClass: "text-[#92400E] dark:text-[#F59E0B]",
      borderClass: "border-[#FDE68A] dark:border-[#F59E0B]/40",
      glowRgba: "rgba(245, 158, 11, 0.24)",
      label: "Tarkkailussa — yksittäisiä säästöpaineita",
      shortLabel: "Tarkkailussa",
    };
  }

  return {
    hex: "#15803D",
    darkHex: "#10B981",
    cssColor: "var(--temp-green)",
    bgClass: "bg-[#ECFDF5] dark:bg-[#10B981]/15",
    textClass: "text-[#065F46] dark:text-[#10B981]",
    borderClass: "border-[#A7F3D0] dark:border-[#10B981]/40",
    glowRgba: "rgba(16, 185, 129, 0.22)",
    label: "Vakaa — ei tuoreita YT-signaaleja",
    shortLabel: "Vakaa",
  };
}

export function formatTempChange(delta: number): string {
  if (delta > 0) return `+${delta}°`;
  if (delta < 0) return `${delta}°`;
  return "0°";
}

export function formatFinnishDate(isoDate: string): string {
  try {
    return new Intl.DateTimeFormat("fi-FI", {
      day: "numeric",
      month: "numeric",
      year: "numeric",
    }).format(new Date(isoDate));
  } catch {
    return isoDate;
  }
}

export function formatFinnishMonth(isoDate: string): string {
  try {
    return new Intl.DateTimeFormat("fi-FI", {
      month: "short",
      year: "2-digit",
    }).format(new Date(isoDate));
  } catch {
    return isoDate;
  }
}
