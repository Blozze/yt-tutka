import { ImageResponse } from "next/og";
import { NextResponse } from "next/server";
import { getCompanyBySlug } from "@/lib/data";
import { formatFinnishDate, getTempStyle } from "@/lib/temperature";
import type { SignalEventType } from "@/types/database";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OG_WIDTH = 1200;
const OG_HEIGHT = 630;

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

interface CompanyOgData {
  companyName: string;
  industry: string | null;
  temperature: number;
  isConcluded: boolean;
  statusLabel: string;
  eventBadge: string | null;
  headline: string | null;
  sourceName: string | null;
  publishedAt: string | null;
}

function getEventBadgeLabel(eventType: SignalEventType | null): string | null {
  if (!eventType) return null;
  switch (eventType) {
    case "layoff_start":
      return "MUUTOSNEUVOTTELUT";
    case "profit_warning":
      return "TULOSVAROITUS / SÄÄSTÖOHJELMA";
    case "furlough":
      return "LOMAUTUKSET";
    case "layoff_end":
      return "YT PÄÄTTYNEET";
    case "hiring":
      return "REKRYTOINTI";
    case "rumor":
      return "TYÖMARKKINASIGNAALI";
    default:
      return null;
  }
}

function getStatusDescription(temp: number, isConcluded: boolean): string {
  if (isConcluded) return "Neuvottelut saatu päätökseen";
  if (temp >= 80) return "YT-uhka tai neuvottelut käynnissä";
  if (temp >= 60) return "Ennakkosignaaleja havaittu";
  if (temp >= 40) return "Yksittäisiä säästöpaineita";
  return "Ei tuoreita YT-signaaleja";
}

function truncateClean(text: string, maxChars: number): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxChars) return normalized;
  const sliced = normalized.slice(0, maxChars - 1);
  const lastSpace = sliced.lastIndexOf(" ");
  const cut = lastSpace > maxChars * 0.6 ? sliced.slice(0, lastSpace) : sliced;
  return `${cut.replace(/[.,;:!?-]+$/, "")}…`;
}

function getCompanyFontSize(name: string): number {
  const len = name.length;
  if (len <= 14) return 64;
  if (len <= 24) return 52;
  if (len <= 36) return 42;
  return 34;
}

function parseOptionalTemp(raw: string | null): number | null {
  if (!raw) return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return null;
  return Math.max(0, Math.min(100, Math.round(parsed)));
}

async function resolveCompanyOgData(
  searchParams: URLSearchParams
): Promise<CompanyOgData | null> {
  const slug = searchParams.get("slug")?.trim() || null;
  const nameParam =
    searchParams.get("name")?.trim() ||
    searchParams.get("company")?.trim() ||
    null;
  const tempParam = parseOptionalTemp(
    searchParams.get("temp") ??
      searchParams.get("score") ??
      searchParams.get("temperature")
  );
  const statusParam = searchParams.get("status")?.trim() || null;
  const industryParam = searchParams.get("industry")?.trim() || null;
  const headlineParam =
    searchParams.get("title")?.trim() ||
    searchParams.get("headline")?.trim() ||
    searchParams.get("signal")?.trim() ||
    null;
  const sourceParam = searchParams.get("source")?.trim() || null;
  const dateParam = searchParams.get("date")?.trim() || null;
  const concludedParam = searchParams.get("concluded")?.trim().toLowerCase();
  const explicitConcluded =
    concludedParam === "true" || concludedParam === "1";

  if (!slug && !nameParam) {
    return null;
  }

  if (slug) {
    const { company, signals } = await getCompanyBySlug(slug);
    if (company) {
      const temperature =
        tempParam ?? Math.max(0, Math.min(100, Math.round(company.current_temp)));
      const isConcluded =
        explicitConcluded ||
        company.is_yt_concluded ||
        Boolean(statusParam?.toLowerCase().includes("päättyneet"));
      const tempStyle = getTempStyle(temperature, isConcluded);
      const statusLabel =
        statusParam || company.status_label || tempStyle.shortLabel;

      const latestSignal =
        signals.find(
          (s) => s.source_type === "official" || s.source_type === "news"
        ) ??
        signals[0] ??
        null;

      const headline =
        headlineParam ||
        latestSignal?.title?.trim() ||
        company.latest_summary?.trim() ||
        null;

      const eventBadge =
        latestSignal && temperature >= 30
          ? getEventBadgeLabel(
              isConcluded ? "layoff_end" : latestSignal.event_type
            )
          : company.latest_event_type && temperature >= 30
            ? getEventBadgeLabel(
                isConcluded ? "layoff_end" : company.latest_event_type
              )
            : null;

      return {
        companyName: nameParam || company.name,
        industry: industryParam || company.industry,
        temperature,
        isConcluded,
        statusLabel,
        eventBadge,
        headline,
        sourceName:
          sourceParam ||
          latestSignal?.source_name ||
          company.latest_source_name ||
          null,
        publishedAt: dateParam || latestSignal?.published_at || null,
      };
    }
  }

  if (!nameParam) {
    return null;
  }

  const temperature = tempParam ?? 0;
  const isConcluded =
    explicitConcluded ||
    Boolean(statusParam?.toLowerCase().includes("päättyneet"));
  const tempStyle = getTempStyle(temperature, isConcluded);

  return {
    companyName: nameParam,
    industry: industryParam,
    temperature,
    isConcluded,
    statusLabel: statusParam || tempStyle.shortLabel,
    eventBadge: isConcluded ? "YT PÄÄTTYNEET" : null,
    headline: headlineParam,
    sourceName: sourceParam,
    publishedAt: dateParam,
  };
}

