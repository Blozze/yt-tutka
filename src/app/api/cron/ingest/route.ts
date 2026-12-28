import { NextResponse } from "next/server";
import Parser from "rss-parser";
import { GoogleGenAI, Type } from "@google/genai";
import {
  buildRssSources,
  matchesLaborKeywords,
  type FeedSource,
} from "@/lib/sources";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { fetchAllCompanies } from "@/lib/supabase/companies";
import { recalculateCompanyTemp } from "@/lib/supabase/rpc";
import { sendSignalAlertEmail } from "@/lib/email";
import {
  calibrateSignalSeverity,
  resolveEffectiveEventType,
} from "@/lib/scoring";
import {
  INDUSTRIES,
  SIGNAL_EVENT_TYPES,
  type Industry,
  type SignalEventType,
  type SignalSourceType,
} from "@/types/database";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const FEED_TIMEOUT_MS = 10_000;
const PRH_TIMEOUT_MS = 8_000;
const GOOGLE_NEWS_DELAY_MS = 900; // 800–1000 ms viive Google News RSS -kutsujen välillä (Cloud Run 429-suoja)
const DEFAULT_LIMIT = 40;
const MAX_LIMIT = 60;
const GEMINI_BATCH_SIZE = 20; // 20 uutista / erä -> vain 2 Gemini-kutsua per 40 uutista
const BATCH_PAUSE_MS = 700;
const RETRY_DELAYS_MS = [3_000, 6_000]; // 2 uudelleenyritystä: 3s / 6s
const DEDUP_WINDOW_DAYS = 14;
const ALERT_SEVERITY_THRESHOLD = 50; // Koholla / ennakkosignaali / aktiiviset muutosneuvottelut
const ALERT_COOLDOWN_MS = 24 * 60 * 60 * 1000;

// Ensisijainen malliketju + varalla uudempi flash-lite, jos 2.5/2.0 palauttaa 404 uudella avaimella
const GEMINI_MODEL_CHAIN = Array.from(
  new Set(
    [
      process.env.GEMINI_MODEL || "gemini-2.5-flash",
      process.env.GEMINI_FALLBACK_MODEL || "gemini-2.5-flash-lite",
      "gemini-2.0-flash",
      "gemini-3.5-flash-lite",
      "gemini-flash-lite-latest",
    ].filter(Boolean)
  )
);

interface CandidateArticle {
  source_url: string;
  title: string;
  snippet: string;
  publishedAt: string;
  sourceName: string;
  sourceType: SignalSourceType;
}

interface GeminiAnalysisItem {
  source_url: string;
  is_relevant: boolean;
  confidence: number;
  matched_slug: string | null;
  unmatched_company_name: string | null;
  suggested_industry: string | null;
  event_type: SignalEventType;
  severity: number;
  ai_summary: string;
}

interface CompanyRecord {
  id: string;
  business_id: string;
  name: string;
  slug: string;
  aliases: string[];
  industry: string;
}

interface PrhYtjCompany {
  businessId?: { value?: string };
  endDate?: string;
  names?: Array<{
    name?: string;
    type?: string;
    endDate?: string;
    version?: number;
  }>;
  companyForms?: Array<{
    type?: string;
    endDate?: string;
    descriptions?: Array<{ languageCode?: string; description?: string }>;
  }>;
  mainBusinessLine?: {
    descriptions?: Array<{ languageCode?: string; description?: string }>;
  };
}

type RssCustomItem = Parser.Item & {
  source?: string | { _?: string; $?: { url?: string } };
};

const VALID_EVENT_TYPE_SET = new Set<string>(SIGNAL_EVENT_TYPES);
const VALID_INDUSTRY_SET = new Set<string>(INDUSTRIES);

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

function getErrorStatus(err: unknown): number | null {
  if (typeof err === "object" && err !== null) {
    const rec = err as Record<string, unknown>;
    if (typeof rec.status === "number") return rec.status;
    if (typeof rec.code === "number") return rec.code;
  }
  const text = `${err instanceof Error ? err.message : ""} ${String(err)}`;
  if (text.includes("503") || /UNAVAILABLE|high demand|overloaded/i.test(text)) {
    return 503;
  }
  if (text.includes("429") || /RESOURCE_EXHAUSTED|rate limit|quota/i.test(text)) {
    return 429;
  }
  if (text.includes("404") || /NOT_FOUND/i.test(text)) {
    return 404;
  }
  return null;
}

function isRetryableGeminiError(err: unknown): boolean {
  const status = getErrorStatus(err);
  if (status === 503 || status === 429) return true;
  const text = `${err instanceof Error ? err.message : ""} ${String(err)}`;
  return (
    text.includes("503") ||
    text.includes("429") ||
    text.includes("UNAVAILABLE")
  );
}

function isAuthorized(request: Request): boolean {
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) return false;
  const authHeader = request.headers.get("authorization");
  return authHeader === `Bearer ${cronSecret}`;
}

function parseDaysParam(request: Request): number {
  const raw = new URL(request.url).searchParams.get("days");
  if (!raw) return 7;
  const num = Number.parseInt(raw, 10);
  if (Number.isNaN(num)) return 7;
  return Math.min(90, Math.max(1, num));
}

function parseOffsetParam(request: Request): number {
  const raw = new URL(request.url).searchParams.get("offset");
  if (!raw) return 0;
  const num = Number.parseInt(raw, 10);
  if (Number.isNaN(num)) return 0;
  return Math.max(0, num);
}

function parseLimitParam(request: Request): number {
  const raw = new URL(request.url).searchParams.get("limit");
  if (!raw) return DEFAULT_LIMIT;
  const num = Number.parseInt(raw, 10);
  if (Number.isNaN(num)) return DEFAULT_LIMIT;
  return Math.min(MAX_LIMIT, Math.max(1, num));
}

