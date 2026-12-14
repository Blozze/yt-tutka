import { ImageResponse } from "next/og";
import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { SEED_COMPANIES, SEED_SIGNALS } from "@/lib/seed-data";
import { formatFinnishDate, getTempStyle } from "@/lib/temperature";
import type { SignalEventType } from "@/types/database";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const CARD_WIDTH = 1080;
const CARD_HEIGHT = 1350;

interface CardData {
  signalId: string;
  companyName: string;
  companySlug: string;
  industry: string;
  temperature: number;
  isConcluded: boolean;
  eventType: SignalEventType;
  title: string;
  aiSummary: string;
  sourceName: string;
  publishedAt: string;
}

interface JoinedCompanyRow {
  id: string;
  name: string;
  slug: string;
  industry: string;
  current_temp: number;
  status_label: string;
}

interface JoinedSignalRow {
  id: string;
  title: string;
  ai_summary: string;
  source_name: string;
  published_at: string;
  event_type: SignalEventType;
  severity: number;
  companies: JoinedCompanyRow | JoinedCompanyRow[] | null;
}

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

function getSupabaseReadClient() {
  const hasUrl = Boolean(
    process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL
  );
  if (hasUrl && process.env.SUPABASE_SERVICE_ROLE_KEY) {
    return createAdminSupabaseClient();
  }
  return createServerSupabaseClient();
}

function unwrapCompany(
  raw: JoinedCompanyRow | JoinedCompanyRow[] | null
): JoinedCompanyRow | null {
  if (!raw) return null;
  return Array.isArray(raw) ? (raw[0] ?? null) : raw;
}

function mapRowToCardData(row: JoinedSignalRow): CardData | null {
  const company = unwrapCompany(row.companies);
  if (!company) return null;

  const isConcluded =
    row.event_type === "layoff_end" ||
    company.status_label.toLowerCase().includes("päättyneet");

  const temperature = Math.max(
    0,
    Math.min(100, Math.round(company.current_temp))
  );

  return {
    signalId: row.id,
    companyName: company.name,
    companySlug: company.slug,
    industry: company.industry,
    temperature,
    isConcluded,
    eventType: row.event_type,
    title: row.title,
    aiSummary: row.ai_summary,
    sourceName: row.source_name,
    publishedAt: row.published_at,
  };
}

function getSeedFallbackCard(signalId: string | null): CardData | null {
  const companyMap = new Map(SEED_COMPANIES.map((c) => [c.slug, c]));
  const matched = signalId
    ? SEED_SIGNALS.find(
        (s, idx) => `seed-${idx}` === signalId || s.companySlug === signalId
      )
    : [...SEED_SIGNALS].sort((a, b) => {
        const aCrit = a.severity >= 80 ? 1 : 0;
        const bCrit = b.severity >= 80 ? 1 : 0;
        if (bCrit !== aCrit) return bCrit - aCrit;
        return a.daysAgo - b.daysAgo;
      })[0];

  if (!matched) return null;
  const company = companyMap.get(matched.companySlug);
  if (!company) return null;

  const publishedAt = new Date(
    Date.now() - matched.daysAgo * 24 * 60 * 60 * 1000
  ).toISOString();

  return {
    signalId: signalId ?? `seed-${matched.companySlug}`,
    companyName: company.name,
    companySlug: company.slug,
    industry: company.industry,
    temperature: Math.max(0, Math.min(100, Math.round(matched.severity))),
    isConcluded: matched.event_type === "layoff_end",
    eventType: matched.event_type,
    title: matched.title,
    aiSummary: matched.ai_summary,
    sourceName: matched.source_name,
    publishedAt,
  };
}

const SIGNAL_WITH_COMPANY_SELECT =
  "id, title, ai_summary, source_name, published_at, event_type, severity, companies!inner(id, name, slug, industry, current_temp, status_label)";

