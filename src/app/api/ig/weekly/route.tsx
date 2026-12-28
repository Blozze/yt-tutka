import { ImageResponse } from "next/og";
import { NextResponse } from "next/server";
import { cleanTextForCaption } from "@/lib/instagram-caption";
import { getTempStyle } from "@/lib/temperature";
import type { SignalEventType } from "@/types/database";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CARD_WIDTH = 1080;
const CARD_HEIGHT = 1350;

type FontConfig = {
  name: string;
  data: ArrayBuffer;
  weight: 400 | 600 | 700 | 800;
  style: "normal";
};

let cachedFonts: FontConfig[] | null = null;

async function fetchFontBuffer(url: string): Promise<ArrayBuffer | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3_500);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      cache: "force-cache",
    });
    if (!res.ok) return null;
    return await res.arrayBuffer();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function loadInterFonts(): Promise<FontConfig[] | undefined> {
  if (cachedFonts) return cachedFonts;

  const [regular, semibold, bold, extrabold] = await Promise.all([
    fetchFontBuffer(
      "https://cdn.jsdelivr.net/npm/@fontsource/inter@5.1.1/files/inter-latin-400-normal.woff"
    ),
    fetchFontBuffer(
      "https://cdn.jsdelivr.net/npm/@fontsource/inter@5.1.1/files/inter-latin-600-normal.woff"
    ),
    fetchFontBuffer(
      "https://cdn.jsdelivr.net/npm/@fontsource/inter@5.1.1/files/inter-latin-700-normal.woff"
    ),
    fetchFontBuffer(
      "https://cdn.jsdelivr.net/npm/@fontsource/inter@5.1.1/files/inter-latin-800-normal.woff"
    ),
  ]);

  const fonts: FontConfig[] = [];
  if (regular) {
    fonts.push({ name: "Inter", data: regular, weight: 400, style: "normal" });
  }
  if (semibold) {
    fonts.push({ name: "Inter", data: semibold, weight: 600, style: "normal" });
  }
  if (bold) {
    fonts.push({ name: "Inter", data: bold, weight: 700, style: "normal" });
  }
  if (extrabold) {
    fonts.push({ name: "Inter", data: extrabold, weight: 800, style: "normal" });
  }

  if (fonts.length === 0) return undefined;
  cachedFonts = fonts;
  return fonts;
}

/**
 * Varmistaa, että kuvakorttiin piirrettävä teksti sisältää vain
 * Inter Latin -fontin tukemia merkkejä (estää puuttuvat glyfit).
 */
function sanitizeCardText(raw: string): string {
  return cleanTextForCaption(raw)
    .replace(/≥/g, ">=")
    .replace(/≤/g, "<=")
    .replace(/→/g, "->")
    .replace(/←/g, "<-")
    .replace(
      /[^\x20-\x7E\xA0-\xFF\u2013\u2014\u2018\u2019\u201C\u201D\u2022\u2026\u20AC]/g,
      ""
    )
    .replace(/\s+/g, " ")
    .trim();
}