function slugifyFinnish(input: string): string {
  return input
    .toLowerCase()
    .replace(/ä/g, "a")
    .replace(/ö/g, "o")
    .replace(/å/g, "a")
    .replace(/\b(oyj|oy|abp|ab|ky|ry|sr|plc|ltd)\b/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

function stripLegalSuffix(name: string): string {
  return name
    .replace(/\s+(Oyj|Oy|Abp|Ab|Ky|Plc|Ltd)$/i, "")
    .trim();
}

function inferIndustry(
  suggested: string | null | undefined,
  companyName: string,
  ytjBusinessLine?: string
): Industry {
  if (suggested && VALID_INDUSTRY_SET.has(suggested)) {
    return suggested as Industry;
  }

  const combined = `${companyName} ${ytjBusinessLine ?? ""}`.toLowerCase();
  if (
    /hyvinvointialue|yliopisto|ammattikorkeakoulu|kaupunki|kunta|virasto|opetushallitus|koulutus|valtio/.test(
      combined
    )
  ) {
    return "Julkinen & Koulutus";
  }
  if (
    /energia|sähkö|voima|terveys|lääke|hoiva|sairaala|apteekki|lataus/.test(
      combined
    )
  ) {
    return "Energia & Terveys";
  }
  if (
    /ohjelmisto|tietotekniik|tietoliikenne|it-|software|digital|cyber|pilvi|fujitsu|tele/.test(
      combined
    )
  ) {
    return "IT & Telekom";
  }
  if (/pankki|vakuutus|rahoitus|sijoitus|eläke/.test(combined)) {
    return "Rahoitus & Vakuutus";
  }
  if (/rakennus|rakentam|kuljetus|logistiik|liikenne|huolinta/.test(combined)) {
    return "Rakentaminen & Logistiikka";
  }
  if (/kauppa|myymälä|ravintola|hotelli|media|palvelu|siivous/.test(combined)) {
    return "Kauppa & Palvelut";
  }
  return "Teollisuus";
}

const FORBIDDEN_YTJ_NAME_REGEX =
  /(\basunto\s*oy\b|\bas\.?\s*oy\b|\bkiinteistö\s*oy\b|\bkoy\b|\basunto-osakeyhtiö\b|\bkiinteistöosakeyhtiö\b|\bammattiosasto\b|\br\.?\s*y\.?(?=\s|$)|\byhdistys\b|\bbostads\s*ab\b|\bfastighets\s*ab\b|\br\.?\s*f\.?(?=\s|$)|\btmi\b|\btoiminimi\b)/i;

const FORBIDDEN_YTJ_FORM_CODES = new Set([
  "AOY",
  "KOY",
  "RY",
  "TMI",
  "YEH",
  "2", // PRH YTJ v3: Asunto-osakeyhtiö
  "6", // PRH YTJ v3: Aatteellinen yhdistys
  "26", // PRH YTJ v3: Yksityinen elinkeinonharjoittaja (toiminimi)
]);

const FORBIDDEN_YTJ_FORM_DESC_REGEX =
  /(asunto-osakeyhtiö|kiinteistöosakeyhtiö|aatteellinen yhdistys|yhdistys|bostadsaktiebolag|fastighetsaktiebolag|ideell förening|yksityinen elinkeinonharjoittaja|enskild näringsidkare)/i;

const PUBLIC_SECTOR_ENTITY_REGEX =
  /(?<![\p{L}\p{N}_])(hyvinvointialue\p{L}*|kuntayhtymä\p{L}*|sairaanhoitopiiri\p{L}*|kaupunki|kaupungin|kaupungissa|kaupungilla|kunta|kunnan|kunnassa|yliopisto\p{L}*|ammattikorkeakoulu\p{L}*|virasto\p{L}*|soite(?:n|ssa|sta|lla|lta|lle)?|pirha(?:n|ssa|lla)?|varha(?:n|ssa|lla)?|pohde(?:n|ssa|lla)?|keusote\p{L}*|luvn|vake|vakehyva|siun\s+sote\p{L}*|eloisa\p{L}*|oma\s+häme\p{L}*|lapha\p{L}*|ekhva\p{L}*|kymenhva\p{L}*|hyvaks\p{L}*)(?![\p{L}\p{N}_])/iu;

const PRIVATE_COMPANY_FORM_CODES = new Set([
  "OY",
  "OYJ",
  "AB",
  "ABP",
  "KY",
  "AY",
  "TMI",
  "14", // Avoin yhtiö
  "15", // Kommandiittiyhtiö
  "16", // Osakeyhtiö
  "17", // Julkinen osakeyhtiö
  "26", // Yksityinen elinkeinonharjoittaja
]);

const GENERIC_ALIAS_BLOCKLIST = new Set([
  "hyvinvointialue",
  "sote",
  "metsä",
  "metsäyhtiö",
  "energia",
  "terveys",
  "kaupunki",
  "kunta",
  "kuntayhtymä",
  "yliopisto",
  "ammattikorkeakoulu",
  "sairaala",
  "pankki",
  "vakuutus",
  "rakennus",
  "logistiikka",
  "kauppa",
  "media",
  "valtio",
  "virasto",
  "opisto",
  "koulutus",
  "konserni",
  "yhtiö",
  "suomi",
  "finland",
  "group",
  "oy",
  "oyj",
  "ab",
  "abp",
  "ky",
  "ry",
  "tmi",
]);

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isGenericAlias(term: string): boolean {
  const normalized = term.trim().toLowerCase().replace(/\s+/g, " ");
  return !normalized || GENERIC_ALIAS_BLOCKLIST.has(normalized);
}

function isValidShortAlias(term: string): boolean {
  const cleaned = term.trim();
  if (isGenericAlias(cleaned)) return false;
  // Alle 4 merkin aliaksista hyväksytään vain tarkat isojen kirjainten viralliset lyhenteet (esim. VR, HUS, YIT, OP, DNA)
  return /^[A-ZÄÖÅ0-9]{2,3}$/.test(cleaned);
}

/**
 * Vaatii yrityksen nimen tai aliaksen osumalta kokonaisen sanan rajoja (word boundary),
 * jotta lyhenne (esim. "Soite") ei koskaan täsmää pidemmän sanan (esim. "Tasoite") sisään.
 * Hylkää alle 4 merkin aliakset sekä liian yleiset sanat (esim. "hyvinvointialue", "sote", "metsä")
 * ilman tarkkaa erisnimi- tai Y-tunnusvarmistusta.
 */
function matchesTermWithWordBoundary(text: string, term: string): boolean {
  const cleaned = term.trim();
  if (!cleaned || isGenericAlias(cleaned)) return false;

  if (cleaned.length < 4) {
    if (!isValidShortAlias(cleaned)) return false;
    const strictAcronymRegex = new RegExp(
      `(?<![\\p{L}\\p{N}_])${escapeRegExp(cleaned)}(?![\\p{L}\\p{N}_])`,
      "u"
    );
    return strictAcronymRegex.test(text);
  }

  const boundaryRegex = new RegExp(
    `(?<![\\p{L}\\p{N}_])${escapeRegExp(
      cleaned
    )}(?:n|in|en|an|än|ssa|ssä|sta|stä|lla|llä|lta|ltä|lle|ksi|seen|hin)?(?![\\p{L}\\p{N}_])`,
    "iu"
  );
  return boundaryRegex.test(text);
}

function hasBusinessIdMatch(
  text: string,
  businessId: string | null | undefined
): boolean {
  const cleaned = businessId?.trim();
  if (!cleaned) return false;
  const bidRegex = new RegExp(
    `(?<![\\p{L}\\p{N}_])${escapeRegExp(cleaned)}(?![\\p{L}\\p{N}_])`,
    "u"
  );
  return bidRegex.test(text);
}

function isPublicSectorCompany(
  company: Pick<CompanyRecord, "name" | "aliases" | "industry">
): boolean {
  if (company.industry === "Julkinen & Koulutus") return true;
  const combined = [company.name, ...(company.aliases ?? [])].join(" ");
  return PUBLIC_SECTOR_ENTITY_REGEX.test(combined);
}

/**
 * Varmistaa sanarajoilla, että uutisteksti käsittelee nimenomaisesti kohdistettua työnantajaa,
 * eikä julkisen sektorin hyvinvointialueen/kunnan uutista ole yhdistetty yksityiseen pienyritykseen.
 */
function verifyCompanyMatchForArticle(
  company: CompanyRecord,
  articleText: string
): { valid: boolean; reason?: string } {
  const hasBid = hasBusinessIdMatch(articleText, company.business_id);
  if (hasBid) {
    return { valid: true };
  }

  const articleMentionsPublicEmployer =
    PUBLIC_SECTOR_ENTITY_REGEX.test(articleText);
  const companyIsPublic = isPublicSectorCompany(company);

  if (articleMentionsPublicEmployer && !companyIsPublic) {
    const strippedName = stripLegalSuffix(company.name);
    const explicitFullPrivateNameMatch =
      (company.name.trim().length >= 4 &&
        matchesTermWithWordBoundary(articleText, company.name)) ||
      (strippedName.trim().length >= 4 &&
        matchesTermWithWordBoundary(articleText, strippedName));

    if (!explicitFullPrivateNameMatch) {
      return { valid: false, reason: "public_sector_vs_private_mismatch" };
    }
  }

  const candidateTerms = new Set<string>();
  if (company.name?.trim()) candidateTerms.add(company.name.trim());
  const stripped = stripLegalSuffix(company.name);
  if (stripped?.trim()) candidateTerms.add(stripped.trim());
  for (const alias of company.aliases ?? []) {
    if (alias?.trim()) candidateTerms.add(alias.trim());
  }

  for (const term of candidateTerms) {
    if (matchesTermWithWordBoundary(articleText, term)) {
      return { valid: true };
    }
  }

  return { valid: false, reason: "no_word_boundary_match" };
}

function sanitizeAliasesForDirectory(aliases: string[] | null | undefined): string[] {
  return (aliases ?? [])
    .map((a) => a.trim())
    .filter((a) => !isGenericAlias(a) && (a.length >= 4 || isValidShortAlias(a)));
}

function normalizeCompanyNameForMatch(name: string): string {
  return name
    .toLowerCase()
    .replace(/\b(oyj|oy|abp|ab|ky|plc|ltd|corp|corporation|inc)\b\.?/gi, " ")
    .replace(/[.,/()]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isForbiddenYtjEntity(
  company: PrhYtjCompany,
  primaryName: string
): boolean {
  if (FORBIDDEN_YTJ_NAME_REGEX.test(primaryName)) {
    return true;
  }

  const activeForms = (company.companyForms ?? []).filter((f) => !f.endDate);
  for (const form of activeForms) {
    const code = form.type?.trim().toUpperCase();
    if (code && FORBIDDEN_YTJ_FORM_CODES.has(code)) {
      return true;
    }
    const descriptions = form.descriptions ?? [];
    if (
      descriptions.some((d) =>
        FORBIDDEN_YTJ_FORM_DESC_REGEX.test(d.description ?? "")
      )
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Hakee suomalaisen työnantajan virallisen nimen ja Y-tunnuksen PRH:n avoimesta YTJ v3 -rajapinnasta.
 * Tiukat suodattimet:
 * 1. Hylkää asunto-/kiinteistöosakeyhtiöt, yhdistykset ja ammattiosastot (nimi + AOY/KOY/RY-muodot).
 * 2. Hylkää päättyneet yhtiöt ja päätoiminimet (`endDate` asetettu).
 * 3. Vaatii koko nimen tai kokonaisen alkusanan täsmäämisen (esim. "Tulli" ei täsmää "Tullimiesten").
 * 4. Priorisoi tarkimman nimiosuman sekä OYJ/OY-yhtiömuodot.
 */
async function lookupPrhYtjCompany(queryName: string): Promise<{
  business_id: string;
  official_name: string;
  display_name: string;
  business_line?: string;
} | null> {
  const cleanedQuery = queryName.trim();
  const normQuery = normalizeCompanyNameForMatch(cleanedQuery);
  // Hylkää alle 4 merkin haut PRH YTJ -rajapintaan ilman Y-tunnusta väärien pienyritysosumien estämiseksi
  if (normQuery.length < 4) return null;

  const queryIsPublicSector = PUBLIC_SECTOR_ENTITY_REGEX.test(cleanedQuery);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PRH_TIMEOUT_MS);

  try {
    const url = `https://avoindata.prh.fi/opendata-ytj-api/v3/companies?name=${encodeURIComponent(
      cleanedQuery
    )}`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "YT-tutka-bot/1.0 (+https://yt-tutka.fi)",
        Accept: "application/json",
      },
      cache: "no-store",
    });

    if (!res.ok) return null;
    const data = (await res.json()) as { companies?: PrhYtjCompany[] };
    const list = Array.isArray(data.companies) ? data.companies : [];
    if (list.length === 0) return null;

    let best: {
      score: number;
      business_id: string;
      official_name: string;
      business_line?: string;
    } | null = null;

    for (const c of list) {
      const bid = c.businessId?.value?.trim();
      if (!bid) continue;

      // 2. Hylkää yritykset, joiden toiminta on päättynyt
      if (c.endDate) continue;

      // Vaadi aktiivinen päätoiminimi (type === "1" eikä endDate asetettu)
      const primaryNameObj = (c.names ?? []).find(
        (n) => n.type === "1" && !n.endDate && n.name
      );
      const officialName = primaryNameObj?.name?.trim();
      if (!officialName) continue;

      // 1. Hylkää heti asunto-/kiinteistöyhtiöt, yhdistykset, toiminimet ja ammattiosastot
      if (isForbiddenYtjEntity(c, officialName)) continue;

      const activeForms = (c.companyForms ?? []).filter((f) => !f.endDate);

      // Estä julkisen sektorin (esim. hyvinvointialue / Soite) yhdistyminen yksityiseen yritykseen
      if (queryIsPublicSector) {
        const isPrivateForm =
          /\b(oyj|oy|abp|ab|ky|ay|tmi)\b/i.test(officialName) ||
          activeForms.some((f) => {
            const code = f.type?.trim().toUpperCase();
            return Boolean(code && PRIVATE_COMPANY_FORM_CODES.has(code));
          });
        if (isPrivateForm) continue;
      }

      // 3. Tiukka sanarajallinen nimivastaavuus päätoiminimeen (koko nimi tai kokonainen alkusana)
      const normOfficial = normalizeCompanyNameForMatch(officialName);
      if (!normOfficial) continue;

      let score = 0;
      const isExact = normOfficial === normQuery;
      const prefixBoundaryRegex = new RegExp(
        `^${escapeRegExp(normQuery)}(?:\\s|-)`,
        "iu"
      );
      const isWholeWordPrefix =
        normQuery.length >= 4 && prefixBoundaryRegex.test(normOfficial);

      if (isExact) {
        score += 140;
      } else if (isWholeWordPrefix) {
        // Suosi mahdollisimman läheistä nimiosumaa (vähemmän ylimääräisiä sanoja)
        const extraLength = Math.max(0, normOfficial.length - normQuery.length);
        score += Math.max(55, 90 - Math.floor(extraLength * 1.2));
      } else {
        // Pelkkä osittainen merkkijono sanan sisällä (esim. "Soite" -> "Tasoite", "Tulli" -> "Tullimiesten") ei kelpaa
        continue;
      }

      // 4. Suosi OYJ / OY -yhtiömuotoja sekä julkisia työnantajia
      const isOyj =
        /\b(oyj|abp)\b/i.test(officialName) ||
        activeForms.some((f) => f.type === "17" || f.type?.toUpperCase() === "OYJ");
      const isOy =
        /\b(oy|ab)\b/i.test(officialName) ||
        activeForms.some((f) => f.type === "16" || f.type?.toUpperCase() === "OY");

      if (isOyj) score += 30;
      else if (isOy) score += 18;
      else if (/hyvinvointialue|yliopisto|kaupunki/i.test(officialName)) {
        score += 20;
      }

      const fiDesc = c.mainBusinessLine?.descriptions?.find(
        (d) => d.languageCode === "1"
      )?.description;

      if (!best || score > best.score) {
        best = {
          score,
          business_id: bid,
          official_name: officialName,
          business_line: fiDesc,
        };
      }
    }

    if (!best) return null;

    const displayName =
      /hyvinvointialue|yliopisto|kaupunki/i.test(best.official_name)
        ? best.official_name
        : stripLegalSuffix(best.official_name) || best.official_name;

    return {
      business_id: best.business_id,
      official_name: best.official_name,
      display_name: displayName,
      business_line: best.business_line,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function extractSourceAndCleanTitle(
  rawTitle: string,
  item: RssCustomItem,
  feedSource: FeedSource
): { title: string; sourceName: string } {
  let title = rawTitle.trim();
  let sourceName = feedSource.name;

  if (feedSource.isGoogleNews) {
    const xmlSource =
      typeof item.source === "string"
        ? item.source.trim()
        : item.source?._?.trim();

    if (xmlSource) {
      sourceName = xmlSource;
      const suffix = ` - ${xmlSource}`;
      if (title.endsWith(suffix)) {
        title = title.slice(0, -suffix.length).trim();
      }
    } else {
      const lastDash = title.lastIndexOf(" - ");
      if (lastDash > 20 && title.length - lastDash < 40) {
        sourceName = title.slice(lastDash + 3).trim();
        title = title.slice(0, lastDash).trim();
      }
    }
  }

  return { title, sourceName };
}

async function fetchFeedWithTimeout(
  parser: Parser<Record<string, unknown>, RssCustomItem>,
  url: string,
  retryOn429 = false
): Promise<Parser.Output<RssCustomItem>> {
  const maxAttempts = retryOn429 ? 2 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FEED_TIMEOUT_MS);

    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          "User-Agent": "YT-tutka-bot/1.0 (+https://yt-tutka.fi)",
          Accept:
            "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
        },
        cache: "no-store",
      });

      if (res.status === 429 && attempt < maxAttempts) {
        clearTimeout(timer);
        await sleep(1_500);
        continue;
      }

      if (!res.ok) {
        throw new Error(`HTTP ${res.status} ${res.statusText}`);
      }

      const xml = await res.text();
      return await parser.parseString(xml);
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error("HTTP 429 Too Many Requests");
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

async function callGeminiModelOnce(
  ai: GoogleGenAI,
  modelName: string,
  prompt: string
): Promise<GeminiAnalysisItem[]> {
  const response = await ai.models.generateContent({
    model: modelName,
    contents: prompt,
    config: {
      temperature: 0.1,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          results: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                source_url: { type: Type.STRING },
                is_relevant: { type: Type.BOOLEAN },
                confidence: { type: Type.NUMBER },
                matched_slug: { type: Type.STRING, nullable: true },
                unmatched_company_name: { type: Type.STRING, nullable: true },
                suggested_industry: {
                  type: Type.STRING,
                  nullable: true,
                  enum: [...INDUSTRIES],
                },
                event_type: {
                  type: Type.STRING,
                  enum: [...SIGNAL_EVENT_TYPES],
                },
                severity: { type: Type.INTEGER },
                ai_summary: { type: Type.STRING },
              },
              required: [
                "source_url",
                "is_relevant",
                "confidence",
                "matched_slug",
                "unmatched_company_name",
                "suggested_industry",
                "event_type",
                "severity",
                "ai_summary",
              ],
            },
          },
        },
        required: ["results"],
      },
    },
  });

  const rawText = response.text ?? "{}";
  const parsed = JSON.parse(rawText) as { results?: GeminiAnalysisItem[] };
  return Array.isArray(parsed.results) ? parsed.results : [];
}

