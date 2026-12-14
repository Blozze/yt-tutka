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
const STATUS_POLL_INTERVAL_MS = 2_000;
const MAX_STATUS_POLL_ATTEMPTS = 12; // 12 * 2 s = 24 s
const COMPANY_DEDUP_WINDOW_MS = 24 * 60 * 60 * 1000; // 24 tuntia
const SIGNAL_FRESHNESS_WINDOW_MS = 48 * 60 * 60 * 1000; // 48 tuntia
const CANDIDATE_FETCH_LIMIT = 50;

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
  company_id: string;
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
  company_id: string;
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
    company_id: row.company_id || company.id,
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

/**
 * Pollaa Meta Graph API:n mediakontin tilaa 2 s välein enintään 12 kertaa (24 s).
 * Palauttaa ready: true VAIN kun status_code === "FINISHED".
 */
async function waitForContainerFinished(
  creationId: string,
  accessToken: string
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
        "container_status",
        res.status,
        res.data,
        res.rawText
      );
      console.error(
        `[IG Cron] Mediakontin tilakysely epäonnistui (yritys ${attempt}/${MAX_STATUS_POLL_ATTEMPTS}):`,
        JSON.stringify({ creation_id: creationId, meta_error: detail })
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
        "container_status",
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
    "container_status_timeout",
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

const CANDIDATE_SELECT =
  "id, company_id, title, ai_summary, source_name, source_url, event_type, severity, published_at, companies!inner(id, name, slug, industry, current_temp, status_label)";

/**
 * Hakee julkaisemattomat korkean riskin ehdokkaat uusimmasta vanhimpaan,
 * ohittaa ja merkitsee yrityskohtaiset 24 h duplikaatit, ja lukitsee
 * ensimmäisen julkaisukelpoisen rivin heti (ig_posted_at = now()).
 */
async function claimNextPublishableSignal(): Promise<{
  candidate: ResolvedCandidate | null;
  lockTimestamp: string | null;
  skippedDuplicates: number;
  error: string | null;
}> {
  const supabase = createAdminSupabaseClient();
  const freshnessCutoff48hIso = new Date(
    Date.now() - SIGNAL_FRESHNESS_WINDOW_MS
  ).toISOString();

  const [bySeverityRes, byCompanyTempRes] = await Promise.all([
    supabase
      .from("signals")
      .select(CANDIDATE_SELECT)
      .is("ig_posted_at", null)
      .gte("published_at", freshnessCutoff48hIso)
      .gte("severity", 80)
      .order("published_at", { ascending: false })
      .limit(CANDIDATE_FETCH_LIMIT),
    supabase
      .from("signals")
      .select(CANDIDATE_SELECT)
      .is("ig_posted_at", null)
      .gte("published_at", freshnessCutoff48hIso)
      .gte("companies.current_temp", 80)
      .order("published_at", { ascending: false })
      .limit(CANDIDATE_FETCH_LIMIT),
  ]);

  if (bySeverityRes.error) {
    return {
      candidate: null,
      lockTimestamp: null,
      skippedDuplicates: 0,
      error: bySeverityRes.error.message,
    };
  }
  if (byCompanyTempRes.error) {
    return {
      candidate: null,
      lockTimestamp: null,
      skippedDuplicates: 0,
      error: byCompanyTempRes.error.message,
    };
  }

  const seenIds = new Set<string>();
  const candidates: ResolvedCandidate[] = [];
  for (const row of [
    ...(bySeverityRes.data ?? []),
    ...(byCompanyTempRes.data ?? []),
  ]) {
    const resolved = toResolvedCandidate(row as unknown as CandidateSignalRow);
    if (resolved && !seenIds.has(resolved.id)) {
      seenIds.add(resolved.id);
      candidates.push(resolved);
    }
  }

  if (candidates.length === 0) {
    return {
      candidate: null,
      lockTimestamp: null,
      skippedDuplicates: 0,
      error: null,
    };
  }

  // Järjestä uusimmasta vanhimpaan
  candidates.sort(
    (a, b) =>
      new Date(b.published_at).getTime() - new Date(a.published_at).getTime()
  );

  const cutoff24hIso = new Date(
    Date.now() - COMPANY_DEDUP_WINDOW_MS
  ).toISOString();
  let skippedDuplicates = 0;

  for (const candidate of candidates) {
    // Tarkista, onko samalle yritykselle jo julkaistu viimeisen 24 tunnin aikana
    const { data: recentCompanyPosts, error: recentCheckError } = await supabase
      .from("signals")
      .select("id, ig_posted_at")
      .eq("company_id", candidate.company_id)
      .not("ig_posted_at", "is", null)
      .gte("ig_posted_at", cutoff24hIso)
      .limit(1);

    if (recentCheckError) {
      return {
        candidate: null,
        lockTimestamp: null,
        skippedDuplicates,
        error: `Yrityksen 24 h duplikaattitarkistus epäonnistui: ${recentCheckError.message}`,
      };
    }

    if (recentCompanyPosts && recentCompanyPosts.length > 0) {
      const skippedAt = new Date().toISOString();
      const { error: markDupError } = await supabase
        .from("signals")
        .update({ ig_posted_at: skippedAt })
        .eq("id", candidate.id)
        .is("ig_posted_at", null);

      if (markDupError) {
        console.warn(
          "[IG Cron] Duplikaattisignaalin kuittaus epäonnistui:",
          JSON.stringify({
            signal_id: candidate.id,
            company_id: candidate.company_id,
            error: markDupError.message,
          })
        );
      } else {
        skippedDuplicates++;
        console.info(
          "[IG Cron] Ohitettu 24 h duplikaattisignaali (yritykselle julkaistu jo viimeisen 24 h aikana):",
          JSON.stringify({
            signal_id: candidate.id,
            company_id: candidate.company_id,
            company: candidate.company.name,
            previous_post_id: recentCompanyPosts[0].id,
            previous_posted_at: recentCompanyPosts[0].ig_posted_at,
          })
        );
      }
      continue;
    }

    // Optimistinen rivin lukitus HETI ennen Meta Graph API -kutsuja
    const lockTimestamp = new Date().toISOString();
    const { data: lockedRows, error: lockError } = await supabase
      .from("signals")
      .update({ ig_posted_at: lockTimestamp })
      .eq("id", candidate.id)
      .is("ig_posted_at", null)
      .select("id");

    if (lockError) {
      return {
        candidate: null,
        lockTimestamp: null,
        skippedDuplicates,
        error: `Signaalin lukitus (ig_posted_at) epäonnistui: ${lockError.message}`,
      };
    }

    // Jos rinnakkainen ajo ehti jo lukita tämän rivin, siirry seuraavaan ehdokkaaseen
    if (!lockedRows || lockedRows.length === 0) {
      console.info(
        "[IG Cron] Rinnakkainen ajo ehti lukita signaalin, siirrytään seuraavaan:",
        JSON.stringify({ signal_id: candidate.id, company: candidate.company.name })
      );
      continue;
    }

    return {
      candidate,
      lockTimestamp,
      skippedDuplicates,
      error: null,
    };
  }

  return {
    candidate: null,
    lockTimestamp: null,
    skippedDuplicates,
    error: null,
  };
}

async function releaseSignalLock(
  signalId: string,
  lockTimestamp: string,
  reason: string
): Promise<void> {
  try {
    const supabase = createAdminSupabaseClient();
    const { error } = await supabase
      .from("signals")
      .update({ ig_posted_at: null })
      .eq("id", signalId)
      .eq("ig_posted_at", lockTimestamp);

    if (error) {
      console.error(
        "[IG Cron] Lukituksen vapautus (ig_posted_at = null) epäonnistui:",
        JSON.stringify({ signal_id: signalId, reason, error: error.message })
      );
    } else {
      console.info(
        "[IG Cron] Lukitus vapautettu (ig_posted_at = null):",
        JSON.stringify({ signal_id: signalId, reason })
      );
    }
  } catch (err) {
    console.error(
      "[IG Cron] Poikkeus lukituksen vapautuksessa:",
      JSON.stringify({
        signal_id: signalId,
        reason,
        error: err instanceof Error ? err.message : String(err),
      })
    );
  }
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

  let lockedSignalId: string | null = null;
  let activeLockTimestamp: string | null = null;
  let keepLockOnError = false;

  try {
    // 1. Hae ja lukitse yksi julkaisukelpoinen signaali (24 h yrityskohtainen duplikaattiesto)
    const {
      candidate,
      lockTimestamp,
      skippedDuplicates,
      error: claimError,
    } = await claimNextPublishableSignal();

    if (claimError) {
      console.error("[IG Cron] Supabase-haku/lukitus epäonnistui:", claimError);
      return jsonUtf8(
        {
          ok: false,
          error: `Signaalin haku Supabasesta epäonnistui: ${claimError}`,
        },
        500
      );
    }

    if (!candidate || !lockTimestamp) {
      return jsonUtf8({
        ok: true,
        message: "Ei uusia julkaistavia signaaleja",
        ...(skippedDuplicates > 0
          ? { skipped_duplicates: skippedDuplicates }
          : {}),
      });
    }

    lockedSignalId = candidate.id;
    activeLockTimestamp = lockTimestamp;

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
      await releaseSignalLock(
        candidate.id,
        lockTimestamp,
        "media_create_failed"
      );
      lockedSignalId = null;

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

    // 3. Pollaa mediakontin tilaa 2 s välein (enintään 12 yritystä / 24 s) kunnes FINISHED
    const containerCheck = await waitForContainerFinished(
      creationId,
      igAccessToken
    );

    if (!containerCheck.ready) {
      const isContainerIncomplete = containerCheck.reason === "timeout";
      if (isContainerIncomplete) {
        // Kontti jäi kesken -> pidetään ig_posted_at lukittuna tuplapostauksen välttämiseksi
        keepLockOnError = true;
      } else {
        await releaseSignalLock(
          candidate.id,
          lockTimestamp,
          `container_${containerCheck.reason}`
        );
        lockedSignalId = null;
      }

      console.error(
        "[IG Cron] Mediakontti ei valmistunut julkaisukelpoiseksi (media_publish peruttiin):",
        JSON.stringify({
          signal_id: candidate.id,
          company: candidate.company.name,
          creation_id: creationId,
          reason: containerCheck.reason,
          status_code: containerCheck.statusCode,
          attempts: containerCheck.attempts,
          lock_kept: isContainerIncomplete,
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
          attempts: containerCheck.attempts,
          lock_kept: isContainerIncomplete,
          error:
            containerCheck.reason === "timeout"
              ? "Instagram-mediakontti jäi kesken (aikakatkaisu 24 s), julkaisua ei tehty."
              : "Instagram-kuvakontainerin käsittely epäonnistui Metassa.",
          meta_error: containerCheck.errorDetail,
        },
        502
      );
    }

    // 4. Vaihe B: Julkaise vasta kun status_code === "FINISHED"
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
      await releaseSignalLock(
        candidate.id,
        lockTimestamp,
        "media_publish_failed"
      );
      lockedSignalId = null;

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
    lockedSignalId = null;

    // Päivitä lopullinen julkaisuaikaleima (rivi oli jo lukittu lockTimestamp-arvolla)
    const supabase = createAdminSupabaseClient();
    const { error: updateError } = await supabase
      .from("signals")
      .update({ ig_posted_at: postedAt })
      .eq("id", candidate.id);

    if (updateError) {
      console.warn(
        "[IG Cron] Julkaisu onnistui Instagramiin (lukitusaikaleima on jo tallennettu), lopullisen aikaleiman päivitys epäonnistui:",
        JSON.stringify({
          signal_id: candidate.id,
          media_id: mediaId,
          error: updateError.message,
        })
      );
    } else {
      console.info(
        "[IG Cron] Instagram-julkaisu onnistui:",
        JSON.stringify({
          signal_id: candidate.id,
          company: candidate.company.name,
          temperature: candidate.company.current_temp,
          media_id: mediaId,
          poll_attempts: containerCheck.attempts,
          skipped_duplicates: skippedDuplicates,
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
      poll_attempts: containerCheck.attempts,
      skipped_duplicates: skippedDuplicates,
      ig_posted_at: postedAt,
      ...(updateError ? { db_update_warning: updateError.message } : {}),
    });
  } catch (err) {
    if (lockedSignalId && activeLockTimestamp && !keepLockOnError) {
      await releaseSignalLock(
        lockedSignalId,
        activeLockTimestamp,
        "unexpected_exception"
      );
    }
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