function truncateClean(text: string, maxChars: number): string {
  const normalized = sanitizeCardText(text);
  if (normalized.length <= maxChars) return normalized;
  const sliced = normalized.slice(0, maxChars - 1);
  const lastSpace = sliced.lastIndexOf(" ");
  const cut = lastSpace > maxChars * 0.6 ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.replace(/[.,;:!?-]+$/, "")}…`;
}

function getCompanyFontSize(name: string): number {
  const len = name.length;
  if (len <= 14) return 84;
  if (len <= 24) return 66;
  if (len <= 34) return 52;
  return 44;
}

function getIndustryStatFontSize(industry: string): number {
  const len = industry.length;
  if (len <= 18) return 46;
  if (len <= 26) return 38;
  return 32;
}

function getStatusDescription(temp: number, isConcluded: boolean): string {
  if (isConcluded) return "Neuvottelut saatu päätökseen";
  if (temp >= 80) return "YT-uhka tai neuvottelut käynnissä";
  if (temp >= 60) return "Ennakkosignaaleja havaittu";
  if (temp >= 40) return "Yksittäisiä säästöpaineita";
  return "Ei tuoreita YT-signaaleja";
}

type RecapMode = "weekly" | "monthly";

const FINNISH_MONTH_GENITIVES = [
  "Tammikuun",
  "Helmikuun",
  "Maaliskuun",
  "Huhtikuun",
  "Toukokuun",
  "Kesäkuun",
  "Heinäkuun",
  "Elokuun",
  "Syyskuun",
  "Lokakuun",
  "Marraskuun",
  "Joulukuun",
] as const;

function parseRecapMode(raw: string | null): RecapMode {
  return raw?.trim().toLowerCase() === "monthly" ? "monthly" : "weekly";
}

function getHelsinkiDateParts(now = new Date()): {
  year: number;
  month: number;
  day: number;
  monthGenitive: string;
} {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Helsinki",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = Number(
    parts.find((p) => p.type === "year")?.value ?? now.getUTCFullYear()
  );
  const month = Number(
    parts.find((p) => p.type === "month")?.value ?? now.getUTCMonth() + 1
  );
  const day = Number(
    parts.find((p) => p.type === "day")?.value ?? now.getUTCDate()
  );
  const monthGenitive =
    FINNISH_MONTH_GENITIVES[Math.max(0, Math.min(11, month - 1))] ?? "Kuukauden";

  return { year, month, day, monthGenitive };
}

function getCurrentIsoWeekNumber(): number {
  const now = new Date();
  const d = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  );
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

function getDefaultDateRange(days = 7): string {
  const { year, month, day } = getHelsinkiDateParts();
  const end = new Date(Date.UTC(year, month - 1, day));
  const spanDays = Math.max(1, days) - 1;
  const start = new Date(end.getTime() - spanDays * 24 * 60 * 60 * 1000);
  const fmt = (d: Date) => `${d.getUTCDate()}.${d.getUTCMonth() + 1}.`;
  return `${fmt(start)}–${fmt(end)}`;
}

function parseIntParam(
  raw: string | null,
  fallback: number,
  min = 0,
  max = 9999
): number {
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function normalizeRank(raw: string | null): string {
  const cleaned = sanitizeCardText(raw || "");
  if (!cleaned) return "#1";
  return cleaned.startsWith("#") ? cleaned : `#${cleaned}`;
}

function RadarLogo({ accentColor }: { accentColor: string }) {
  return (
    <div
      style={{
        width: "52px",
        height: "52px",
        borderRadius: "13px",
        backgroundColor: "#0B1120",
        border: "1px solid #1E293B",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      <svg width="32" height="32" viewBox="0 0 64 64" fill="none">
        <circle cx="32" cy="32" r="22" stroke="#334155" strokeWidth="2.5" />
        <circle cx="32" cy="32" r="13" stroke="#334155" strokeWidth="2" />
        <circle cx="32" cy="32" r="5" stroke="#10B981" strokeWidth="2" />
        <path
          d="M32 32 L48 16"
          stroke="#10B981"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <circle cx="43" cy="21" r="4.5" fill={accentColor} />
      </svg>
    </div>
  );
}

function BrandHeader({
  accentColor,
  rightBadge,
}: {
  accentColor: string;
  rightBadge: string;
}) {
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: "20px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "16px",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "14px",
          }}
        >
          <RadarLogo accentColor={accentColor} />
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "3px",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                fontSize: "28px",
                fontWeight: 700,
                letterSpacing: "-0.02em",
                color: "#F8FAFC",
                lineHeight: 1.1,
              }}
            >
              <span>YT-tutka</span>
              <span style={{ color: "#10B981" }}>.fi</span>
            </div>
            <span
              style={{
                fontSize: "18px",
                fontWeight: 400,
                color: "#94A3B8",
                lineHeight: 1.2,
              }}
            >
              Suomen työnantajien YT-lämpömittari
            </span>
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            backgroundColor: "#151E32",
            border: "1px solid #334155",
            borderRadius: "9999px",
            padding: "10px 20px",
            fontSize: "18px",
            fontWeight: 600,
            color: "#E2E8F0",
            flexShrink: 0,
          }}
        >
          {rightBadge}
        </div>
      </div>

      <div
        style={{
          width: "100%",
          height: "1px",
          backgroundColor: "#1E293B",
          display: "flex",
        }}
      />
    </div>
  );
}