/**
 * Kutsuu yhtä Gemini-mallia retry-logiikalla (2 uudelleenyritystä, 3s / 6s tauko)
 * virheille 503, 429 tai UNAVAILABLE. 404 ohitetaan heti varamallille.
 */
async function callModelWithRetry(
  ai: GoogleGenAI,
  modelName: string,
  prompt: string
): Promise<GeminiAnalysisItem[]> {
  let lastError: unknown;

  for (let attempt = 0; attempt <= RETRY_DELAYS_MS.length; attempt++) {
    try {
      return await callGeminiModelOnce(ai, modelName, prompt);
    } catch (err) {
      lastError = err;
      const hasMoreRetries = attempt < RETRY_DELAYS_MS.length;

      if (isRetryableGeminiError(err) && hasMoreRetries) {
        await sleep(RETRY_DELAYS_MS[attempt]);
        continue;
      }

      throw err;
    }
  }

  throw lastError;
}

/**
 * Analysoi 20 uutisen erän malliketjulla:
 * gemini-2.5-flash -> gemini-2.5-flash-lite -> gemini-2.0-flash (-> gemini-3.5-flash-lite).
 */
async function analyzeBatchWithGemini(
  ai: GoogleGenAI,
  companyDirectory: Array<{ name: string; slug: string; aliases: string[] }>,
  batch: CandidateArticle[]
): Promise<{ items: GeminiAnalysisItem[]; modelUsed: string }> {
  const prompt = [
    "Olet suomalaisen YT-tutka.fi -työmarkkinapalvelun analyytikko.",
    "Arvioi uutis- ja tiedoteotsikoita ja tunnista, koskevatko ne jonkin suomalaisen työnantajan (yritys, hyvinvointialue, yliopisto tai julkinen organisaatio) muutosneuvotteluita, irtisanomisia, lomautuksia, tulosvaroituksia/säästöohjelmia, työmarkkinahuhuja tai merkittäviä rekrytointi-/kasvuilmoituksia.",
    "",
    "SÄÄNNÖT:",
    "1. Yhdistä uutinen yritykseen VAIN, jos uutinen käsittelee nimenomaisesti kyseistä yhtiötä tai työnantajaa (kokonaisena erisnimenä tai virallisena lyhenteenä/aliaksena). Osittainen sanan sisäinen osuma (esim. 'Soite' vs. 'Tasoite') tai liian yleinen sana (esim. 'hyvinvointialue', 'sote', 'metsä') ei koskaan kelpaa.",
    "2. ÄLÄ KOSKAAN yhdistä kilpailijan uutista toiseen yhtiöön (esim. Metsä Boardin tai Stora Enson uutista UPM:ään) tai yhden hyvinvointialueen / kunnan uutista yksittäiseen tytäryhtiöön taikka yksityiseen pienyritykseen (esim. Oy/Oyj/Ky/Tmi). Etsi julkiselle työnantajalle vain täsmälleen sitä koskeva julkisen sektorin `slug` (esim. Soite -> keski-pohjanmaan-hyvinvointialue) tai palauta sen virallinen nimi `unmatched_company_name`-kentässä.",
    "3. Etsi ensisijaisesti vastaava yritys annetun yrityslistan `slug`-arvoista (hyödynnä nimiä ja aliaksia) ja aseta se kenttään `matched_slug` (tällöin `unmatched_company_name = null`).",
    "4. Jos uutinen koskee selvästi tiettyä SUOMALAISTA työnantajaa (esim. Kempower, Fujitsu Finland, Enersense, hyvinvointialue, yliopisto), jota EI löydy listalta, aseta `is_relevant = true`, `matched_slug = null`, `unmatched_company_name` = työnantajan virallinen suomalainen nimi (YTJ-hakuun sopiva, esim. 'Kempower Oyj' tai 'Pirkanmaan hyvinvointialue') ja valitse sopiva `suggested_industry`.",
    "5. Jos uutinen on yleinen makrouutinen, ulkomainen yritys ilman Suomen yksikköä tai ei koske henkilöstömuutoksia, aseta `is_relevant = false`, `matched_slug = null`, `unmatched_company_name = null`.",
    "6. Aseta `confidence` välille 0.0–1.0.",
    "7. Valitse `event_type` TÄSMÄLLEEN yhdestä arvoista: 'layoff_start', 'layoff_end', 'furlough', 'profit_warning', 'rumor', 'hiring'.",
    "   - 'layoff_start' (active_yt): uudet tai käynnissä olevat muutosneuvottelut, neuvottelukutsu tai käynnistyvät irtisanomiset.",
    "   - 'layoff_end' (finished_yt): muutosneuvottelut ovat JO PÄÄTTYNEET (neuvottelutulos julkaistu, YT:t ohi).",
    "   - 'profit_warning' (early_warning): ENNAKKOSIGNAALI — tulosvaroitus, negatiivinen tulosvaroitus, ohjeistuksen lasku, säästöohjelma, tehostamisohjelma, kannattavuusohjelma tai sopeutustarve.",
    "   - 'furlough' (early_warning): lomautukset tai lomautusvaroitus.",
    "   - 'rumor': epävirallinen työmarkkinahuhu.",
    "   - 'hiring': kasvu- tai merkittävä rekrytointi-ilmoitus.",
    "8. Aseta `severity` kokonaislukuna välille -20..100 seuraavan vaiheasteikon mukaan:",
    "   - 'layoff_start' (active_yt): 80..95 (aktiiviset muutosneuvottelut / neuvottelukutsu -> 85–100°).",
    "   - 'profit_warning' (early_warning): 62..82 (säästö-/tehostamis-/kannattavuusohjelma, sopeutustarve: 64..76; tulosvaroitus / ohjeistuksen lasku: 75..82 -> 65–82°).",
    "   - 'furlough' (early_warning): 55..74 (lomautus / lomautusvaroitus).",
    "   - 'layoff_end' (finished_yt): 20..35 (päättyneet neuvottelut -> rauhallinen jälkitila max 45°, EI yli 35!).",
    "   - 'rumor': 10..25.",
    "   - 'hiring': -20..-10.",
    "9. Kirjoita `ai_summary` neutraaliin journalistiseen tyyliin suomeksi (1–2 virkettä, mainitse arvioitu henkilöstövaikutus jos tiedossa).",
    "",
    "SEURATTAVAT YRITYKSET (JSON):",
    JSON.stringify(companyDirectory),
    "",
    "ANALYSOITAVAT ARTIKKELIT (JSON):",
    JSON.stringify(
      batch.map((c) => ({
        source_url: c.source_url,
        source: c.sourceName,
        title: c.title,
        snippet: c.snippet,
      }))
    ),
  ].join("\n");

  let lastError: unknown;

  for (let i = 0; i < GEMINI_MODEL_CHAIN.length; i++) {
    const model = GEMINI_MODEL_CHAIN[i];
    try {
      const items = await callModelWithRetry(ai, model, prompt);
      return { items, modelUsed: model };
    } catch (err) {
      lastError = err;
      const status = getErrorStatus(err);
      const hasNextModel = i < GEMINI_MODEL_CHAIN.length - 1;

      if (
        hasNextModel &&
        (isRetryableGeminiError(err) || status === 404)
      ) {
        if (status !== 404) {
          await sleep(500);
        }
        continue;
      }

      throw err;
    }
  }

  throw lastError;
}