async function loadCardData(
  signalId: string | null
): Promise<{ data: CardData | null; notFound: boolean }> {
  const supabase = getSupabaseReadClient();

  if (!supabase) {
    const fallback = getSeedFallbackCard(signalId);
    return { data: fallback, notFound: !fallback };
  }

  if (signalId) {
    const { data, error } = await supabase
      .from("signals")
      .select(SIGNAL_WITH_COMPANY_SELECT)
      .eq("id", signalId)
      .maybeSingle();

    if (error || !data) {
      return { data: null, notFound: true };
    }

    const mapped = mapRowToCardData(data as unknown as JoinedSignalRow);
    return { data: mapped, notFound: !mapped };
  }

  // Esikatselutila ilman signalId-parametria: hae uusin kriittinen signaali
  const [bySeverityRes, byCompanyTempRes] = await Promise.all([
    supabase
      .from("signals")
      .select(SIGNAL_WITH_COMPANY_SELECT)
      .gte("severity", 80)
      .order("published_at", { ascending: false })
      .limit(1),
    supabase
      .from("signals")
      .select(SIGNAL_WITH_COMPANY_SELECT)
      .gte("companies.current_temp", 80)
      .order("published_at", { ascending: false })
      .limit(1),
  ]);

  const candidates: JoinedSignalRow[] = [];
  if (bySeverityRes.data?.[0]) {
    candidates.push(bySeverityRes.data[0] as unknown as JoinedSignalRow);
  }
  if (byCompanyTempRes.data?.[0]) {
    candidates.push(byCompanyTempRes.data[0] as unknown as JoinedSignalRow);
  }

  if (candidates.length > 0) {
    candidates.sort(
      (a, b) =>
        new Date(b.published_at).getTime() - new Date(a.published_at).getTime()
    );
    const mapped = mapRowToCardData(candidates[0]);
    if (mapped) return { data: mapped, notFound: false };
  }

  // Jos kriittisiä signaaleja ei ole vielä tietokannassa, hae uusin signaali
  const { data: latestAny } = await supabase
    .from("signals")
    .select(SIGNAL_WITH_COMPANY_SELECT)
    .order("published_at", { ascending: false })
    .limit(1);

  if (latestAny?.[0]) {
    const mapped = mapRowToCardData(latestAny[0] as unknown as JoinedSignalRow);
    if (mapped) return { data: mapped, notFound: false };
  }

  const fallback = getSeedFallbackCard(null);
  return { data: fallback, notFound: !fallback };
}