function renderCoverSlide(params: URLSearchParams, fonts?: FontConfig[]) {
  const mode = parseRecapMode(params.get("mode"));
  const days = parseIntParam(
    params.get("days"),
    mode === "monthly" ? 30 : 7,
    1,
    90
  );
  const { year, monthGenitive } = getHelsinkiDateParts();
  const week =
    sanitizeCardText(params.get("week") || "") ||
    String(getCurrentIsoWeekNumber());
  const dateRange =
    sanitizeCardText(params.get("dateRange") || "") ||
    getDefaultDateRange(days);

  const defaultBadge =
    mode === "monthly"
      ? `${monthGenitive.toUpperCase()} YT-KATSAUS • ${year}`
      : `VIIKON YT-KATSAUS • VK ${week}`;
  const coverBadge =
    sanitizeCardText(params.get("badge") || "") || defaultBadge;

  const defaultTitle =
    mode === "monthly"
      ? "Kuukauden seuratuimmat työnantajat"
      : "Viikon seuratuimmat työnantajat";
  const coverTitle =
    truncateClean(params.get("title") || "", 60) || defaultTitle;

  const periodSubtitle =
    sanitizeCardText(params.get("periodLabel") || "") ||
    `Seurantajakso ${dateRange}`;

  const activeCount = parseIntParam(
    params.get("activeCount") ?? params.get("companies"),
    5,
    0,
    999
  );
  const criticalCount = parseIntParam(
    params.get("criticalCount") ?? params.get("critical"),
    0,
    0,
    999
  );
  const topIndustry =
    truncateClean(
      params.get("topIndustry") ??
        params.get("industry") ??
        params.get("sector") ??
        "Teollisuus",
      32
    ) || "Teollisuus";
  const topCount = parseIntParam(
    params.get("count"),
    Math.max(2, Math.min(5, activeCount || 5)),
    1,
    10
  );

  const accentColor = criticalCount > 0 ? "#EF4444" : "#F97316";
  const industryFontSize = getIndustryStatFontSize(topIndustry);

  return (
    <div
      style={{
        width: `${CARD_WIDTH}px`,
        height: `${CARD_HEIGHT}px`,
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: "#0F172A",
        backgroundImage:
          "radial-gradient(circle at 82% 16%, rgba(239, 68, 68, 0.16), transparent 48%), radial-gradient(circle at 18% 84%, rgba(16, 185, 129, 0.12), transparent 48%)",
        color: "#F8FAFC",
        fontFamily: fonts ? "Inter, sans-serif" : "sans-serif",
        padding: "64px 96px",
        position: "relative",
      }}
    >
      {/* Yläreunan ohut korostuspalkki */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: "8px",
          display: "flex",
          backgroundImage: `linear-gradient(90deg, ${accentColor} 0%, #10B981 100%)`,
        }}
      />

      <BrandHeader accentColor={accentColor} rightBadge={dateRange} />

      {/* KESKIOSA: Rajautuu siististi Instagramin profiiliruudukkoon */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: "32px",
          flexGrow: 1,
          paddingTop: "12px",
          paddingBottom: "12px",
        }}
      >
        {/* Ylämerkki */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "12px",
              backgroundColor: "rgba(16, 185, 129, 0.14)",
              border: "1px solid rgba(16, 185, 129, 0.42)",
              borderRadius: "9999px",
              padding: "12px 26px",
            }}
          >
            <div
              style={{
                width: "11px",
                height: "11px",
                borderRadius: "9999px",
                backgroundColor: "#10B981",
                display: "flex",
              }}
            />
            <span
              style={{
                fontSize: "20px",
                fontWeight: 700,
                letterSpacing: "0.08em",
                color: "#34D399",
              }}
            >
              {coverBadge}
            </span>
          </div>
        </div>

        {/* Pääotsikko + päivämääräväli */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: "14px",
            textAlign: "center",
          }}
        >
          <div
            style={{
              display: "flex",
              justifyContent: "center",
              textAlign: "center",
              fontSize: "74px",
              fontWeight: 800,
              lineHeight: 1.06,
              letterSpacing: "-0.03em",
              color: "#FFFFFF",
            }}
          >
            {coverTitle}
          </div>
          <span
            style={{
              fontSize: "26px",
              fontWeight: 600,
              color: "#94A3B8",
            }}
          >
            {periodSubtitle}
          </span>
        </div>

        {/* 3 isoa numerokorttia (2 ylhäällä + 1 leveä alhaalla) */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "20px",
            marginTop: "6px",
          }}
        >
          <div
            style={{
              display: "flex",
              gap: "20px",
              width: "100%",
            }}
          >
            {/* Kortti 1: Aktiiviset yritykset */}
            <div
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: "12px",
                backgroundColor: "#151E32",
                border: "1px solid #1E293B",
                borderRadius: "24px",
                padding: "30px 32px",
                position: "relative",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  right: 0,
                  height: "5px",
                  backgroundColor: "#38BDF8",
                  display: "flex",
                }}
              />
              <span
                style={{
                  fontSize: "17px",
                  fontWeight: 700,
                  letterSpacing: "0.09em",
                  color: "#94A3B8",
                }}
              >
                AKTIIVISIA YRITYKSIÄ
              </span>
              <span
                style={{
                  fontSize: "88px",
                  fontWeight: 800,
                  lineHeight: 0.96,
                  letterSpacing: "-0.04em",
                  color: "#F8FAFC",
                }}
              >
                {String(activeCount)}
              </span>
              <span
                style={{
                  fontSize: "20px",
                  fontWeight: 400,
                  color: "#CBD5E1",
                }}
              >
                {`yritystä viime ${days} pv`}
              </span>
            </div>

            {/* Kortti 2: Kriittiset signaalit (80°+) */}
            <div
              style={{
                flex: 1,
                display: "flex",
                flexDirection: "column",
                justifyContent: "space-between",
                gap: "12px",
                backgroundColor: "#151E32",
                border: "1px solid #1E293B",
                borderRadius: "24px",
                padding: "30px 32px",
                position: "relative",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  right: 0,
                  height: "5px",
                  backgroundColor: accentColor,
                  display: "flex",
                }}
              />
              <span
                style={{
                  fontSize: "17px",
                  fontWeight: 700,
                  letterSpacing: "0.09em",
                  color: "#94A3B8",
                }}
              >
                KRIITTISIÄ (80°+)
              </span>
              <span
                style={{
                  fontSize: "88px",
                  fontWeight: 800,
                  lineHeight: 0.96,
                  letterSpacing: "-0.04em",
                  color: criticalCount > 0 ? "#EF4444" : "#F97316",
                }}
              >
                {String(criticalCount)}
              </span>
              <span
                style={{
                  fontSize: "20px",
                  fontWeight: 400,
                  color: "#CBD5E1",
                }}
              >
                korkean riskin havaintoa
              </span>
            </div>
          </div>

          {/* Kortti 3: Vilkkain toimiala */}
          <div
            style={{
              width: "100%",
              display: "flex",
              flexDirection: "column",
              gap: "10px",
              backgroundColor: "#151E32",
              border: "1px solid #1E293B",
              borderRadius: "24px",
              padding: "28px 34px",
              position: "relative",
              overflow: "hidden",
            }}
          >
            <div
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 0,
                height: "5px",
                backgroundColor: "#10B981",
                display: "flex",
              }}
            />
            <span
              style={{
                fontSize: "17px",
                fontWeight: 700,
                letterSpacing: "0.09em",
                color: "#94A3B8",
              }}
            >
              VILKKAIN TOIMIALA
            </span>
            <span
              style={{
                fontSize: `${industryFontSize}px`,
                fontWeight: 800,
                lineHeight: 1.12,
                letterSpacing: "-0.02em",
                color: "#10B981",
              }}
            >
              {topIndustry}
            </span>
          </div>
        </div>
      </div>

      {/* ALATUNNISTE: Pyyhkäisykehote */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "18px",
        }}
      >
        <div
          style={{
            width: "100%",
            height: "1px",
            backgroundColor: "#1E293B",
            display: "flex",
          }}
        />

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            backgroundColor: "#0B1120",
            border: "1px solid #334155",
            borderRadius: "18px",
            padding: "24px 30px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "12px",
            }}
          >
            <span
              style={{
                fontSize: "27px",
                fontWeight: 700,
                color: "#F8FAFC",
                letterSpacing: "-0.01em",
              }}
            >
              {`Pyyhkäise nähdäksesi Top ${topCount}`}
            </span>
            <svg
              width="26"
              height="26"
              viewBox="0 0 24 24"
              fill="none"
              stroke="#F8FAFC"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M5 12h14" />
              <path d="m13 5 7 7-7 7" />
            </svg>
          </div>
          <span
            style={{
              fontSize: "26px",
              fontWeight: 800,
              color: "#10B981",
            }}
          >
            yt-tutka.fi
          </span>
        </div>
      </div>
    </div>
  );
}