function RadarLogo({ accentColor }: { accentColor: string }) {
  return (
    <div
      style={{
        width: "48px",
        height: "48px",
        borderRadius: "12px",
        backgroundColor: "#0B1120",
        border: "1px solid #1E293B",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      <svg width="30" height="30" viewBox="0 0 64 64" fill="none">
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

function renderDefaultCard(fonts: FontConfig[] | undefined) {
  const year = new Date().getFullYear();

  const scaleTiers = [
    { range: "80–100°", label: "Kriittinen", color: "#EF4444", width: "92%" },
    { range: "60–79°", label: "Koholla", color: "#F97316", width: "70%" },
    { range: "40–59°", label: "Tarkkailussa", color: "#F59E0B", width: "48%" },
    { range: "0–39°", label: "Vakaa", color: "#10B981", width: "26%" },
  ];

  return new ImageResponse(
    (
      <div
        style={{
          width: `${OG_WIDTH}px`,
          height: `${OG_HEIGHT}px`,
          display: "flex",
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "stretch",
          gap: "44px",
          backgroundColor: "#0F172A",
          backgroundImage:
            "radial-gradient(circle at 82% 18%, rgba(239, 68, 68, 0.16), transparent 46%), radial-gradient(circle at 16% 84%, rgba(16, 185, 129, 0.14), transparent 48%)",
          color: "#F8FAFC",
          fontFamily: fonts ? "Inter, sans-serif" : "sans-serif",
          padding: "52px 56px",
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
            backgroundImage:
              "linear-gradient(90deg, #10B981 0%, #F59E0B 48%, #F97316 74%, #EF4444 100%)",
          }}
        />

        {/* VASEN PALSTA: Brändi, pääotsikko ja arvolupaus */}
        <div
          style={{
            width: "650px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            <RadarLogo accentColor="#EF4444" />
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "2px",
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
                  fontSize: "15px",
                  fontWeight: 600,
                  letterSpacing: "0.08em",
                  color: "#94A3B8",
                }}
              >
                {`TYÖMARKKINATUTKA · ${year}`}
              </span>
            </div>
          </div>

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
                fontSize: "54px",
                fontWeight: 800,
                lineHeight: 1.08,
                letterSpacing: "-0.03em",
                color: "#FFFFFF",
              }}
            >
              Suomen työnantajien YT-lämpömittari
            </div>

            <div
              style={{
                display: "flex",
                fontSize: "23px",
                fontWeight: 400,
                lineHeight: 1.42,
                color: "#CBD5E1",
              }}
            >
              Reaaliaikainen näkymä muutosneuvotteluihin, tulosvaroituksiin,
              pörssitiedotteisiin ja työpaikkapulssiin.
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderTop: "1px solid #1E293B",
              paddingTop: "18px",
            }}
          >
            <span
              style={{
                fontSize: "18px",
                fontWeight: 400,
                color: "#94A3B8",
              }}
            >
              Tarkista työnantajasi tilanne reaaliajassa
            </span>
            <span
              style={{
                fontSize: "22px",
                fontWeight: 800,
                color: "#10B981",
                letterSpacing: "-0.01em",
              }}
            >
              yt-tutka.fi
            </span>
          </div>
        </div>

        {/* OIKEA PALSTA: Lämpötila-asteikko visuaalisena korttina */}
        <div
          style={{
            width: "394px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            backgroundColor: "#151E32",
            border: "1px solid #1E293B",
            borderRadius: "24px",
            padding: "32px 30px",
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
              display: "flex",
              backgroundImage:
                "linear-gradient(90deg, #10B981 0%, #F59E0B 50%, #EF4444 100%)",
            }}
          />

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "6px",
            }}
          >
            <span
              style={{
                fontSize: "14px",
                fontWeight: 700,
                letterSpacing: "0.14em",
                color: "#94A3B8",
              }}
            >
              YT-LÄMPÖASTEIKKO
            </span>
            <span
              style={{
                fontSize: "26px",
                fontWeight: 700,
                color: "#F8FAFC",
                letterSpacing: "-0.02em",
              }}
            >
              0° – 100° Reaaliajassa
            </span>
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "18px",
            }}
          >
            {scaleTiers.map((tier) => (
              <div
                key={tier.label}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "8px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    fontSize: "17px",
                  }}
                >
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "10px",
                    }}
                  >
                    <div
                      style={{
                        width: "10px",
                        height: "10px",
                        borderRadius: "9999px",
                        backgroundColor: tier.color,
                        display: "flex",
                      }}
                    />
                    <span style={{ fontWeight: 700, color: "#F8FAFC" }}>
                      {tier.label}
                    </span>
                  </div>
                  <span style={{ fontWeight: 600, color: tier.color }}>
                    {tier.range}
                  </span>
                </div>

                <div
                  style={{
                    width: "100%",
                    height: "10px",
                    borderRadius: "9999px",
                    backgroundColor: "#0B1120",
                    border: "1px solid #1E293B",
                    display: "flex",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: tier.width,
                      height: "100%",
                      borderRadius: "9999px",
                      backgroundColor: tier.color,
                      display: "flex",
                    }}
                  />
                </div>
              </div>
            ))}
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              backgroundColor: "#0B1120",
              border: "1px solid #1E293B",
              borderRadius: "14px",
              padding: "14px 16px",
              fontSize: "15px",
              color: "#CBD5E1",
            }}
          >
            <span>Pörssitiedotteet · Uutiset</span>
            <span style={{ color: "#10B981", fontWeight: 700 }}>LIVE</span>
          </div>
        </div>
      </div>
    ),
    {
      width: OG_WIDTH,
      height: OG_HEIGHT,
      fonts,
    }
  );
}

