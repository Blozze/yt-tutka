import { NextResponse } from "next/server";
import { cleanTextForCaption } from "@/lib/instagram-caption";
import { formatShortCompanyName } from "@/lib/seo";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { formatFinnishDate, getTempStyle } from "@/lib/temperature";
import type { SignalEventType } from "@/types/database";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const GRAPH_API_VERSION = "v21.0";
const GRAPH_API_BASE = `https://graph.facebook.com/${GRAPH_API_VERSION}`;
const META_FETCH_TIMEOUT_MS = 20_000;
const STATUS_POLL_INTERVAL_MS = 2_000;
const MAX_STATUS_POLL_ATTEMPTS = 12; // 12 * 2 s = 24 s
const LOOKBACK_DAYS = 7;
const MONTHLY_LOOKBACK_DAYS = 30;
const MIN_LOOKBACK_DAYS = 1;
const MAX_LOOKBACK_DAYS = 90;
const MIN_WEEKLY_SEVERITY = 50;
const MIN_COMPANIES_FOR_CAROUSEL = 2;
const MAX_COMPANIES_IN_CAROUSEL = 5;
const WEEKLY_HASHTAGS =
  "#yttutka #muutosneuvottelut #ytneuvottelut #työelämä #suomi";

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

interface JoinedCompany {
  id: string;
  name: string;
  slug: string;
  industry: string;
  current_temp: number;
  status_label: string;
}

interface WeeklySignalRow {
  id: string;
  company_id: string;
  title: string;
  ai_summary: string;
  source_name: string;
  event_type: SignalEventType;
  severity: number;
  published_at: string;
  companies: JoinedCompany | JoinedCompany[] | null;
}

interface ResolvedWeeklySignal {
  id: string;
  company_id: string;
  title: string;
  ai_summary: string;
  source_name: string;
  event_type: SignalEventType;
  severity: number;
  published_at: string;
  company: JoinedCompany;
}

interface MetaGraphErrorPayload {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    fbtrace_id?: string;
  };
}

interface MetaCreateMediaResponse extends MetaGraphErrorPayload {
  id?: string;
}

interface MetaContainerStatusResponse extends MetaGraphErrorPayload {
  id?: string;
  status_code?: "EXPIRED" | "ERROR" | "FINISHED" | "IN_PROGRESS" | "PUBLISHED";
  status?: string;
}

type ContainerPollResult =
  | {
      ready: true;
      reason: "finished";
      statusCode: "FINISHED";
      attempts: number;
    }
  | {
      ready: false;
      reason: "error" | "timeout" | "api_error";
      statusCode: string | null;
      attempts: number;
      errorDetail: ReturnType<typeof formatMetaError>;
    };

const WEEKLY_SIGNAL_SELECT =
  "id, company_id, title, ai_summary, source_name, event_type, severity, published_at, companies!inner(id, name, slug, industry, current_temp, status_label)";

function jsonUtf8(body: unknown, status = 200): NextResponse {
  return new NextResponse(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
    },
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isAuthorized(request: Request): boolean {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) {
    return true;
  }
  const authHeader = request.headers.get("authorization");
  return authHeader === `Bearer ${cronSecret}`;
}

function getPublicBaseUrl(): string {
  const configured =
    process.env.NEXT_PUBLIC_SITE_URL?.trim() ||
    process.env.SITE_URL?.trim() ||
    "https://yt-tutka.fi";
  return configured.replace(/\/+$/, "");
}

function unwrapCompany(
  raw: JoinedCompany | JoinedCompany[] | null
): JoinedCompany | null {
  if (!raw) return null;
  return Array.isArray(raw) ? (raw[0] ?? null) : raw;
}

function toResolvedSignal(row: WeeklySignalRow): ResolvedWeeklySignal | null {
  const company = unwrapCompany(row.companies);
  if (!company) return null;
  return {
    id: row.id,
    company_id: row.company_id || company.id,
    title: row.title,
    ai_summary: row.ai_summary,
    source_name: row.source_name,
    event_type: row.event_type,
    severity: row.severity,
    published_at: row.published_at,
    company,
  };
}

/**
 * Laskee kuluvan ISO-8601-viikkotunnuksen (`YYYY-WXX`), kuukauden tiedot ja
 * halutun päivämäärävälin Suomen aikavyöhykkeessä (Europe/Helsinki).
 */