function renderItemSlide(params: URLSearchParams, fonts?: FontConfig[]) {
  const mode = parseRecapMode(params.get("mode"));
  const rank = normalizeRank(params.get("rank"));
  const rankBadge =
    sanitizeCardText(params.get("badge") || "") ||
    (mode === "monthly" ? `TOP ${rank}` : `VIIKON ${rank}`);
  const signalSectionLabel =
    mode === "monthly" ? "KUUKAUDEN PÄÄSIGNAALI" : "VIIKON PÄÄSIGNAALI";
  const companyName =
    truncateClean(
      params.get("company") ?? params.get("name") ?? "Työnantaja",
      46
    ) || "Työnantaja";
  const industry =
    truncateClean(
      params.get("industry") ?? params.get("sector") ?? "Työmarkkinat",
      30
    ) || "Työmarkkinat";
  const temperature = parseIntParam(
    params.get("temp") ?? params.get("temperature") ?? params.get("score"),
    75,
    0,
    100
  );
  const eventTypeParam = (params.get("eventType") || "") as SignalEventType;
  const rawStatus = sanitizeCardText(params.get("status") || "");
  const isConcluded =
    eventTypeParam === "layoff_end" ||
    rawStatus.toLowerCase().includes("päättyneet");

  const tempStyle = getTempStyle(temperature, isConcluded);
  const statusLabel = rawStatus || tempStyle.shortLabel;
  const statusDescription = getStatusDescription(temperature, isConcluded);
  const accentColor = tempStyle.darkHex;

  const headline =
    truncateClean(
      params.get("title") ?? params.get("headline") ?? "",
      115
    ) || `YT-lämpötila nousi tasolle ${temperature}°`;
  const source =
    truncateClean(params.get("source") || "YT-tutka.fi", 36) || "YT-tutka.fi";
  const dateText =
    sanitizeCardText(params.get("date") || "") ||
    new Intl.DateTimeFormat("fi-FI", {
      day: "numeric",
      month: "numeric",
      year: "numeric",
    }).format(new Date());

  const companyFontSize = getCompanyFontSize(companyName);
  const barPercent = Math.max(6, Math.min(100, temperature));

  const badgeBg = isConcluded
    ? "rgba(100, 116, 139, 0.18)"
    : temperature >= 80
      ? "rgba(239, 68, 68, 0.16)"
      : temperature >= 60
        ? "rgba(249, 115, 22, 0.16)"
        : temperature >= 40
          ? "rgba(245, 158, 11, 0.16)"
          : "rgba(16, 185, 129, 0.16)";

  const badgeBorder = isConcluded
    ? "rgba(148, 163, 184, 0.4)"
    : temperature >= 80
      ? "rgba(239, 68, 68, 0.45)"
      : temperature >= 60
        ? "rgba(249, 115, 22, 0.45)"
        : temperature >= 40
          ? "rgba(245, 158, 11, 0.45)"
          : "rgba(16, 185, 129, 0.45)";

  const glowTopRight = isConcluded
    ? "rgba(100, 116, 139, 0.16)"
    : temperature >= 80
      ? "rgba(239, 68, 68, 0.18)"
      : temperature >= 60
        ? "rgba(249, 115, 22, 0.16)"
        : "rgba(16, 185, 129, 0.14)";

  return (
    <div
      style={{
        width: `${CARD_WIDTH}px`,
        height: `${CARD_HEIGHT}px`,
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: "#0F172A",
        backgroundImage: `radial-gradient(circle at 82% 16%, ${glowTopRight}, transparent 48%), radial-gradient(circle at 18% 86%, rgba(16, 185, 129, 0.10), transparent 46%)`,
        color: "#F8FAFC",
        fontFamily: fonts ? "Inter, sans-serif" : "sans-serif",
        padding: "64px 96px",
        position: "relative",
      }}
    >
      {/* Yläreunan ohut korostuspalkki */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: "8px",
          display: "flex",
          backgroundImage: `linear-gradient(90deg, ${accentColor} 0%, #10B981 100%)`,
        }}
      />

      <BrandHeader accentColor={accentColor} rightBadge={industry} />

      {/* KESKIOSA: Sijoitus, yrityksen nimi, lämpömittari ja uutisotsikko (samat kokoluokat kuin /api/ig/card) */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          justifyContent: "center",
          gap: "28px",
          flexGrow: 1,
          paddingTop: "8px",
          paddingBottom: "8px",
        }}
      >
        {/* Sijoitus + status-pill keskitettynä */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            gap: "12px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: "#151E32",
              border: "1px solid #334155",
              borderRadius: "9999px",
              padding: "10px 22px",
              fontSize: "20px",
              fontWeight: 800,
              letterSpacing: "0.04em",
              color: "#F8FAFC",
            }}
          >
            {rankBadge}
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              backgroundColor: badgeBg,
              border: `1px solid ${badgeBorder}`,
              borderRadius: "9999px",
              padding: "10px 24px",
            }}
          >
            <div
              style={{
                width: "11px",
                height: "11px",
                borderRadius: "9999px",
                backgroundColor: accentColor,
                display: "flex",
              }}
            />
            <span
              style={{
                fontSize: "19px",
                fontWeight: 700,
                letterSpacing: "0.07em",
                color: accentColor,
              }}
            >
              {statusLabel.toUpperCase()}
            </span>
          </div>
        </div>

        {/* Yrityksen nimi */}
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            textAlign: "center",
            fontSize: `${companyFontSize}px`,
            fontWeight: 700,
            lineHeight: 1.06,
            letterSpacing: "-0.03em",
            color: "#FFFFFF",
            paddingLeft: "8px",
            paddingRight: "8px",
          }}
        >
          {companyName}
        </div>

        {/* Lämpötila-asteikkokortti */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "24px",
            backgroundColor: "#151E32",
            border: "1px solid #1E293B",
            borderRadius: "24px",
            padding: "32px 38px 30px 38px",
            position: "relative",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              height: "5px",
              backgroundColor: accentColor,
              display: "flex",
            }}
          />

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              justifyContent: "center",
              gap: "8px",
            }}
          >
            <span
              style={{
                fontSize: "20px",
                fontWeight: 700,
                letterSpacing: "0.12em",
                color: "#94A3B8",
              }}
            >
              YT-LÄMPÖTILA
            </span>

            <div
              style={{
                display: "flex",
                alignItems: "baseline",
                justifyContent: "center",
                gap: "14px",
                marginTop: "2px",
                marginBottom: "2px",
              }}
            >
              <span
                style={{
                  fontSize: "116px",
                  fontWeight: 700,
                  lineHeight: 0.94,
                  letterSpacing: "-0.04em",
                  color: accentColor,
                }}
              >
                {`${temperature}°`}
              </span>
              <span
                style={{
                  fontSize: "32px",
                  fontWeight: 600,
                  color: "#64748B",
                }}
              >
                / 100°
              </span>
            </div>

            <span
              style={{
                fontSize: "36px",
                fontWeight: 700,
                color: "#F8FAFC",
                lineHeight: 1.12,
              }}
            >
              {statusLabel}
            </span>

            <span
              style={{
                fontSize: "22px",
                fontWeight: 400,
                color: "#CBD5E1",
                textAlign: "center",
              }}
            >
              {statusDescription}
            </span>
          </div>

          {/* Visuaalinen lämpömittaripalkki */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "10px",
            }}
          >
            <div
              style={{
                width: "100%",
                height: "14px",
                borderRadius: "9999px",
                backgroundColor: "#0B1120",
                border: "1px solid #1E293B",
                display: "flex",
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: `${barPercent}%`,
                  height: "100%",
                  borderRadius: "9999px",
                  backgroundImage: isConcluded
                    ? "linear-gradient(90deg, #475569 0%, #94A3B8 100%)"
                    : "linear-gradient(90deg, #10B981 0%, #F59E0B 45%, #F97316 72%, #EF4444 100%)",
                  display: "flex",
                }}
              />
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "17px",
                fontWeight: 600,
                color: "#94A3B8",
              }}
            >
              <span>0° Vakaa</span>
              <span>40° Tarkkailussa</span>
              <span>60° Koholla</span>
              <span style={{ color: "#EF4444" }}>80°+ Kriittinen</span>
            </div>
          </div>
        </div>

        {/* Tuoreimman uutisen otsikko */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "10px",
            borderLeft: `4px solid ${accentColor}`,
            paddingLeft: "24px",
            paddingTop: "6px",
            paddingBottom: "6px",
          }}
        >
          <span
            style={{
              fontSize: "17px",
              fontWeight: 700,
              letterSpacing: "0.09em",
              color: "#94A3B8",
            }}
          >
            {signalSectionLabel}
          </span>
          <div
            style={{
              display: "flex",
              fontSize: "36px",
              fontWeight: 700,
              lineHeight: 1.25,
              color: "#F8FAFC",
            }}
          >
            {headline}
          </div>
        </div>
      </div>

      {/* ALATUNNISTE: Lähde, päivämäärä ja CTA */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "18px",
        }}
      >
        <div
          style={{
            width: "100%",
            height: "1px",
            backgroundColor: "#1E293B",
            display: "flex",
          }}
        />

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: "22px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              color: "#F1F5F9",
            }}
          >
            <span style={{ color: "#94A3B8", fontWeight: 400 }}>Lähde:</span>
            <span style={{ fontWeight: 600 }}>{source}</span>
          </div>
          <span style={{ color: "#CBD5E1", fontWeight: 600 }}>{dateText}</span>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            backgroundColor: "#0B1120",
            border: "1px solid #334155",
            borderRadius: "16px",
            padding: "22px 28px",
          }}
        >
          <span
            style={{
              fontSize: "24px",
              fontWeight: 400,
              color: "#E2E8F0",
            }}
          >
            Katso tarkemmat signaalit ja historia:
          </span>
          <span
            style={{
              fontSize: "28px",
              fontWeight: 800,
              color: "#10B981",
              letterSpacing: "-0.01em",
            }}
          >
            yt-tutka.fi
          </span>
        </div>
      </div>
    </div>
  );
}