function renderCompanyCard(
  card: CompanyOgData,
  fonts: FontConfig[] | undefined
) {
  const year = new Date().getFullYear();
  const tempStyle = getTempStyle(card.temperature, card.isConcluded);
  const accentColor = tempStyle.darkHex;
  const statusDescription = getStatusDescription(
    card.temperature,
    card.isConcluded
  );
  const displayName = truncateClean(card.companyName, 56);
  const companyFontSize = getCompanyFontSize(displayName);
  const headlineText = card.headline
    ? truncateClean(card.headline, 115)
    : `Ajantasainen YT-lämpömittari, signaalit ja historia vuonna ${year}.`;
  const barPercent = Math.max(6, Math.min(100, card.temperature));

  const badgeBg = card.isConcluded
    ? "rgba(100, 116, 139, 0.18)"
    : card.temperature >= 80
      ? "rgba(239, 68, 68, 0.16)"
      : card.temperature >= 60
        ? "rgba(249, 115, 22, 0.16)"
        : card.temperature >= 40
          ? "rgba(245, 158, 11, 0.16)"
          : "rgba(16, 185, 129, 0.16)";

  const badgeBorder = card.isConcluded
    ? "rgba(148, 163, 184, 0.4)"
    : card.temperature >= 80
      ? "rgba(239, 68, 68, 0.45)"
      : card.temperature >= 60
        ? "rgba(249, 115, 22, 0.45)"
        : card.temperature >= 40
          ? "rgba(245, 158, 11, 0.45)"
          : "rgba(16, 185, 129, 0.45)";

  const glowTopRight = card.isConcluded
    ? "rgba(100, 116, 139, 0.16)"
    : card.temperature >= 80
      ? "rgba(239, 68, 68, 0.20)"
      : card.temperature >= 60
        ? "rgba(249, 115, 22, 0.18)"
        : card.temperature >= 40
          ? "rgba(245, 158, 11, 0.15)"
          : "rgba(16, 185, 129, 0.14)";

  const pillLabel =
    card.eventBadge &&
    card.eventBadge.toLowerCase() !== card.statusLabel.toLowerCase()
      ? `${card.statusLabel.toUpperCase()} · ${card.eventBadge}`
      : card.statusLabel.toUpperCase();

  const formattedDate = card.publishedAt
    ? formatFinnishDate(card.publishedAt)
    : null;

  return new ImageResponse(
    (
      <div
        style={{
          width: `${OG_WIDTH}px`,
          height: `${OG_HEIGHT}px`,
          display: "flex",
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "stretch",
          gap: "44px",
          backgroundColor: "#0F172A",
          backgroundImage: `radial-gradient(circle at 84% 18%, ${glowTopRight}, transparent 48%), radial-gradient(circle at 14% 86%, rgba(16, 185, 129, 0.10), transparent 46%)`,
          color: "#F8FAFC",
          fontFamily: fonts ? "Inter, sans-serif" : "sans-serif",
          padding: "48px 56px",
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

        {/* VASEN PALSTA: Brändi, toimiala, yrityksen nimi ja tuorein signaali */}
        <div
          style={{
            width: "660px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          {/* Ylärivi: Brändi + toimiala */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: "16px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
              <RadarLogo accentColor={accentColor} />
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "2px",
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    fontSize: "26px",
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
                    fontSize: "15px",
                    fontWeight: 400,
                    color: "#94A3B8",
                    lineHeight: 1.2,
                  }}
                >
                  Suomen työnantajien YT-lämpömittari
                </span>
              </div>
            </div>

            {card.industry && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  backgroundColor: "#151E32",
                  border: "1px solid #334155",
                  borderRadius: "9999px",
                  padding: "8px 16px",
                  fontSize: "15px",
                  fontWeight: 600,
                  color: "#E2E8F0",
                  flexShrink: 0,
                }}
              >
                {card.industry}
              </div>
            )}
          </div>

          {/* Keskiosa: Tilamerkki, yrityksen nimi, tuorein otsikko */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "20px",
            }}
          >
            <div style={{ display: "flex", alignItems: "center" }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "10px",
                  backgroundColor: badgeBg,
                  border: `1px solid ${badgeBorder}`,
                  borderRadius: "9999px",
                  padding: "8px 18px",
                }}
              >
                <div
                  style={{
                    width: "10px",
                    height: "10px",
                    borderRadius: "9999px",
                    backgroundColor: accentColor,
                    display: "flex",
                  }}
                />
                <span
                  style={{
                    fontSize: "15px",
                    fontWeight: 700,
                    letterSpacing: "0.07em",
                    color: accentColor,
                  }}
                >
                  {pillLabel}
                </span>
              </div>
            </div>

            <div
              style={{
                display: "flex",
                fontSize: `${companyFontSize}px`,
                fontWeight: 800,
                lineHeight: 1.06,
                letterSpacing: "-0.03em",
                color: "#FFFFFF",
              }}
            >
              {displayName}
            </div>

            <div
              style={{
                display: "flex",
                borderLeft: `4px solid ${accentColor}`,
                paddingLeft: "20px",
                paddingTop: "4px",
                paddingBottom: "4px",
                fontSize: "24px",
                fontWeight: 600,
                lineHeight: 1.32,
                color: "#E2E8F0",
              }}
            >
              {headlineText}
            </div>
          </div>

          {/* Alarivi: Lähde / vuosi ja brändiosoite */}
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              borderTop: "1px solid #1E293B",
              paddingTop: "16px",
              fontSize: "17px",
            }}
          >
            {card.sourceName ? (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  color: "#94A3B8",
                }}
              >
                <span>Lähde:</span>
                <span style={{ color: "#E2E8F0", fontWeight: 600 }}>
                  {card.sourceName}
                </span>
                {formattedDate && (
                  <span style={{ color: "#94A3B8" }}>
                    {`· ${formattedDate}`}
                  </span>
                )}
              </div>
            ) : (
              <span style={{ color: "#94A3B8" }}>
                {`Reaaliaikainen YT-seuranta · ${year}`}
              </span>
            )}

            <span
              style={{
                fontSize: "20px",
                fontWeight: 800,
                color: "#10B981",
                letterSpacing: "-0.01em",
              }}
            >
              yt-tutka.fi
            </span>
          </div>
        </div>

        {/* OIKEA PALSTA: Suuri lämpötilamittari + tilateksti + väripalkki */}
        <div
          style={{
            width: "384px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            backgroundColor: "#151E32",
            border: "1px solid #1E293B",
            borderRadius: "24px",
            padding: "36px 32px 30px 32px",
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
              justifyContent: "center",
            }}
          >
            <span
              style={{
                fontSize: "16px",
                fontWeight: 700,
                letterSpacing: "0.14em",
                color: "#94A3B8",
              }}
            >
              YT-LÄMPÖTILA
            </span>
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "center",
              gap: "12px",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "baseline",
                justifyContent: "center",
                gap: "10px",
              }}
            >
              <span
                style={{
                  fontSize: card.temperature >= 100 ? "90px" : "108px",
                  fontWeight: 800,
                  lineHeight: 0.94,
                  letterSpacing: "-0.04em",
                  color: accentColor,
                }}
              >
                {`${card.temperature}°`}
              </span>
              <span
                style={{
                  fontSize: "28px",
                  fontWeight: 600,
                  color: "#64748B",
                }}
              >
                / 100°
              </span>
            </div>

            <span
              style={{
                fontSize: "30px",
                fontWeight: 700,
                color: "#F8FAFC",
                lineHeight: 1.15,
                textAlign: "center",
              }}
            >
              {card.statusLabel}
            </span>

            <span
              style={{
                fontSize: "18px",
                fontWeight: 400,
                color: "#CBD5E1",
                textAlign: "center",
                lineHeight: 1.35,
              }}
            >
              {statusDescription}
            </span>
          </div>

          {/* Väripalkki */}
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
                  backgroundImage: card.isConcluded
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
                fontSize: "14px",
                fontWeight: 600,
                color: "#94A3B8",
              }}
            >
              <span>0°</span>
              <span>40°</span>
              <span>60°</span>
              <span style={{ color: "#EF4444" }}>80°+</span>
            </div>
          </div>
        </div>
      </div>
    ),
    {
      width: OG_WIDTH,
      height: OG_HEIGHT,
      fonts,
    }
  );
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);

    const [companyCard, fonts] = await Promise.all([
      resolveCompanyOgData(searchParams),
      loadInterFonts(),
    ]);

    const image = companyCard
      ? renderCompanyCard(companyCard, fonts)
      : renderDefaultCard(fonts);

    // Materialisoi PNG-puskuri ennen vastaamista, jotta virhetilanteessa palautetaan HTTP 500 eikä tyhjä kuva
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
        `Generoitu OG-kuva on tyhjä tai virheellinen (${pngBuffer.byteLength} tavua).`
      );
    }

    return new NextResponse(pngBuffer, {
      status: 200,
      headers: {
        "Content-Type": "image/png",
        "Content-Length": String(pngBuffer.byteLength),
        "Cache-Control": "public, max-age=86400, s-maxage=86400",
      },
    });
  } catch (err) {
    console.error("[OG Card] Open Graph -kuvan generointi epäonnistui:", err);
    return NextResponse.json(
      { error: "Open Graph -kuvan generointi epäonnistui." },
      { status: 500 }
    );
  }
}
