import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { formatFinnishDate, getTempStyle } from "@/lib/temperature";
import type { SignalEventType } from "@/types/database";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const GRAPH_API_VERSION = "v21.0";
const GRAPH_API_BASE = `https://graph.facebook.com/${GRAPH_API_VERSION}`;
const META_FETCH_TIMEOUT_MS = 20_000;
const INITIAL_WAIT_MS = 3_500;
const STATUS_POLL_INTERVAL_MS = 2_000;
const MAX_STATUS_POLL_ATTEMPTS = 5;

const IG_HASHTAGS =
  "#muutosneuvottelut #ytneuvottelut #työelämä #talous #suomi #rekrytointi";

interface JoinedCompany {
  id: string;
  name: string;
  slug: string;
  industry: string;
  current_temp: number;
  status_label: string;
}

interface CandidateSignalRow {
  id: string;
  title: string;
  ai_summary: string;
  source_name: string;
  source_url: string;
  event_type: SignalEventType;
  severity: number;
  published_at: string;
  companies: JoinedCompany | JoinedCompany[] | null;
}

interface ResolvedCandidate {
  id: string;
  title: string;
  ai_summary: string;
  source_name: string;
  source_url: string;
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
    // Sallitaan paikallinen testaus, jos CRON_SECRET ei ole asetettu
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

function toResolvedCandidate(
  row: CandidateSignalRow
): ResolvedCandidate | null {
  const company = unwrapCompany(row.companies);
  if (!company) return null;
  return {
    id: row.id,
    title: row.title,
    ai_summary: row.ai_summary,
    source_name: row.source_name,
    source_url: row.source_url,
    event_type: row.event_type,
    severity: row.severity,
    published_at: row.published_at,
    company,
  };
}

function buildInstagramCaption(candidate: ResolvedCandidate): string {
  const temperature = Math.max(
    0,
    Math.min(100, Math.round(candidate.company.current_temp))
  );
  const isConcluded = candidate.event_type === "layoff_end";
  const tempStyle = getTempStyle(temperature, isConcluded);

  const indicator = isConcluded
    ? "⚪"
    : temperature >= 80
      ? "🔴"
      : temperature >= 60
        ? "🟠"
        : temperature >= 40
          ? "🟡"
          : "🟢";

  const summary = (candidate.ai_summary || candidate.title || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 900);

  const formattedDate = formatFinnishDate(candidate.published_at);

  return [
    `${indicator} ${candidate.company.name} — YT-lämpötila ${temperature}° (${tempStyle.shortLabel})`,
    "",
    summary,
    "",
    `Toimiala: ${candidate.company.industry}`,
    `Lähde: ${candidate.source_name} (${formattedDate})`,
    `Katso tarkemmat signaalit ja historia: yt-tutka.fi/yritys/${candidate.company.slug}`,
    "",
    IG_HASHTAGS,
  ].join("\n");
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

async function waitForContainerReady(
  creationId: string,
  accessToken: string
): Promise<{
  ready: boolean;
  statusCode: string | null;
  errorDetail?: ReturnType<typeof formatMetaError>;
}> {
  // Odota ensin 3,5 s, jotta Meta ehtii hakea ja käsitellä kuvakortin
  await sleep(INITIAL_WAIT_MS);

  let lastStatusCode: string | null = null;

  for (let attempt = 1; attempt <= MAX_STATUS_POLL_ATTEMPTS; attempt++) {
    const statusUrl = `${GRAPH_API_BASE}/${encodeURIComponent(
      creationId
    )}?fields=status_code,status`;

    const res = await fetchMetaJson<MetaContainerStatusResponse>(statusUrl, {
      method: "GET",
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    });

    if (!res.ok) {
      // Jos status-kysely epäonnistuu tilapäisesti, lokitetaan varoitus ja annetaan media_publishin yrittää
      console.warn(
        `[IG Cron] Containerin tilan tarkistus epäonnistui (yritys ${attempt}/${MAX_STATUS_POLL_ATTEMPTS}):`,
        formatMetaError("container_status", res.status, res.data, res.rawText)
      );
      return { ready: true, statusCode: lastStatusCode };
    }

    lastStatusCode = res.data?.status_code ?? null;

    if (lastStatusCode === "FINISHED" || lastStatusCode === "PUBLISHED") {
      return { ready: true, statusCode: lastStatusCode };
    }

    if (lastStatusCode === "ERROR" || lastStatusCode === "EXPIRED") {
      const detail = formatMetaError(
        "container_status",
        res.status,
        {
          error: {
            message:
              res.data?.status ||
              `Media containerin käsittely päättyi tilaan ${lastStatusCode}`,
          },
        },
        res.rawText
      );
      return { ready: false, statusCode: lastStatusCode, errorDetail: detail };
    }

    if (attempt < MAX_STATUS_POLL_ATTEMPTS) {
      await sleep(STATUS_POLL_INTERVAL_MS);
    }
  }

  // Jos tila on edelleen IN_PROGRESS maksimiodotuksen jälkeen, yritetään silti julkaisua tai annetaan Metan vastata
  return { ready: true, statusCode: lastStatusCode };
}

const CANDIDATE_SELECT =
  "id, title, ai_summary, source_name, source_url, event_type, severity, published_at, companies!inner(id, name, slug, industry, current_temp, status_label)";

async function fetchNextUnpublishedHighRiskSignal(): Promise<{
  candidate: ResolvedCandidate | null;
  error: string | null;
}> {
  const supabase = createAdminSupabaseClient();

  const [bySeverityRes, byCompanyTempRes] = await Promise.all([
    supabase
      .from("signals")
      .select(CANDIDATE_SELECT)
      .is("ig_posted_at", null)
      .gte("severity", 80)
      .order("published_at", { ascending: false })
      .limit(1),
    supabase
      .from("signals")
      .select(CANDIDATE_SELECT)
      .is("ig_posted_at", null)
      .gte("companies.current_temp", 80)
      .order("published_at", { ascending: false })
      .limit(1),
  ]);

  if (bySeverityRes.error) {
    return { candidate: null, error: bySeverityRes.error.message };
  }
  if (byCompanyTempRes.error) {
    return { candidate: null, error: byCompanyTempRes.error.message };
  }

  const candidates: ResolvedCandidate[] = [];
  for (const row of [
    ...(bySeverityRes.data ?? []),
    ...(byCompanyTempRes.data ?? []),
  ]) {
    const resolved = toResolvedCandidate(row as unknown as CandidateSignalRow);
    if (resolved && !candidates.some((c) => c.id === resolved.id)) {
      candidates.push(resolved);
    }
  }

  if (candidates.length === 0) {
    return { candidate: null, error: null };
  }

  candidates.sort(
    (a, b) =>
      new Date(b.published_at).getTime() - new Date(a.published_at).getTime()
  );

  return { candidate: candidates[0], error: null };
}

async function runInstagramPublish(request: Request): Promise<NextResponse> {
  if (!isAuthorized(request)) {
    return jsonUtf8({ ok: false, error: "Unauthorized" }, 401);
  }

  const igUserId = process.env.IG_USER_ID?.trim();
  const igAccessToken = process.env.IG_ACCESS_TOKEN?.trim();

  if (!igUserId || !igAccessToken) {
    console.error(
      "[IG Cron] Ympäristömuuttujat IG_USER_ID ja/tai IG_ACCESS_TOKEN puuttuvat."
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

  try {
    // 1. Hae yksi julkaisematon korkean riskin signaali (enintään 1 per ajo)
    const { candidate, error: queryError } =
      await fetchNextUnpublishedHighRiskSignal();

    if (queryError) {
      console.error("[IG Cron] Supabase-haku epäonnistui:", queryError);
      return jsonUtf8(
        {
          ok: false,
          error: `Signaalin haku Supabasesta epäonnistui: ${queryError}`,
        },
        500
      );
    }

    if (!candidate) {
      return jsonUtf8({
        ok: true,
        message: "Ei uusia julkaistavia signaaleja",
      });
    }

    const baseUrl = getPublicBaseUrl();
    const imageUrl = `${baseUrl}/api/ig/card?signalId=${encodeURIComponent(
      candidate.id
    )}&t=${Date.now()}`;
    const caption = buildInstagramCaption(candidate);

    // 2. Vaihe A: Luo Instagram media container (Meta Graph API v21.0)
    const createMediaParams = new URLSearchParams({
      image_url: imageUrl,
      caption,
      access_token: igAccessToken,
    });

    const createRes = await fetchMetaJson<MetaCreateMediaResponse>(
      `${GRAPH_API_BASE}/${encodeURIComponent(igUserId)}/media`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: createMediaParams.toString(),
      }
    );

    if (!createRes.ok || !createRes.data?.id) {
      const metaError = formatMetaError(
        "media_create",
        createRes.status,
        createRes.data,
        createRes.rawText
      );
      console.error(
        "[IG Cron] Meta Graph API /media epäonnistui:",
        JSON.stringify({
          signal_id: candidate.id,
          company: candidate.company.name,
          image_url: imageUrl,
          meta_error: metaError,
        })
      );
      return jsonUtf8(
        {
          ok: false,
          signal_id: candidate.id,
          company_name: candidate.company.name,
          image_url: imageUrl,
          error: "Meta Graph API -kuvakontainerin luonti epäonnistui.",
          meta_error: metaError,
        },
        502
      );
    }

    const creationId = createRes.data.id;

    // 3. Odota 3–5 s ja tarkista containerin tila (status_code === 'FINISHED')
    const containerCheck = await waitForContainerReady(
      creationId,
      igAccessToken
    );

    if (!containerCheck.ready) {
      console.error(
        "[IG Cron] Meta media container epäonnistui käsittelyssä:",
        JSON.stringify({
          signal_id: candidate.id,
          creation_id: creationId,
          status_code: containerCheck.statusCode,
          meta_error: containerCheck.errorDetail,
        })
      );
      return jsonUtf8(
        {
          ok: false,
          signal_id: candidate.id,
          company_name: candidate.company.name,
          creation_id: creationId,
          status_code: containerCheck.statusCode,
          error: "Instagram-kuvakontainerin käsittely epäonnistui Metassa.",
          meta_error: containerCheck.errorDetail ?? null,
        },
        502
      );
    }

    // 4. Vaihe B: Julkaise media container
    const publishParams = new URLSearchParams({
      creation_id: creationId,
      access_token: igAccessToken,
    });

    const publishRes = await fetchMetaJson<MetaCreateMediaResponse>(
      `${GRAPH_API_BASE}/${encodeURIComponent(igUserId)}/media_publish`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: publishParams.toString(),
      }
    );

    if (!publishRes.ok || !publishRes.data?.id) {
      const metaError = formatMetaError(
        "media_publish",
        publishRes.status,
        publishRes.data,
        publishRes.rawText
      );
      console.error(
        "[IG Cron] Meta Graph API /media_publish epäonnistui:",
        JSON.stringify({
          signal_id: candidate.id,
          company: candidate.company.name,
          creation_id: creationId,
          container_status: containerCheck.statusCode,
          meta_error: metaError,
        })
      );
      return jsonUtf8(
        {
          ok: false,
          signal_id: candidate.id,
          company_name: candidate.company.name,
          creation_id: creationId,
          error: "Meta Graph API -julkaisu (media_publish) epäonnistui.",
          meta_error: metaError,
        },
        502
      );
    }

    const mediaId = publishRes.data.id;
    const postedAt = new Date().toISOString();

    // 5. Merkitse signaali julkaistuksi Supabasessa
    const supabase = createAdminSupabaseClient();
    const { error: updateError } = await supabase
      .from("signals")
      .update({ ig_posted_at: postedAt })
      .eq("id", candidate.id);

    if (updateError) {
      console.error(
        "[IG Cron] Julkaisu onnistui Instagramiin, mutta ig_posted_at-päivitys epäonnistui:",
        {
          signal_id: candidate.id,
          media_id: mediaId,
          error: updateError.message,
        }
      );
    } else {
      console.info(
        "[IG Cron] Instagram-julkaisu onnistui:",
        JSON.stringify({
          signal_id: candidate.id,
          company: candidate.company.name,
          temperature: candidate.company.current_temp,
          media_id: mediaId,
          ig_posted_at: postedAt,
        })
      );
    }

    return jsonUtf8({
      ok: true,
      published: true,
      signal_id: candidate.id,
      company_name: candidate.company.name,
      company_slug: candidate.company.slug,
      temperature: candidate.company.current_temp,
      image_url: imageUrl,
      creation_id: creationId,
      media_id: mediaId,
      container_status: containerCheck.statusCode,
      ig_posted_at: postedAt,
      ...(updateError ? { db_update_warning: updateError.message } : {}),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("[IG Cron] Odottamaton virhe Instagram-julkaisussa:", err);
    return jsonUtf8(
      {
        ok: false,
        error: `Odottamaton virhe Instagram-julkaisussa: ${message}`,
      },
      500
    );
  }
}

export async function POST(request: Request) {
  return runInstagramPublish(request);
}

export async function GET(request: Request) {
  return runInstagramPublish(request);
}