function renderCtaSlide(params: URLSearchParams, fonts?: FontConfig[]) {
  const mode = parseRecapMode(params.get("mode"));
  const { year, monthGenitive } = getHelsinkiDateParts();
  const badgeParam = sanitizeCardText(params.get("badge") || "");
  const weekParam = sanitizeCardText(params.get("week") || "");
  const rightBadge =
    badgeParam ||
    (mode === "monthly"
      ? `${monthGenitive.toUpperCase()} YT-KATSAUS • ${year}`
      : weekParam
        ? `VIIKON KATSAUS • VK ${weekParam}`
        : "REAALIAIKAINEN SEURANTA");

  return (
    <div
      style={{
        width: `${CARD_WIDTH}px`,
        height: `${CARD_HEIGHT}px`,
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: "#0F172A",
        backgroundImage:
          "radial-gradient(circle at 50% 42%, rgba(16, 185, 129, 0.16), transparent 54%), radial-gradient(circle at 84% 14%, rgba(56, 189, 248, 0.12), transparent 44%)",
        color: "#F8FAFC",
        fontFamily: fonts ? "Inter, sans-serif" : "sans-serif",
        padding: "64px 96px",
        position: "relative",
      }}
    >
      {/* Yläreunan ohut korostuspalkki */}
      <div
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          height: "8px",
          display: "flex",
          backgroundImage: "linear-gradient(90deg, #10B981 0%, #38BDF8 100%)",
        }}
      />

      <BrandHeader accentColor="#10B981" rightBadge={rightBadge} />

      {/* KESKIOSA */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: "34px",
          flexGrow: 1,
          textAlign: "center",
          paddingTop: "12px",
          paddingBottom: "12px",
        }}
      >
        {/* Tutka-ikoni */}
        <div
          style={{
            width: "112px",
            height: "112px",
            borderRadius: "28px",
            backgroundColor: "#0B1120",
            border: "2px solid rgba(16, 185, 129, 0.45)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <svg width="68" height="68" viewBox="0 0 64 64" fill="none">
            <circle cx="32" cy="32" r="24" stroke="#334155" strokeWidth="2.5" />
            <circle cx="32" cy="32" r="14" stroke="#334155" strokeWidth="2" />
            <circle cx="32" cy="32" r="5" stroke="#10B981" strokeWidth="2.2" />
            <path
              d="M32 32 L50 14"
              stroke="#10B981"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <circle cx="44" cy="20" r="5" fill="#EF4444" />
          </svg>
        </div>

        {/* Otsikko */}
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            textAlign: "center",
            fontSize: "68px",
            fontWeight: 800,
            lineHeight: 1.08,
            letterSpacing: "-0.03em",
            color: "#FFFFFF",
          }}
        >
          Onko oma työnantajasi seurannassa?
        </div>

        {/* Leipäteksti */}
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            textAlign: "center",
            fontSize: "30px",
            fontWeight: 400,
            lineHeight: 1.42,
            color: "#CBD5E1",
            maxWidth: "780px",
          }}
        >
          Tarkista suomalaisten työnantajien YT-lämpötila, signaalit ja historia
          reaaliajassa.
        </div>

        {/* Korostettu domain-laatikko */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: "#0B1120",
            border: "2px solid #10B981",
            borderRadius: "24px",
            padding: "28px 64px",
            marginTop: "8px",
          }}
        >
          <span
            style={{
              fontSize: "54px",
              fontWeight: 800,
              letterSpacing: "-0.02em",
              color: "#10B981",
            }}
          >
            yt-tutka.fi
          </span>
        </div>
      </div>

      {/* ALATUNNISTE */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          gap: "18px",
        }}
      >
        <div
          style={{
            width: "100%",
            height: "1px",
            backgroundColor: "#1E293B",
            display: "flex",
          }}
        />

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: "#151E32",
            border: "1px solid #334155",
            borderRadius: "18px",
            padding: "24px 28px",
            textAlign: "center",
          }}
        >
          <span
            style={{
              fontSize: "23px",
              fontWeight: 600,
              color: "#F8FAFC",
              lineHeight: 1.3,
            }}
          >
            Tallenna julkaisu ja seuraa @yt.tutka — katsaus joka sunnuntai
          </span>
        </div>
      </div>
    </div>
  );
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const slide = (searchParams.get("slide")?.trim().toLowerCase() || "cover");

    if (slide !== "cover" && slide !== "item" && slide !== "cta") {
      return NextResponse.json(
        { error: "Virheellinen slide-parametri. Sallitut arvot: cover, item, cta." },
        { status: 400 }
      );
    }

    const fonts = await loadInterFonts();

    const jsx =
      slide === "cover"
        ? renderCoverSlide(searchParams, fonts)
        : slide === "item"
          ? renderItemSlide(searchParams, fonts)
          : renderCtaSlide(searchParams, fonts);

    const image = new ImageResponse(jsx, {
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
      fonts,
    });

    const pngBuffer = await image.arrayBuffer();
    const headerBytes = new Uint8Array(
      pngBuffer,
      0,
      Math.min(8, pngBuffer.byteLength)
    );
    const isValidPng =
      pngBuffer.byteLength >= 100 &&
      headerBytes[0] === 0x89 &&
      headerBytes[1] === 0x50 &&
      headerBytes[2] === 0x4e &&
      headerBytes[3] === 0x47;

    if (!isValidPng) {
      throw new Error(
        `Generoitu PNG-kuva on tyhjä tai virheellinen (${pngBuffer.byteLength} tavua).`
      );
    }

    return new NextResponse(pngBuffer, {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Content-Length": String(pngBuffer.byteLength),
        "Cache-Control": "public, max-age=300",
      },
    });
  } catch (err) {
    console.error("[IG Weekly Card] Kuvakortin generointi epäonnistui:", err);
    return NextResponse.json(
      { error: "Viikkokatsauksen kuvakortin generointi epäonnistui." },
      { status: 500 }
    );
  }
}