function getHelsinkiRecapInfo(
  mode: RecapMode,
  days: number,
  now = new Date()
): {
  year: number;
  month: number;
  monthGenitive: string;
  isoYear: number;
  isoWeek: number;
  isoWeekKey: string;
  weekKey: string;
  dateRange: string;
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

  const localUtcDate = new Date(Date.UTC(year, month - 1, day));
  const dayNum = localUtcDate.getUTCDay() || 7; // Ma = 1 .. Su = 7
  const thursday = new Date(localUtcDate.getTime());
  thursday.setUTCDate(thursday.getUTCDate() + 4 - dayNum);

  const isoYear = thursday.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const isoWeek = Math.ceil(
    ((thursday.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7
  );
  const isoWeekKey = `${isoYear}-W${String(isoWeek).padStart(2, "0")}`;
  const monthGenitive =
    FINNISH_MONTH_GENITIVES[Math.max(0, Math.min(11, month - 1))] ?? "Kuukauden";

  const weekKey =
    mode === "monthly"
      ? `${year}-M${String(month).padStart(2, "0")}`
      : days !== LOOKBACK_DAYS
        ? `${isoWeekKey}-${days}d`
        : isoWeekKey;

  const spanDays = Math.max(1, days) - 1;
  const rangeStart = new Date(localUtcDate.getTime() - spanDays * 86_400_000);
  const fmtFiDayMonth = (d: Date) => `${d.getUTCDate()}.${d.getUTCMonth() + 1}.`;
  const dateRange = `${fmtFiDayMonth(rangeStart)}–${fmtFiDayMonth(localUtcDate)}`;

  return {
    year,
    month,
    monthGenitive,
    isoYear,
    isoWeek,
    isoWeekKey,
    weekKey,
    dateRange,
  };
}

function parseRecapQuery(request: Request): { mode: RecapMode; days: number } {
  const { searchParams } = new URL(request.url);
  const rawMode = searchParams.get("mode")?.trim().toLowerCase();
  const mode: RecapMode = rawMode === "monthly" ? "monthly" : "weekly";
  const defaultDays =
    mode === "monthly" ? MONTHLY_LOOKBACK_DAYS : LOOKBACK_DAYS;

  const rawDays = searchParams.get("days")?.trim();
  const parsedDays = rawDays ? Number.parseInt(rawDays, 10) : Number.NaN;
  const days = Number.isFinite(parsedDays)
    ? Math.max(MIN_LOOKBACK_DAYS, Math.min(MAX_LOOKBACK_DAYS, parsedDays))
    : defaultDays;

  return { mode, days };
}

function formatMetaError(
  stage: string,
  httpStatus: number,
  payload: MetaGraphErrorPayload | null,
  rawText?: string
) {
  const metaErr = payload?.error;
  return {
    stage,
    http_status: httpStatus,
    message:
      metaErr?.message ||
      rawText?.slice(0, 300) ||
      `Meta Graph API palautti HTTP ${httpStatus}`,
    type: metaErr?.type ?? null,
    code: metaErr?.code ?? null,
    error_subcode: metaErr?.error_subcode ?? null,
    fbtrace_id: metaErr?.fbtrace_id ?? null,
  };
}

class WeeklyPublishError extends Error {
  httpStatus: number;
  metaError?: ReturnType<typeof formatMetaError>;

  constructor(
    message: string,
    httpStatus = 502,
    metaError?: ReturnType<typeof formatMetaError>
  ) {
    super(message);
    this.name = "WeeklyPublishError";
    this.httpStatus = httpStatus;
    this.metaError = metaError;
  }
}

async function fetchMetaJson<T>(
  url: string,
  init: RequestInit
): Promise<{ ok: boolean; status: number; data: T | null; rawText: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), META_FETCH_TIMEOUT_MS);

  try {
    const res = await fetch(url, {
      ...init,
      signal: controller.signal,
      cache: "no-store",
    });
    const rawText = await res.text();
    let data: T | null = null;
    try {
      data = rawText ? (JSON.parse(rawText) as T) : null;
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data, rawText };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Pollaa Meta Graph API:n mediakontin tilaa 2 s välein enintään 12 kertaa (24 s).
 * Palauttaa ready: true VAIN kun status_code === "FINISHED".
 */
async function waitForContainerFinished(
  creationId: string,
  accessToken: string,
  stageLabel: string
): Promise<ContainerPollResult> {
  let lastStatusCode: string | null = null;
  let lastRawText = "";
  let lastHttpStatus = 200;

  for (let attempt = 1; attempt <= MAX_STATUS_POLL_ATTEMPTS; attempt++) {
    await sleep(STATUS_POLL_INTERVAL_MS);

    const statusUrl = `${GRAPH_API_BASE}/${encodeURIComponent(
      creationId
    )}?fields=status_code,status&access_token=${encodeURIComponent(
      accessToken
    )}`;

    const res = await fetchMetaJson<MetaContainerStatusResponse>(statusUrl, {
      method: "GET",
    });

    lastHttpStatus = res.status;
    lastRawText = res.rawText;

    if (!res.ok) {
      const detail = formatMetaError(
        stageLabel,
        res.status,
        res.data,
        res.rawText
      );
      return {
        ready: false,
        reason: "api_error",
        statusCode: lastStatusCode,
        attempts: attempt,
        errorDetail: detail,
      };
    }

    lastStatusCode = res.data?.status_code ?? null;

    if (lastStatusCode === "FINISHED") {
      return {
        ready: true,
        reason: "finished",
        statusCode: "FINISHED",
        attempts: attempt,
      };
    }

    if (lastStatusCode === "ERROR" || lastStatusCode === "EXPIRED") {
      const detail = formatMetaError(
        stageLabel,
        res.status,
        {
          error: {
            message:
              res.data?.status ||
              `Mediakontin käsittely päättyi virhetilaan ${lastStatusCode}`,
          },
        },
        res.rawText
      );
      return {
        ready: false,
        reason: "error",
        statusCode: lastStatusCode,
        attempts: attempt,
        errorDetail: detail,
      };
    }
  }

  const timeoutDetail = formatMetaError(
    `${stageLabel}_timeout`,
    lastHttpStatus,
    {
      error: {
        message: `Mediakontti ei valmistunut FINISHED-tilaan ${
          (MAX_STATUS_POLL_ATTEMPTS * STATUS_POLL_INTERVAL_MS) / 1000
        } sekunnin kuluessa (viimeisin tila: ${lastStatusCode ?? "tuntematon"}).`,
      },
    },
    lastRawText
  );

  return {
    ready: false,
    reason: "timeout",
    statusCode: lastStatusCode,
    attempts: MAX_STATUS_POLL_ATTEMPTS,
    errorDetail: timeoutDetail,
  };
}

function getBusiestIndustry(signals: ResolvedWeeklySignal[]): string {
  const counts = new Map<string, { count: number; maxSeverity: number }>();

  for (const sig of signals) {
    const industry = cleanTextForCaption(sig.company.industry || "");
    if (!industry) continue;
    const prev = counts.get(industry) ?? { count: 0, maxSeverity: 0 };
    counts.set(industry, {
      count: prev.count + 1,
      maxSeverity: Math.max(prev.maxSeverity, sig.severity),
    });
  }

  let bestIndustry = "Työmarkkinat";
  let bestCount = -1;
  let bestSeverity = -1;

  for (const [industry, stats] of counts.entries()) {
    if (
      stats.count > bestCount ||
      (stats.count === bestCount && stats.maxSeverity > bestSeverity)
    ) {
      bestIndustry = industry;
      bestCount = stats.count;
      bestSeverity = stats.maxSeverity;
    }
  }

  return bestIndustry;
}

function buildWeeklyCaption(params: {
  mode: RecapMode;
  week: number;
  year: number;
  monthGenitive: string;
  items: ResolvedWeeklySignal[];
}): string {
  const { mode, week, year, monthGenitive, items } = params;

  const rankedLines = items.map((item, idx) => {
    const cleanCompany = cleanTextForCaption(
      formatShortCompanyName(item.company.name) || item.company.name
    );
    const temp = Math.max(
      0,
      Math.min(100, Math.round(item.company.current_temp))
    );
    return `${idx + 1}. ${cleanCompany} — ${temp}°`;
  });

  const headline =
    mode === "monthly"
      ? `📊 ${monthGenitive} YT-katsaus ${year}: ${items.length} työnantajaa seurannassa`
      : `📊 Viikon YT-katsaus (VK ${week}): ${items.length} työnantajaa seurannassa`;

  const sections = [
    headline,
    rankedLines.join("\n"),
    [
      "🔎 Tarkista kaikkien työnantajien YT-lämpötilat, signaalit ja historia: yt-tutka.fi (linkki biossa).",
      "Tallenna julkaisu talteen, jaa työkaverille ja seuraa @yt.tutka — uusi katsaus joka sunnuntai.",
    ].join("\n"),
    WEEKLY_HASHTAGS,
  ];

  return sections.join("\n\n").slice(0, 2200);
}

async function releaseWeeklyLock(weekKey: string, reason: string): Promise<void> {
  try {
    const supabase = createAdminSupabaseClient();
    const { error } = await supabase
      .from("ig_weekly_posts")
      .delete()
      .eq("week_key", weekKey);

    if (error) {
      console.error(
        "[IG Weekly Cron] Viikkolukon poisto epäonnistui:",
        JSON.stringify({ week_key: weekKey, reason, error: error.message })
      );
    } else {
      console.info(
        "[IG Weekly Cron] Viikkolukko vapautettu:",
        JSON.stringify({ week_key: weekKey, reason })
      );
    }
  } catch (err) {
    console.error(
      "[IG Weekly Cron] Poikkeus viikkolukon poistossa:",
      JSON.stringify({
        week_key: weekKey,
        reason,
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }
}

async function runWeeklyCarouselPublish(request: Request): Promise<NextResponse> {
  if (!isAuthorized(request)) {
    return jsonUtf8({ ok: false, error: "Unauthorized" }, 401);
  }

  const igUserId = process.env.IG_USER_ID?.trim();
  const igAccessToken = process.env.IG_ACCESS_TOKEN?.trim();

  if (!igUserId || !igAccessToken) {
    console.error(
      "[IG Weekly Cron] Ympäristömuuttujat IG_USER_ID ja/tai IG_ACCESS_TOKEN puuttuvat."
    );
    return jsonUtf8(
      {
        ok: false,
        error:
          "IG_USER_ID ja IG_ACCESS_TOKEN -ympäristömuuttujat vaaditaan Instagram-julkaisuun.",
      },
      500
    );
  }

  const supabase = createAdminSupabaseClient();
  const { mode, days } = parseRecapQuery(request);
  const { year, monthGenitive, isoWeek, weekKey, dateRange } =
    getHelsinkiRecapInfo(mode, days);

  console.log(
    "[IG Weekly Cron] Käynnistetään ajo:",
    JSON.stringify({ mode, days, week_key: weekKey, date_range: dateRange })
  );

  let weekLocked = false;
  let publishedSuccessfully = false;

  try {
    // 1. Tarkista onko jaksolle jo julkaistu katsaus
    const { data: existingPost, error: existingError } = await supabase
      .from("ig_weekly_posts")
      .select("week_key, ig_media_id")
      .eq("week_key", weekKey)
      .maybeSingle();

    if (existingError) {
      console.error(
        "[IG Weekly Cron] ig_weekly_posts-tarkistus epäonnistui:",
        existingError.message
      );
      return jsonUtf8(
        {
          ok: false,
          error: `Viikkotarkistus epäonnistui: ${existingError.message}`,
        },
        500
      );
    }

    if (existingPost) {
      console.log(
        "[IG Weekly Cron] Ohitettu (skipped):",
        JSON.stringify({
          reason: "already_posted",
          mode,
          days,
          week_key: weekKey,
          ig_media_id: existingPost.ig_media_id ?? null,
        })
      );
      return jsonUtf8({
        ok: true,
        skipped: true,
        reason: "already_posted",
        mode,
        days,
        week_key: weekKey,
        ig_media_id: existingPost.ig_media_id ?? null,
      });
    }

    // 2. Hae viimeisen `days` päivän signaalit (severity >= 50)
    const lookbackIso = new Date(
      Date.now() - days * 24 * 60 * 60 * 1000
    ).toISOString();

    const { data: rawRows, error: signalsError } = await supabase
      .from("signals")
      .select(WEEKLY_SIGNAL_SELECT)
      .gte("published_at", lookbackIso)
      .gte("severity", MIN_WEEKLY_SEVERITY)
      .order("severity", { ascending: false })
      .order("published_at", { ascending: false })
      .limit(250);

    if (signalsError) {
      console.error(
        "[IG Weekly Cron] Signaalien haku epäonnistui:",
        signalsError.message
      );
      return jsonUtf8(
        {
          ok: false,
          error: `Viikon signaalien haku epäonnistui: ${signalsError.message}`,
        },
        500
      );
    }

    const resolvedSignals: ResolvedWeeklySignal[] = [];
    for (const row of rawRows ?? []) {
      const mapped = toResolvedSignal(row as unknown as WeeklySignalRow);
      if (mapped) {
        resolvedSignals.push(mapped);
      }
    }

    // Järjestä: vakavuus laskeva, sitten uusin
    resolvedSignals.sort((a, b) => {
      if (b.severity !== a.severity) return b.severity - a.severity;
      return (
        new Date(b.published_at).getTime() - new Date(a.published_at).getTime()
      );
    });

    // Yksi korkeimman vakavuuden signaali per company_id
    const bestByCompany = new Map<string, ResolvedWeeklySignal>();
    for (const sig of resolvedSignals) {
      if (!bestByCompany.has(sig.company_id)) {
        bestByCompany.set(sig.company_id, sig);
      }
    }

    const allActiveCompanies = Array.from(bestByCompany.values());

    if (allActiveCompanies.length < MIN_COMPANIES_FOR_CAROUSEL) {
      console.log(
        "[IG Weekly Cron] Ohitettu (skipped):",
        JSON.stringify({
          reason: "too_few_signals",
          mode,
          days,
          week_key: weekKey,
          company_count: allActiveCompanies.length,
        })
      );
      return jsonUtf8({
        ok: true,
        skipped: true,
        reason: "too_few_signals",
        mode,
        days,
        week_key: weekKey,
        company_count: allActiveCompanies.length,
      });
    }

    const getNormalizedTemp = (temp: number) =>
      Math.max(0, Math.min(100, Math.round(temp)));

    // Järjestä ehdokasyritykset ennen Top 5 -rajausta: nykyinen lämpötila DESC, severity DESC, published_at DESC
    allActiveCompanies.sort((a, b) => {
      const tempDiff =
        getNormalizedTemp(b.company.current_temp) -
        getNormalizedTemp(a.company.current_temp);
      if (tempDiff !== 0) return tempDiff;
      if (b.severity !== a.severity) return b.severity - a.severity;
      return (
        new Date(b.published_at).getTime() - new Date(a.published_at).getTime()
      );
    });

    const topCompanies = allActiveCompanies.slice(0, MAX_COMPANIES_IN_CAROUSEL);
    const criticalCompaniesCount = allActiveCompanies.filter(
      (item) => getNormalizedTemp(item.company.current_temp) >= 80
    ).length;
    const busiestIndustry = getBusiestIndustry(resolvedSignals);

    // 3. Lukitse jakso etukäteen ennen Meta Graph API -kutsuja
    const { error: lockInsertError } = await supabase
      .from("ig_weekly_posts")
      .insert({
        week_key: weekKey,
        companies_count: topCompanies.length,
      });

    if (lockInsertError) {
      if (lockInsertError.code === "23505") {
        console.log(
          "[IG Weekly Cron] Ohitettu (skipped):",
          JSON.stringify({
            reason: "already_posted",
            mode,
            days,
            week_key: weekKey,
          })
        );
        return jsonUtf8({
          ok: true,
          skipped: true,
          reason: "already_posted",
          mode,
          days,
          week_key: weekKey,
        });
      }
      console.error(
        "[IG Weekly Cron] Viikkolukon luonti epäonnistui:",
        lockInsertError.message
      );
      return jsonUtf8(
        {
          ok: false,
          error: `Viikkolukon tallennus epäonnistui: ${lockInsertError.message}`,
        },
        500
      );
    }

    weekLocked = true;

    // 4. Rakenna karusellin diojen kuva-URL:t (kansi + 2–5 yritysdiaa + CTA-dia)
    const baseUrl = getPublicBaseUrl();
    const cacheBust = String(Date.now());
    const monthlyBadge =
      mode === "monthly"
        ? `${monthGenitive.toUpperCase()} YT-KATSAUS • ${year}`
        : null;

    const appendModeParams = (params: URLSearchParams) => {
      if (mode === "monthly") {
        params.set("mode", "monthly");
        params.set("days", String(days));
      } else if (days !== LOOKBACK_DAYS) {
        params.set("days", String(days));
      }
    };

    const coverParams = new URLSearchParams({
      slide: "cover",
      week: String(isoWeek),
      dateRange,
      activeCount: String(allActiveCompanies.length),
      criticalCount: String(criticalCompaniesCount),
      topIndustry: busiestIndustry,
      count: String(topCompanies.length),
      t: cacheBust,
    });
    appendModeParams(coverParams);
    if (monthlyBadge) {
      coverParams.set("badge", monthlyBadge);
    }

    const itemUrls = topCompanies.map((item, idx) => {
      const temp = Math.max(
        0,
        Math.min(100, Math.round(item.company.current_temp))
      );
      const isConcluded = item.event_type === "layoff_end";
      const statusText = getTempStyle(temp, isConcluded).shortLabel;
      const shortCompanyName = cleanTextForCaption(
        formatShortCompanyName(item.company.name) || item.company.name
      );
      const cleanHeadline = cleanTextForCaption(
        item.title || item.ai_summary || ""
      );
      const cleanSource = cleanTextForCaption(item.source_name || "YT-tutka.fi");

      const itemParams = new URLSearchParams({
        slide: "item",
        rank: `#${idx + 1}`,
        company: shortCompanyName,
        industry: cleanTextForCaption(item.company.industry || "Työmarkkinat"),
        temp: String(temp),
        status: statusText,
        eventType: item.event_type,
        title: cleanHeadline,
        source: cleanSource,
        date: formatFinnishDate(item.published_at),
        t: cacheBust,
      });
      appendModeParams(itemParams);

      return `${baseUrl}/api/ig/weekly?${itemParams.toString()}`;
    });

    const ctaParams = new URLSearchParams({
      slide: "cta",
      week: String(isoWeek),
      t: cacheBust,
    });
    appendModeParams(ctaParams);
    if (monthlyBadge) {
      ctaParams.set("badge", monthlyBadge);
    }

    const slideUrls = [
      `${baseUrl}/api/ig/weekly?${coverParams.toString()}`,
      ...itemUrls,
      `${baseUrl}/api/ig/weekly?${ctaParams.toString()}`,
    ];

    // 5. Vaihe 1: Luo lapsikontit (ilman caption-kenttää, is_carousel_item=true)
    const childIds: string[] = [];
    for (let i = 0; i < slideUrls.length; i++) {
      const imageUrl = slideUrls[i];
      const childBody = new URLSearchParams({
        image_url: imageUrl,
        is_carousel_item: "true",
        access_token: igAccessToken,
      });

      const childRes = await fetchMetaJson<MetaCreateMediaResponse>(
        `${GRAPH_API_BASE}/${encodeURIComponent(igUserId)}/media`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: childBody.toString(),
        }
      );

      if (!childRes.ok || !childRes.data?.id) {
        const metaError = formatMetaError(
          `carousel_child_create_${i + 1}`,
          childRes.status,
          childRes.data,
          childRes.rawText
        );
        throw new WeeklyPublishError(
          `Karusellin lapsikontin #${i + 1} luonti epäonnistui Metassa.`,
          502,
          metaError
        );
      }

      childIds.push(childRes.data.id);
    }

    // 6. Vaihe 2: Pollaa jokainen lapsikontti FINISHED-tilaan (rinnakkain 2 s välein, max 12 yritystä)
    const childPolls = await Promise.all(
      childIds.map((childId, idx) =>
        waitForContainerFinished(
          childId,
          igAccessToken,
          `carousel_child_status_${idx + 1}`
        )
      )
    );

    const failedChildIdx = childPolls.findIndex((p) => !p.ready);
    if (failedChildIdx !== -1) {
      const failed = childPolls[failedChildIdx];
      throw new WeeklyPublishError(
        `Karusellin lapsikontti #${failedChildIdx + 1} ei valmistunut FINISHED-tilaan.`,
        502,
        !failed.ready ? failed.errorDetail : undefined
      );
    }

    // 7. Vaihe 3: Luo karusellin pääkontti (media_type=CAROUSEL, children, caption)
    const caption = buildWeeklyCaption({
      mode,
      week: isoWeek,
      year,
      monthGenitive,
      items: topCompanies,
    });

    const parentBody = new URLSearchParams({
      media_type: "CAROUSEL",
      children: childIds.join(","),
      caption,
      access_token: igAccessToken,
    });

    const parentRes = await fetchMetaJson<MetaCreateMediaResponse>(
      `${GRAPH_API_BASE}/${encodeURIComponent(igUserId)}/media`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: parentBody.toString(),
      }
    );

    if (!parentRes.ok || !parentRes.data?.id) {
      const metaError = formatMetaError(
        "carousel_parent_create",
        parentRes.status,
        parentRes.data,
        parentRes.rawText
      );
      throw new WeeklyPublishError(
        "Karusellin pääkontin luonti epäonnistui Metassa.",
        502,
        metaError
      );
    }

    const parentCreationId = parentRes.data.id;

    // 8. Vaihe 4: Pollaa pääkontti FINISHED-tilaan ja julkaise media_publish-kutsulla
    const parentPoll = await waitForContainerFinished(
      parentCreationId,
      igAccessToken,
      "carousel_parent_status"
    );

    if (!parentPoll.ready) {
      throw new WeeklyPublishError(
        "Karusellin pääkontti ei valmistunut FINISHED-tilaan.",
        502,
        parentPoll.errorDetail
      );
    }

    const publishBody = new URLSearchParams({
      creation_id: parentCreationId,
      access_token: igAccessToken,
    });

    const publishRes = await fetchMetaJson<MetaCreateMediaResponse>(
      `${GRAPH_API_BASE}/${encodeURIComponent(igUserId)}/media_publish`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: publishBody.toString(),
      }
    );

    if (!publishRes.ok || !publishRes.data?.id) {
      const metaError = formatMetaError(
        "carousel_media_publish",
        publishRes.status,
        publishRes.data,
        publishRes.rawText
      );
      throw new WeeklyPublishError(
        "Karusellin julkaisu (media_publish) epäonnistui Metassa.",
        502,
        metaError
      );
    }

    const mediaId = publishRes.data.id;
    publishedSuccessfully = true;

    // 9. Päivitä julkaistu ig_media_id tauluun ig_weekly_posts
    const { error: updateError } = await supabase
      .from("ig_weekly_posts")
      .update({ ig_media_id: mediaId })
      .eq("week_key", weekKey);

    if (updateError) {
      console.warn(
        "[IG Weekly Cron] Karuselli julkaistu, mutta ig_media_id-päivitys epäonnistui:",
        JSON.stringify({
          mode,
          days,
          week_key: weekKey,
          media_id: mediaId,
          error: updateError.message,
        })
      );
    }

    console.log(
      "[IG Weekly Cron] Julkaistu (published):",
      JSON.stringify({
        mode,
        days,
        week_key: weekKey,
        date_range: dateRange,
        ig_media_id: mediaId,
        slides: slideUrls.length,
        companies: topCompanies.map((c) => c.company.name),
      })
    );

    return jsonUtf8({
      ok: true,
      published: true,
      mode,
      days,
      week_key: weekKey,
      date_range: dateRange,
      ig_media_id: mediaId,
      parent_creation_id: parentCreationId,
      child_creation_ids: childIds,
      slides_count: slideUrls.length,
      companies: topCompanies.map((item, idx) => ({
        rank: idx + 1,
        name: item.company.name,
        temperature: item.company.current_temp,
        severity: item.severity,
      })),
      ...(updateError ? { db_update_warning: updateError.message } : {}),
    });
  } catch (err) {
    if (weekLocked && !publishedSuccessfully) {
      await releaseWeeklyLock(
        weekKey,
        err instanceof Error ? err.message : "publish_failed"
      );
    }

    if (err instanceof WeeklyPublishError) {
      console.error(
        "[IG Weekly Cron] Karusellin julkaisu epäonnistui:",
        JSON.stringify({
          week_key: weekKey,
          error: err.message,
          meta_error: err.metaError ?? null,
        })
      );
      return jsonUtf8(
        {
          ok: false,
          week_key: weekKey,
          error: err.message,
          ...(err.metaError ? { meta_error: err.metaError } : {}),
        },
        err.httpStatus
      );
    }

    const message = err instanceof Error ? err.message : String(err);
    console.error("[IG Weekly Cron] Odottamaton virhe:", err);
    return jsonUtf8(
      {
        ok: false,
        week_key: weekKey,
        error: `Odottamaton virhe viikkokatsauksen julkaisussa: ${message}`,
      },
      500
    );
  }
}

export async function POST(request: Request) {
  return runWeeklyCarouselPublish(request);
}

export async function GET(request: Request) {
  return runWeeklyCarouselPublish(request);
}
