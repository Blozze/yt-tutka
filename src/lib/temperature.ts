export interface TempStyle {
  hex: string;
  bgClass: string;
  textClass: string;
  borderClass: string;
  glowRgba: string;
  label: string;
  shortLabel: string;
}

/**
 * Palauttaa lämpötilavärit ja statustekstit (0-29° Vihreä, 30-59° Keltainen, 60-79° Oranssi, 80-100° Punainen)
 * sekä erillisen viileän siniharmaan tyylin päättyneille muutosneuvotteluille (`YT päättyneet`).
 */
export function getTempStyle(temp: number, isConcluded = false): TempStyle {
  if (isConcluded) {
    return {
      hex: "#94A3B8",
      bgClass: "bg-slate-500/20",
      textClass: "text-slate-300",
      borderClass: "border-slate-400/50",
      glowRgba: "rgba(148, 163, 184, 0.28)",
      label: "YT päättyneet — neuvottelut saatu päätökseen",
      shortLabel: "YT päättyneet",
    };
  }

  const clamped = Math.max(0, Math.min(100, Math.round(temp)));

  if (clamped >= 80) {
    return {
      hex: "#EF4444",
      bgClass: "bg-[#EF4444]/15",
      textClass: "text-[#EF4444]",
      borderClass: "border-[#EF4444]/40",
      glowRgba: "rgba(239, 68, 68, 0.35)",
      label: "Kriittinen — aktiivisia muutosneuvotteluita",
      shortLabel: "Kriittinen",
    };
  }

  if (clamped >= 60) {
    return {
      hex: "#F97316",
      bgClass: "bg-[#F97316]/15",
      textClass: "text-[#F97316]",
      borderClass: "border-[#F97316]/40",
      glowRgba: "rgba(249, 115, 22, 0.32)",
      label: "Koholla — selkeitä sopeutussignaaleja",
      shortLabel: "Koholla",
    };
  }

  if (clamped >= 30) {
    return {
      hex: "#F59E0B",
      bgClass: "bg-[#F59E0B]/15",
      textClass: "text-[#F59E0B]",
      borderClass: "border-[#F59E0B]/40",
      glowRgba: "rgba(245, 158, 11, 0.28)",
      label: "Tarkkailussa — yksittäisiä säästöpaineita",
      shortLabel: "Tarkkailussa",
    };
  }

  return {
    hex: "#10B981",
    bgClass: "bg-[#10B981]/15",
    textClass: "text-[#10B981]",
    borderClass: "border-[#10B981]/40",
    glowRgba: "rgba(16, 185, 129, 0.25)",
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