async function runIngest(request: Request) {
  if (!process.env.CRON_SECRET) {
    return jsonUtf8(
      { error: "CRON_SECRET-ympäristömuuttuja puuttuu palvelimelta." },
      500
    );
  }

  if (!isAuthorized(request)) {
    return jsonUtf8({ error: "Unauthorized" }, 401);
  }

  const geminiApiKey = process.env.GEMINI_API_KEY;
  if (!geminiApiKey) {
    return jsonUtf8(
      { error: "GEMINI_API_KEY-ympäristömuuttuja puuttuu." },
      500
    );
  }

  const days = parseDaysParam(request);
  const offset = parseOffsetParam(request);
  const limit = parseLimitParam(request);
  const cutoffMs = Date.now() - (days + 1) * 24 * 60 * 60 * 1000;
  const errors: string[] = [];

  const supabase = createAdminSupabaseClient();
  const parser = new Parser<Record<string, unknown>, RssCustomItem>({
    timeout: FEED_TIMEOUT_MS,
    headers: {
      "User-Agent": "YT-tutka-bot/1.0 (+https://yt-tutka.fi)",
    },
    customFields: {
      item: ["source"],
    },
  });

  // 1. Hae kaikki seuratut yritykset (sivutettuna 1 000 rivin erissä)
  const { data: companiesData, error: companiesError } = await fetchAllCompanies<{
    id: string;
    business_id: string;
    name: string;
    slug: string;
    aliases: string[] | null;
    industry: string | null;
  }>(supabase, "id, business_id, name, slug, aliases, industry");

  if (companiesError || !companiesData) {
    return jsonUtf8(
      {
        error: `Yrityslistan haku epäonnistui: ${companiesError?.message ?? "tuntematon virhe"}`,
      },
      500
    );
  }

  const slugToCompany = new Map<string, CompanyRecord>();
  const businessIdToCompany = new Map<string, CompanyRecord>();

  const companyDirectory = companiesData.map((c) => {
    const safeAliases = sanitizeAliasesForDirectory(c.aliases);
    const rec: CompanyRecord = {
      id: c.id,
      business_id: c.business_id,
      name: c.name,
      slug: c.slug,
      aliases: safeAliases,
      industry: c.industry ?? "Teollisuus",
    };
    slugToCompany.set(c.slug, rec);
    if (c.business_id) businessIdToCompany.set(c.business_id, rec);
    return {
      name: c.name,
      slug: c.slug,
      aliases: safeAliases,
    };
  });

  // 2. Hae RSS-syötteet vikasietoisesti
  const enabledSources = buildRssSources(days).filter((s) => s.enabled);
  const directSources = enabledSources.filter((s) => !s.isGoogleNews);
  const googleNewsSources = enabledSources.filter((s) => s.isGoogleNews);
  const candidatesByUrl = new Map<string, CandidateArticle>();
  let itemsFetched = 0;

  const processFeed = async (source: FeedSource) => {
    try {
      const feed = await fetchFeedWithTimeout(
        parser,
        source.url,
        Boolean(source.isGoogleNews)
      );
      for (const item of feed.items ?? []) {
        itemsFetched++;
        const sourceUrl = item.link?.trim();
        const rawTitle = item.title?.trim();
        if (!sourceUrl || !rawTitle) continue;

        const parsedDate = item.isoDate || item.pubDate;
        const publishedTs =
          parsedDate && !Number.isNaN(Date.parse(parsedDate))
            ? Date.parse(parsedDate)
            : Date.now();

        if (publishedTs < cutoffMs) continue;

        const { title, sourceName } = extractSourceAndCleanTitle(
          rawTitle,
          item,
          source
        );

        const snippet = (
          item.contentSnippet ||
          item.summary ||
          item.content ||
          ""
        )
          .replace(/<[^>]*>/g, " ")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 500);

        if (!matchesLaborKeywords(`${title} ${snippet}`)) {
          continue;
        }

        if (!candidatesByUrl.has(sourceUrl)) {
          candidatesByUrl.set(sourceUrl, {
            source_url: sourceUrl,
            title,
            snippet,
            publishedAt: new Date(publishedTs).toISOString(),
            sourceName,
            sourceType: source.sourceType,
          });
        }
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Syötteen luku epäonnistui";
      errors.push(`[RSS ${source.id}] ${msg}`);
    }
  };

  await Promise.all([
    ...directSources.map((source) => processFeed(source)),
    (async () => {
      for (let i = 0; i < googleNewsSources.length; i++) {
        if (i > 0) await sleep(GOOGLE_NEWS_DELAY_MS);
        await processFeed(googleNewsSources[i]);
      }
    })(),
  ]);

  const keywordCandidates = Array.from(candidatesByUrl.values()).sort(
    (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)
  );

  if (keywordCandidates.length === 0) {
    return jsonUtf8({
      days,
      offset,
      limit,
      feedsChecked: enabledSources.length,
      itemsFetched,
      keywordMatched: 0,
      skippedExisting: 0,
      remainingUnprocessed: 0,
      inserted: 0,
      createdCompanies: [],
      updatedCompanies: [],
      unmatchedSamples: [],
      errors,
    });
  }

  // 3. Ohita URL:t, jotka löytyvät jo joko `signals.source_url`- tai `processed_urls.url`-taulusta
  const existingUrlSet = new Set<string>();
  const urlChunks = chunkArray(
    keywordCandidates.map((c) => c.source_url),
    80
  );

  let processedTableAvailable = true;

  for (const urlChunk of urlChunks) {
    const { data: existingSignals, error: existingError } = await supabase
      .from("signals")
      .select("source_url")
      .in("source_url", urlChunk);

    if (existingError) {
      errors.push(`[DB signals check] ${existingError.message}`);
    } else {
      for (const row of existingSignals ?? []) {
        existingUrlSet.add(row.source_url);
      }
    }

    if (processedTableAvailable) {
      const { data: processedRows, error: processedError } = await supabase
        .from("processed_urls")
        .select("url")
        .in("url", urlChunk);

      if (processedError) {
        // Jos taulua ei vielä ole luotu, jatka siististi ja huomauta virhelistassa kerran
        if (
          processedError.code === "42P01" ||
          processedError.code === "PGRST205" ||
          processedError.message.includes("processed_urls")
        ) {
          processedTableAvailable = false;
          errors.push(
            "[DB processed_urls] Taulua processed_urls ei löytynyt — luo se SQL Editorissa duplikaattikutsujen estämiseksi."
          );
        } else {
          errors.push(`[DB processed_urls check] ${processedError.message}`);
        }
      } else {
        for (const row of processedRows ?? []) {
          existingUrlSet.add(row.url);
        }
      }
    }
  }

  const skippedExisting = keywordCandidates.filter((c) =>
    existingUrlSet.has(c.source_url)
  ).length;

  // Järjestys on jo published_at DESC -> leikkaa (offset, offset + limit) käsittelemättömistä
  const unseenCandidates = keywordCandidates.filter(
    (c) => !existingUrlSet.has(c.source_url)
  );
  const newCandidates = unseenCandidates.slice(offset, offset + limit);
  const remainingUnprocessed = Math.max(
    0,
    unseenCandidates.length - (offset + newCandidates.length)
  );

  if (newCandidates.length === 0) {
    return jsonUtf8({
      days,
      offset,
      limit,
      feedsChecked: enabledSources.length,
      itemsFetched,
      keywordMatched: keywordCandidates.length,
      skippedExisting,
      remainingUnprocessed,
      inserted: 0,
      createdCompanies: [],
      updatedCompanies: [],
      unmatchedSamples: [],
      errors,
    });
  }

  // 4. Analysoi Gemini-erät PERÄKKÄIN (20 uutista/erä) ja muista vain onnistuneiden erien URL:t
  const ai = new GoogleGenAI({ apiKey: geminiApiKey });
  const geminiBatches = chunkArray(newCandidates, GEMINI_BATCH_SIZE);
  const parsedResults: GeminiAnalysisItem[] = [];
  const successfullyAnalyzedUrls = new Set<string>();

  for (let idx = 0; idx < geminiBatches.length; idx++) {
    if (idx > 0) await sleep(BATCH_PAUSE_MS);

    try {
      const { items } = await analyzeBatchWithGemini(
        ai,
        companyDirectory,
        geminiBatches[idx]
      );
      parsedResults.push(...items);
      for (const c of geminiBatches[idx]) {
        successfullyAnalyzedUrls.add(c.source_url);
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Gemini-kutsu epäonnistui";
      errors.push(
        `[Gemini batch ${idx + 1}/${geminiBatches.length} (${geminiBatches[idx].length} uutista)] ${msg}`
      );
    }
  }

  // 5. Kohdista yritykset (tarvittaessa automaattinen luonti PRH YTJ v3 -rajapinnasta)
  const candidateByUrl = new Map(newCandidates.map((c) => [c.source_url, c]));
  const prhLookupCache = new Map<string, CompanyRecord | null>();
  const createdCompanies: Array<{
    name: string;
    slug: string;
    business_id: string;
    industry: string;
  }> = [];

  const matchedDrafts: Array<{
    company: CompanyRecord;
    candidate: CandidateArticle;
    eventType: SignalEventType;
    severity: number;
    confidence: number;
    aiSummary: string;
  }> = [];

  const unmatchedSamples: Array<{
    title: string;
    source: string;
    matched_slug: string | null;
    unmatched_company_name: string | null;
    confidence: number;
    is_relevant: boolean;
  }> = [];

  // Kerää jokaisen Geminin käsittelemän URL:n tila `processed_urls`-taulua varten
  const processedStatusByUrl = new Map<string, string>();

  for (const item of parsedResults) {
    const candidate = candidateByUrl.get(item.source_url);
    if (!candidate) continue;

    const articleText = `${candidate.title} ${candidate.snippet}`.trim();

    let matchedCompany = item.matched_slug
      ? slugToCompany.get(item.matched_slug)
      : undefined;

    // Varmista sanarajoilla ja julkinen/yksityinen-suojalla, ettei LLM-osuma ole väärä osittainen osuma
    if (matchedCompany) {
      const verification = verifyCompanyMatchForArticle(
        matchedCompany,
        articleText
      );
      if (!verification.valid) {
        console.warn(
          "[Ingest] Hylätty epävarma/väärä yrityskohdistus:",
          JSON.stringify({
            title: candidate.title,
            matched_slug: matchedCompany.slug,
            company_name: matchedCompany.name,
            reason: verification.reason,
          })
        );
        matchedCompany = undefined;
      }
    }

    // 3. Automaattinen uusien suomalaisten työnantajien lisäys PRH YTJ v3 -rajapinnasta
    if (
      !matchedCompany &&
      item.is_relevant === true &&
      typeof item.confidence === "number" &&
      item.confidence >= 0.85 &&
      !item.matched_slug &&
      item.unmatched_company_name &&
      (candidate.sourceType === "official" || candidate.sourceType === "news")
    ) {
      const rawCompanyName = item.unmatched_company_name.trim();
      const rawStripped = stripLegalSuffix(rawCompanyName);
      const rawAppearsInArticle =
        matchesTermWithWordBoundary(articleText, rawCompanyName) ||
        (rawStripped.length >= 4 &&
          matchesTermWithWordBoundary(articleText, rawStripped));

      const cacheKey = rawCompanyName.toLowerCase();

      if (!rawAppearsInArticle) {
        // Älä luo uutta YTJ-yritystä, jos nimeä ei löydy sanarajoilla itse uutistekstistä
      } else if (prhLookupCache.has(cacheKey)) {
        matchedCompany = prhLookupCache.get(cacheKey) ?? undefined;
      } else {
        const ytj = await lookupPrhYtjCompany(rawCompanyName);

        if (ytj) {
          // Tarkista löytyykö Y-tunnus jo kannasta (esim. eri aliaksella)
          const existingByBid = businessIdToCompany.get(ytj.business_id);
          if (existingByBid) {
            const existingCheck = verifyCompanyMatchForArticle(
              existingByBid,
              articleText
            );
            if (existingCheck.valid) {
              matchedCompany = existingByBid;
              prhLookupCache.set(cacheKey, existingByBid);
            }
          } else {
            let baseSlug =
              slugifyFinnish(ytj.display_name) ||
              slugifyFinnish(rawCompanyName) ||
              `yritys-${ytj.business_id.replace(/[^0-9]/g, "")}`;
            if (slugToCompany.has(baseSlug)) {
              baseSlug = `${baseSlug}-${ytj.business_id.slice(0, 4)}`;
            }

            const industry = inferIndustry(
              item.suggested_industry,
              ytj.official_name,
              ytj.business_line
            );

            const aliases = sanitizeAliasesForDirectory(
              Array.from(
                new Set(
                  [rawCompanyName, ytj.official_name, ytj.display_name].filter(
                    (a) =>
                      a && a.toLowerCase() !== ytj.display_name.toLowerCase()
                  )
                )
              )
            );

            const candidateRecord: CompanyRecord = {
              id: "",
              business_id: ytj.business_id,
              name: ytj.display_name,
              slug: baseSlug,
              aliases,
              industry,
            };
            const ytjCheck = verifyCompanyMatchForArticle(
              candidateRecord,
              articleText
            );

            if (!ytjCheck.valid) {
              console.warn(
                "[Ingest] Hylätty epäsopiva PRH YTJ -kohdistus:",
                JSON.stringify({
                  title: candidate.title,
                  query: rawCompanyName,
                  ytj_name: ytj.official_name,
                  reason: ytjCheck.reason,
                })
              );
              prhLookupCache.set(cacheKey, null);
            } else {
              let insertRes = await supabase
                .from("companies")
                .upsert(
                  {
                    business_id: ytj.business_id,
                    name: ytj.display_name,
                    slug: baseSlug,
                    aliases,
                    industry,
                  },
                  { onConflict: "business_id" }
                )
                .select("id, business_id, name, slug, aliases, industry")
                .single();

              // Jos tietokannan CHECK-rajoite ei vielä salli uutta toimialaa ("Julkinen & Koulutus"),
              // varmista tallennus perustoimialalla ("Kauppa & Palvelut")
              if (
                insertRes.error &&
                insertRes.error.code === "23514" &&
                industry === "Julkinen & Koulutus"
              ) {
                insertRes = await supabase
                  .from("companies")
                  .upsert(
                    {
                      business_id: ytj.business_id,
                      name: ytj.display_name,
                      slug: baseSlug,
                      aliases,
                      industry: "Kauppa & Palvelut",
                    },
                    { onConflict: "business_id" }
                  )
                  .select("id, business_id, name, slug, aliases, industry")
                  .single();
              }

              if (insertRes.error || !insertRes.data) {
                errors.push(
                  `[YTJ insert ${ytj.display_name}] ${insertRes.error?.message ?? "tuntematon virhe"}`
                );
                prhLookupCache.set(cacheKey, null);
              } else {
                const rawCreated = insertRes.data as {
                  id: string;
                  business_id: string;
                  name: string;
                  slug: string;
                  aliases?: string[] | null;
                  industry?: string | null;
                };
                const created: CompanyRecord = {
                  id: rawCreated.id,
                  business_id: rawCreated.business_id,
                  name: rawCreated.name,
                  slug: rawCreated.slug,
                  aliases: sanitizeAliasesForDirectory(rawCreated.aliases),
                  industry: rawCreated.industry ?? industry,
                };
                slugToCompany.set(created.slug, created);
                businessIdToCompany.set(created.business_id, created);
                prhLookupCache.set(cacheKey, created);
                matchedCompany = created;
                createdCompanies.push({
                  name: created.name,
                  slug: created.slug,
                  business_id: created.business_id,
                  industry,
                });
              }
            }
          }
        } else {
          prhLookupCache.set(cacheKey, null);
        }
      }
    }

    if (
      item.is_relevant !== true ||
      typeof item.confidence !== "number" ||
      item.confidence < 0.7 ||
      !matchedCompany
    ) {
      const status =
        item.is_relevant !== true
          ? "irrelevant"
          : typeof item.confidence !== "number" || item.confidence < 0.7
            ? "low_confidence"
            : "unmatched_company";
      processedStatusByUrl.set(candidate.source_url, status);

      if (unmatchedSamples.length < 15) {
        unmatchedSamples.push({
          title: candidate.title,
          source: candidate.sourceName,
          matched_slug: item.matched_slug ?? null,
          unmatched_company_name: item.unmatched_company_name ?? null,
          confidence: Number((item.confidence ?? 0).toFixed(2)),
          is_relevant: Boolean(item.is_relevant),
        });
      }
      continue;
    }

    processedStatusByUrl.set(candidate.source_url, "inserted");

    const rawEventType: SignalEventType = VALID_EVENT_TYPE_SET.has(
      item.event_type
    )
      ? item.event_type
      : "profit_warning";

    const aiSummary =
      item.ai_summary?.trim() || candidate.snippet || candidate.title;

    const eventType = resolveEffectiveEventType(
      rawEventType,
      `${candidate.title} ${aiSummary}`
    );

    const clampedSeverity = calibrateSignalSeverity(
      eventType,
      Number(item.severity) || 40,
      `${candidate.title} ${aiSummary}`
    );

    matchedDrafts.push({
      company: matchedCompany,
      candidate,
      eventType,
      severity: clampedSeverity,
      confidence: Number(Math.max(0, Math.min(1, item.confidence)).toFixed(2)),
      aiSummary,
    });
  }

  // 6. 14 vrk duplikaattisuoja samalle (company_id, event_type) -parille:
  //    Sama tapahtuma eri lehdistä tallennetaan vahvistavaksi lähteeksi (`severity = 0`),
  //    jotta lämpötila ei tuplaannu.
  const involvedCompanyIds = Array.from(
    new Set(matchedDrafts.map((d) => d.company.id))
  );

  // Hae olemassa olevien signaalien julkaisupäivät viimeiseltä (days + 14) ajalta
  const existingEventsByKey = new Map<string, number[]>();
  if (involvedCompanyIds.length > 0) {
    const lookbackIso = new Date(
      Date.now() - (days + DEDUP_WINDOW_DAYS + 2) * 24 * 60 * 60 * 1000
    ).toISOString();

    const { data: recentDbSignals, error: recentErr } = await supabase
      .from("signals")
      .select("company_id, event_type, published_at")
      .in("company_id", involvedCompanyIds)
      .gte("published_at", lookbackIso);

    if (recentErr) {
      errors.push(`[DB 14d dedup] ${recentErr.message}`);
    } else {
      for (const row of recentDbSignals ?? []) {
        const key = `${row.company_id}|${row.event_type}`;
        const list = existingEventsByKey.get(key) ?? [];
        const ts = Date.parse(row.published_at);
        if (!Number.isNaN(ts)) list.push(ts);
        existingEventsByKey.set(key, list);
      }
    }
  }

  // Järjestä saman ajon osumat niin, että virallinen tiedote / korkein vakavuus saa täyden severityn
  matchedDrafts.sort((a, b) => {
    const aOfficial = a.candidate.sourceType === "official" ? 1 : 0;
    const bOfficial = b.candidate.sourceType === "official" ? 1 : 0;
    if (bOfficial !== aOfficial) return bOfficial - aOfficial;
    return Math.abs(b.severity) - Math.abs(a.severity);
  });

  const windowMs = DEDUP_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const rowsToInsert: Array<{
    company_id: string;
    source_type: SignalSourceType;
    source_name: string;
    source_url: string;
    title: string;
    event_type: SignalEventType;
    severity: number;
    confidence: number;
    ai_summary: string;
    published_at: string;
  }> = [];

  const updatedCompanyMap = new Map<string, CompanyRecord>();

  for (const draft of matchedDrafts) {
    const key = `${draft.company.id}|${draft.eventType}`;
    const existingTimestamps = existingEventsByKey.get(key) ?? [];
    const candidateTs = Date.parse(draft.candidate.publishedAt);

    const hasRecentSameEvent = existingTimestamps.some(
      (ts) => Math.abs(candidateTs - ts) <= windowMs
    );

    const finalSeverity = hasRecentSameEvent ? 0 : draft.severity;

    if (!hasRecentSameEvent && !Number.isNaN(candidateTs)) {
      existingTimestamps.push(candidateTs);
      existingEventsByKey.set(key, existingTimestamps);
    }

    rowsToInsert.push({
      company_id: draft.company.id,
      source_type: draft.candidate.sourceType,
      source_name: draft.candidate.sourceName,
      source_url: draft.candidate.source_url,
      title: draft.candidate.title,
      event_type: draft.eventType,
      severity: finalSeverity,
      confidence: draft.confidence,
      ai_summary: draft.aiSummary,
      published_at: draft.candidate.publishedAt,
    });

    updatedCompanyMap.set(draft.company.id, draft.company);
  }

  interface InsertedSignalRow {
    id: string;
    company_id: string;
    title: string;
    ai_summary: string;
    severity: number;
    source_name: string;
  }

  let inserted = 0;
  let newlyInsertedSignals: InsertedSignalRow[] = [];
  if (rowsToInsert.length > 0) {
    const { data: insertedRows, error: insertError } = await supabase
      .from("signals")
      .upsert(rowsToInsert, { onConflict: "source_url", ignoreDuplicates: true })
      .select("id, company_id, title, ai_summary, severity, source_name");

    if (insertError) {
      errors.push(`[DB insert] ${insertError.message}`);
    } else {
      newlyInsertedSignals = (insertedRows ?? []) as InsertedSignalRow[];
      inserted = newlyInsertedSignals.length;
    }
  }

  // 7. Tallenna kaikki onnistuneesti Geminin käsittelemät URL:t `processed_urls`-tauluun
  //    (503/virheeseen kaatuneita eriä EI kirjata, jotta ne yritetään uudelleen seuraavalla ajolla)
  if (processedTableAvailable && successfullyAnalyzedUrls.size > 0) {
    const nowIso = new Date().toISOString();
    const processedPayload = Array.from(successfullyAnalyzedUrls).map((url) => ({
      url,
      status: processedStatusByUrl.get(url) ?? "checked",
      processed_at: nowIso,
    }));

    const { error: processedUpsertError } = await supabase
      .from("processed_urls")
      .upsert(processedPayload, { onConflict: "url" });

    if (processedUpsertError) {
      errors.push(`[DB processed_urls upsert] ${processedUpsertError.message}`);
    }
  }

  // 8. Kutsu `recalculate_company_temp(p_company_id)` vain päivittyneille yrityksille
  const updatedCompanies: Array<{
    slug: string;
    name: string;
    newTemp: number | null;
  }> = [];
  const companyTempById = new Map<string, number>();

  for (const company of updatedCompanyMap.values()) {
    const { temp: newTemp, error: rpcError } = await recalculateCompanyTemp(
      supabase,
      company.id
    );
    if (rpcError) {
      errors.push(`[RPC ${company.slug}] ${rpcError}`);
    }
    if (typeof newTemp === "number") {
      companyTempById.set(company.id, newTemp);
    }
    updatedCompanies.push({
      slug: company.slug,
      name: company.name,
      newTemp,
    });
  }

  // 9. Lähetä sähköpostihälytykset vahvistetuille tilaajille uusista merkittävistä signaaleista
  //    (severity >= 50, max 1 hälytys / 24h / tilaaja). Koko osio try/catch-suojattu.
  let alertsSent = 0;
  try {
    const alertSignalByCompanyId = new Map<string, InsertedSignalRow>();
    for (const sig of newlyInsertedSignals) {
      if (sig.severity < ALERT_SEVERITY_THRESHOLD) continue;
      const existing = alertSignalByCompanyId.get(sig.company_id);
      if (!existing || sig.severity > existing.severity) {
        alertSignalByCompanyId.set(sig.company_id, sig);
      }
    }

    if (alertSignalByCompanyId.size > 0) {
      const cutoff24hIso = new Date(Date.now() - ALERT_COOLDOWN_MS).toISOString();
      let resendMissing = false;

      for (const [companyId, signal] of alertSignalByCompanyId.entries()) {
        if (resendMissing) break;

        const company = updatedCompanyMap.get(companyId);
        if (!company) continue;

        const { data: subscribers, error: subError } = await supabase
          .from("company_alerts")
          .select("id, email, company_slug, company_name, unsubscribe_token")
          .eq("company_slug", company.slug)
          .eq("verified", true)
          .or(`last_notified_at.is.null,last_notified_at.lt.${cutoff24hIso}`);

        if (subError) {
          errors.push(`[Alerts query ${company.slug}] ${subError.message}`);
          continue;
        }

        if (!subscribers || subscribers.length === 0) continue;

        let temperature = companyTempById.get(companyId);
        if (typeof temperature !== "number") {
          const { data: tempRow } = await supabase
            .from("companies")
            .select("current_temp")
            .eq("id", companyId)
            .maybeSingle();
          temperature =
            typeof tempRow?.current_temp === "number"
              ? tempRow.current_temp
              : signal.severity;
        }

        for (const sub of subscribers) {
          try {
            const sendResult = await sendSignalAlertEmail({
              to: sub.email,
              companyName: company.name,
              companySlug: company.slug,
              title: signal.title,
              summary: signal.ai_summary,
              temperature,
              sourceName: signal.source_name,
              unsubscribeToken: sub.unsubscribe_token,
            });

            if (sendResult.skipped) {
              resendMissing = true;
              break;
            }

            if (sendResult.ok) {
              alertsSent++;
              const { error: notifyUpdateErr } = await supabase
                .from("company_alerts")
                .update({ last_notified_at: new Date().toISOString() })
                .eq("id", sub.id);

              if (notifyUpdateErr) {
                errors.push(
                  `[Alerts update ${company.slug}] ${notifyUpdateErr.message}`
                );
              }
            }
          } catch (subSendErr) {
            const msg =
              subSendErr instanceof Error
                ? subSendErr.message
                : String(subSendErr);
            errors.push(`[Alerts send ${company.slug}] ${msg}`);
          }
        }
      }
    }
  } catch (alertErr) {
    const msg =
      alertErr instanceof Error ? alertErr.message : String(alertErr);
    console.error("[Ingest] Sähköpostihälytysten käsittely epäonnistui:", msg);
    errors.push(`[Alerts] ${msg}`);
  }

  return jsonUtf8({
    days,
    offset,
    limit,
    feedsChecked: enabledSources.length,
    itemsFetched,
    keywordMatched: keywordCandidates.length,
    skippedExisting,
    remainingUnprocessed,
    inserted,
    alertsSent,
    createdCompanies,
    updatedCompanies,
    unmatchedSamples,
    errors,
  });
}

export async function POST(request: Request) {
  return runIngest(request);
}

export async function GET(request: Request) {
  return runIngest(request);
}