function getEventBadgeLabel(eventType: SignalEventType): string {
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
    default:
      return "TYÖMARKKINASIGNAALI";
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
  if (len <= 14) return 84;
  if (len <= 24) return 66;
  if (len <= 34) return 52;
  return 44;
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const signalIdParam = searchParams.get("signalId")?.trim() || null;

    const [{ data: card, notFound }, fonts] = await Promise.all([
      loadCardData(signalIdParam),
      loadInterFonts(),
    ]);

    if (notFound || !card) {
      return NextResponse.json(
        { error: "Signaalia ei löytynyt kuvakorttia varten." },
        { status: 404 }
      );
    }

    const tempStyle = getTempStyle(card.temperature, card.isConcluded);
    const accentColor = tempStyle.darkHex;
    const eventBadge = getEventBadgeLabel(card.eventType);
    const statusDescription = getStatusDescription(
      card.temperature,
      card.isConcluded
    );
    const headlineText = truncateClean(
      card.title?.trim() || card.aiSummary?.trim() || "",
      105
    );
    const rawSummary = card.aiSummary?.trim() || "";
    const showSubSummary =
      rawSummary.length > 0 &&
      rawSummary.toLowerCase() !== (card.title?.trim() || "").toLowerCase();
    const summaryText = showSubSummary ? truncateClean(rawSummary, 150) : null;
    const formattedDate = formatFinnishDate(card.publishedAt);
    const companyFontSize = getCompanyFontSize(card.companyName);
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
        ? "rgba(239, 68, 68, 0.18)"
        : card.temperature >= 60
          ? "rgba(249, 115, 22, 0.16)"
          : "rgba(16, 185, 129, 0.14)";

    const image = new ImageResponse(
      (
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

          {/* YLÄTUNNISTE: Tiivistetty brändi + toimiala 888 px turva-alueella */}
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
                  <svg
                    width="32"
                    height="32"
                    viewBox="0 0 64 64"
                    fill="none"
                  >
                    <circle
                      cx="32"
                      cy="32"
                      r="22"
                      stroke="#334155"
                      strokeWidth="2.5"
                    />
                    <circle
                      cx="32"
                      cy="32"
                      r="13"
                      stroke="#334155"
                      strokeWidth="2"
                    />
                    <circle
                      cx="32"
                      cy="32"
                      r="5"
                      stroke="#10B981"
                      strokeWidth="2"
                    />
                    <path
                      d="M32 32 L48 16"
                      stroke="#10B981"
                      strokeWidth="3"
                      strokeLinecap="round"
                    />
                    <circle cx="43" cy="21" r="4.5" fill={accentColor} />
                  </svg>
                </div>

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
                  padding: "10px 18px",
                  fontSize: "18px",
                  fontWeight: 600,
                  color: "#E2E8F0",
                  flexShrink: 0,
                }}
              >
                {card.industry}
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

          {/* KESKIOSA: Keskitetty tilamerkki, yrityksen nimi, lämpötila-asteikko ja uutisotsikko */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              gap: "26px",
              flexGrow: 1,
              paddingTop: "8px",
              paddingBottom: "8px",
            }}
          >
            {/* Status-pill keskitettynä */}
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
                    fontSize: "18px",
                    fontWeight: 700,
                    letterSpacing: "0.07em",
                    color: accentColor,
                  }}
                >
                  {`${tempStyle.shortLabel.toUpperCase()} · ${eventBadge}`}
                </span>
              </div>
            </div>

            {/* Yrityksen nimi skaalattuna ja keskitettynä turva-alueelle */}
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
              {card.companyName}
            </div>

            {/* Lämpötila-asteikkokortti: numero ja tilatieto selkeästi keskellä */}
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
                    {`${card.temperature}°`}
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
                  {tempStyle.shortLabel}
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

            {/* Tiivis uutisotsikko ja tiivistelmä */}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "12px",
                borderLeft: "4px solid #334155",
                paddingLeft: "24px",
                paddingTop: "4px",
                paddingBottom: "4px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  fontSize: "36px",
                  fontWeight: 700,
                  lineHeight: 1.25,
                  color: "#F8FAFC",
                }}
              >
                {headlineText}
              </div>
              {summaryText && (
                <div
                  style={{
                    display: "flex",
                    fontSize: "26px",
                    fontWeight: 400,
                    lineHeight: 1.4,
                    color: "#CBD5E1",
                  }}
                >
                  {summaryText}
                </div>
              )}
            </div>
          </div>

          {/* ALATUNNISTE: Lähde, päivämäärä ja korostettu CTA 888 px turva-alueella */}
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
                <span style={{ fontWeight: 600 }}>{card.sourceName}</span>
              </div>
              <span style={{ color: "#CBD5E1", fontWeight: 600 }}>
                {formattedDate}
              </span>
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
      ),
      {
        width: CARD_WIDTH,
        height: CARD_HEIGHT,
        fonts,
      }
    );

    // Materiaalista PNG-puskuri ennen vastaamista, jotta renderöintivirhe palauttaa HTTP 500 eikä rikkinäistä kuvaa
    const pngBuffer = await image.arrayBuffer();
    const headerBytes = new Uint8Array(pngBuffer, 0, Math.min(8, pngBuffer.byteLength));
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
        "Cache-Control": "public, max-age=60",
      },
    });
  } catch (err) {
    console.error("[IG Card] Kuvakortin generointi epäonnistui:", err);
    return NextResponse.json(
      { error: "Kuvakortin generointi epäonnistui." },
      { status: 500 }
    );
  }
}
