import type {
  CompanyPhase,
  SignalEventType,
  SignalSourceType,
  SignalStage,
} from "@/types/database";

export const CONCLUDED_TEMP_CAP = 45;
export const CONCLUDED_TEMP_FLOOR = 30;
export const EARLY_WARNING_TEMP_FLOOR = 65;
export const EARLY_WARNING_TEMP_CAP = 82;
export const ACTIVE_YT_TEMP_FLOOR = 85;
export const NON_CRITICAL_TEMP_CAP = 79;

export interface ScoringSignalInput {
  source_type: SignalSourceType;
  event_type: SignalEventType;
  severity: number;
  published_at: string;
  title?: string | null;
  ai_summary?: string | null;
}

const EARLY_WARNING_REGEX =
  /(tulosvaroitus|negatiivinen tulosvaroitus|profit warning|säästöohjelm|kannattavuusohjelm|tehostamisohjelm|sopeutustarve|sopeuttamistarve|lomautusvaroitus|heikentyneet näkym|heikentää näkym|laskee ohjeistus|laski ohjeistus|ohjeistuksen lasku|ohjeistusta alaspäin|tulosennuste|tulosohjeistus|kustannussääst|säästötavoit|säästökuur)/i;

const SEVERE_EARLY_WARNING_REGEX =
  /(negatiivinen tulosvaroitus|tulosvaroitus|profit warning|ohjeistuksen lasku|laskee ohjeistus|laski ohjeistus|laskee merkittävästi|merkittävästi heikom|romaht|syöksyy tappiolle)/i;

const CONCLUDED_TEXT_REGEX =
  /((muutosneuvottelut|yt-neuvottelut|neuvottelut)\s+(ovat\s+)?(päättyneet|päättyivät|saatiin päätökseen|saatu päätökseen|ovat ohi|on saatu päätökseen)|(päätti|saattoi päätökseen|sai päätökseen)\s+(muutosneuvottelut|yt-neuvottelut)|\byt\s+päättyneet\b)/i;

// 12 h suoja saman päivän uutiskaikujen varalta `layoff_end` <-> `layoff_start` -välillä
const SAME_CYCLE_LAYOFF_GRACE_MS = 12 * 60 * 60 * 1000;

export function isConcludedText(text: string): boolean {
  return CONCLUDED_TEXT_REGEX.test(text);
}

/**
 * Normalisoi signaalin tapahtumatyypin: jos otsikko/tiivistelmä kertoo yksiselitteisesti
 * muutosneuvottelujen jo päättyneen, käsitellään se aina `layoff_end`-tilana.
 */
export function resolveEffectiveEventType(
  eventType: SignalEventType,
  text = ""
): SignalEventType {
  if (eventType === "layoff_end") return "layoff_end";
  if (eventType === "layoff_start" && text && isConcludedText(text)) {
    return "layoff_end";
  }
  return eventType;
}

/**
 * Luokittelee yksittäisen signaalin neljään selkeään vaiheluokkaan
 * ilman tietokantamigraatiota:
 * - `active_yt`: Muutosneuvottelut (alkavat / käynnissä / neuvottelukutsu)
 * - `finished_yt`: YT päättyneet
 * - `early_warning`: Ennakkosignaali (tulosvaroitus, säästö-/tehostamis-/kannattavuusohjelma, sopeutustarve, lomautusvaroitus)
 * - `neutral`: Rekrytointi tai muu neutraali havainto
 */
export function classifySignalStage(
  signal: Pick<ScoringSignalInput, "event_type" | "title" | "ai_summary">
): SignalStage {
  const combined = `${signal.title ?? ""} ${signal.ai_summary ?? ""}`;
  const effectiveType = resolveEffectiveEventType(signal.event_type, combined);

  if (effectiveType === "layoff_end") return "finished_yt";
  if (effectiveType === "layoff_start") return "active_yt";
  if (effectiveType === "profit_warning" || effectiveType === "furlough") {
    return "early_warning";
  }
  if (effectiveType !== "hiring" && EARLY_WARNING_REGEX.test(combined)) {
    return "early_warning";
  }
  return "neutral";
}

/**
 * Palauttaa signaalille tarkan suomenkielisen tyyppimerkinnän aikajanalle
 * (esim. "Negatiivinen tulosvaroitus", "Säästöohjelma", "Kannattavuusohjelma", "Muutosneuvottelut").
 */
export function getSignalSpecificLabel(
  signal: Pick<ScoringSignalInput, "event_type" | "title" | "ai_summary">
): string {
  const combined = `${signal.title ?? ""} ${signal.ai_summary ?? ""}`;
  const effectiveType = resolveEffectiveEventType(signal.event_type, combined);

  if (effectiveType === "layoff_end") return "YT päättyneet";
  if (effectiveType === "layoff_start") {
    if (/neuvottelukutsu|kutsuu\s+muutosneuvottelu/i.test(combined)) {
      return "Neuvottelukutsu";
    }
    return "Muutosneuvottelut";
  }
  if (effectiveType === "hiring") return "Rekrytointi / kasvu";

  // Tarkenna ennakkosignaalin tarkka alatyyppi otsikon ja tiivistelmän perusteella
  if (/negatiivinen tulosvaroitus/i.test(combined)) {
    return "Negatiivinen tulosvaroitus";
  }
  if (/tulosvaroitus|profit warning/i.test(combined)) {
    return "Tulosvaroitus";
  }
  if (/ohjeistuksen lasku|laskee ohjeistus|laski ohjeistus|ohjeistusta alaspäin/i.test(combined)) {
    return "Ohjeistuksen lasku";
  }
  if (/kannattavuusohjelm/i.test(combined)) {
    return "Kannattavuusohjelma";
  }
  if (/tehostamisohjelm/i.test(combined)) {
    return "Tehostamisohjelma";
  }
  if (/säästöohjelm|kustannussääst|säästökuur/i.test(combined)) {
    return "Säästöohjelma";
  }
  if (/lomautusvaroitus/i.test(combined)) {
    return "Lomautusvaroitus";
  }
  if (/sopeutustarve|sopeuttamistarve/i.test(combined)) {
    return "Sopeutustarve";
  }
  if (effectiveType === "furlough") return "Lomautus";
  if (effectiveType === "profit_warning") return "Tulos- / säästövaroitus";
  if (effectiveType === "rumor") return "Keskusteluhuhu";
  return "Signaali";
}

function clampInt(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

/**
 * Kalibroi yksittäisen uutis-/tiedotesignaalin `severity`-arvon (-20..100)
 * vaiheluokkien mukaisesti:
 * - `active_yt` (`layoff_start`): 80..95 -> lämpötila 85–100°
 * - `early_warning` (`profit_warning` / `furlough`): 62..82 -> lämpötila 65–82°
 * - `finished_yt` (`layoff_end`): 20..35 -> lämpötila max 45°
 * - `rumor`: 10..25
 * - `hiring`: -20..-10
 */
export function calibrateSignalSeverity(
  eventType: SignalEventType,
  rawSeverity: number,
  text = ""
): number {
  const num = Number.isFinite(rawSeverity) ? rawSeverity : 40;
  const effectiveType = resolveEffectiveEventType(eventType, text);

  switch (effectiveType) {
    case "layoff_start":
      return clampInt(Math.max(80, num), 80, 95);

    case "profit_warning": {
      const isSevere = SEVERE_EARLY_WARNING_REGEX.test(text) || num >= 78;
      if (isSevere) {
        return clampInt(Math.max(74, num), 74, 82);
      }
      return clampInt(Math.max(64, num), 62, 76);
    }

    case "furlough":
      return clampInt(Math.max(58, num), 55, 74);

    case "layoff_end":
      return clampInt(
        Math.min(35, Math.max(20, Math.round(num * 0.42))),
        20,
        35
      );

    case "rumor":
      return clampInt(num, 10, 25);

    case "hiring":
      return clampInt(num > 0 ? -15 : num, -20, -10);

    default:
      return clampInt(num, -20, 100);
  }
}

export interface EvaluatedSignalState {
  /** Yrityksen neljästä vaiheesta määritetty nykyinen tilannevaihe */
  currentPhase: CompanyPhase;
  /** True, kun uusin/hallitseva tila on `YT päättyneet` ilman uudempaa ennakkosignaalia tai uutta neuvottelukierrosta */
  isConcluded: boolean;
  /** True, kun yhtiöllä on aktiivinen `active_yt`-neuvottelukierros käynnissä */
  hasActiveYt: boolean;
  /** True, kun yhtiöllä on tuore (<= 90 vrk) `early_warning`-ennakkosignaali */
  hasEarlyWarning: boolean;
  /** True, kun yhtiöllä on vakava tulosvaroitus / ohjeistuksen lasku (sallii nousun 80–82° vyöhykkeelle) */
  hasSevereEarlyWarning: boolean;
  /** Laskettu ennakkosignaalin tavoitelämpötila (65–82°) */
  earlyWarningTargetTemp: number | null;
  /** Aktiivisten muutosneuvottelujen lattialämpötila (85–96°) */
  activeYtFloorTemp: number | null;
}

/**
 * Analysoi yrityksen signaalihistorian ja määrittää:
 * - Onko uusin/hallitseva tila `finished_yt` (`YT päättyneet`), vai onko sen jälkeen tullut uudempi `early_warning` tai `active_yt`
 * - Ennakkosignaalien (`65–82°`) ja aktiivisten muutosneuvottelujen (`85–100°`) tavoitetasot
 */
export function evaluateCompanySignals(
  signals: ScoringSignalInput[],
  nowMs = Date.now(),
  existingStatusLabel?: string | null
): EvaluatedSignalState {
  const statusIndicatesConcluded = Boolean(
    existingStatusLabel && /päättyneet|päättynyt/i.test(existingStatusLabel)
  );

  if (signals.length === 0) {
    return {
      currentPhase: statusIndicatesConcluded ? "finished_yt" : "stable",
      isConcluded: statusIndicatesConcluded,
      hasActiveYt: false,
      hasEarlyWarning: false,
      hasSevereEarlyWarning: false,
      earlyWarningTargetTemp: null,
      activeYtFloorTemp: null,
    };
  }

  const editorialSignals = signals.filter(
    (s) => s.source_type === "official" || s.source_type === "news"
  );
  const pool = editorialSignals.length > 0 ? editorialSignals : signals;

  const sorted = [...pool]
    .map((sig) => ({
      ...sig,
      stage: classifySignalStage(sig),
      ts: Date.parse(sig.published_at),
    }))
    .sort((a, b) => (Number.isNaN(b.ts) ? 0 : b.ts) - (Number.isNaN(a.ts) ? 0 : a.ts));

  // Etsi tuorein `finished_yt`-tapahtuma
  let latestEndTs = -Infinity;
  for (const sig of sorted) {
    if (sig.stage === "finished_yt" && !Number.isNaN(sig.ts) && sig.ts > latestEndTs) {
      latestEndTs = sig.ts;
    }
  }

  // Tarkista, onko päättyneiden neuvottelujen JÄLKEEN tullut uudempi `early_warning` tai `active_yt`
  // Huom: `early_warning` aktivoi heti kun ts > latestEndTs; `active_yt` aktivoi kun ts > latestEndTs + 12h (estää saman päivän uutiskaikujen virheellisen uudelleenavauksen)
  const hasNewerActiveOrWarningAfterEnd =
    latestEndTs > -Infinity &&
    sorted.some((sig) => {
      if (Number.isNaN(sig.ts)) return false;
      if (sig.stage === "early_warning") {
        return sig.ts > latestEndTs;
      }
      if (sig.stage === "active_yt") {
        return sig.ts > latestEndTs + SAME_CYCLE_LAYOFF_GRACE_MS;
      }
      return false;
    });

  const latestSubstantive = sorted.find(
    (s) => s.stage !== "neutral"
  );

  const isConcluded =
    (latestEndTs > -Infinity && !hasNewerActiveOrWarningAfterEnd) ||
    (statusIndicatesConcluded &&
      (!latestSubstantive || latestSubstantive.stage === "finished_yt"));

  if (isConcluded) {
    return {
      currentPhase: "finished_yt",
      isConcluded: true,
      hasActiveYt: false,
      hasEarlyWarning: false,
      hasSevereEarlyWarning: false,
      earlyWarningTargetTemp: null,
      activeYtFloorTemp: null,
    };
  }

  // Tarkastele päättymättömiä signaaleja (julkaistu viimeisimmän `finished_yt`:n jälkeen, <= 90 vrk)
  const cutoff90d = nowMs - 90 * 24 * 60 * 60 * 1000;
  const activeSignals = sorted.filter((sig) => {
    if (Number.isNaN(sig.ts) || sig.ts < cutoff90d) return false;
    if (latestEndTs > -Infinity) {
      if (sig.stage === "early_warning") {
        if (sig.ts <= latestEndTs) return false;
      } else if (sig.ts <= latestEndTs + SAME_CYCLE_LAYOFF_GRACE_MS) {
        return false;
      }
    }
    return true;
  });

  let hasActiveYt = false;
  let hasEarlyWarning = false;
  let hasSevereEarlyWarning = false;
  let earlyWarningTargetTemp: number | null = null;
  let activeYtFloorTemp: number | null = null;

  for (const sig of activeSignals) {
    const ageDays = Math.max(0, (nowMs - sig.ts) / (24 * 60 * 60 * 1000));
    const recencyFactor =
      ageDays <= 14 ? 1 : Math.max(0.88, 1 - ((ageDays - 14) / 76) * 0.12);
    const combinedText = `${sig.title ?? ""} ${sig.ai_summary ?? ""}`;

    if (sig.stage === "active_yt") {
      hasActiveYt = true;
      // Aktiiviset muutosneuvottelut / neuvottelukutsu -> 85–100° vyöhyke
      const sev = sig.severity > 0 ? sig.severity : 85;
      const base = clampInt(85 + ((Math.max(65, sev) - 65) / 30) * 13, 85, 98);
      const target =
        ageDays <= 45
          ? Math.max(ACTIVE_YT_TEMP_FLOOR, Math.round(base * recencyFactor))
          : Math.max(80, Math.round(base * recencyFactor));

      activeYtFloorTemp =
        activeYtFloorTemp === null
          ? target
          : Math.max(activeYtFloorTemp, target);
    }

    if (sig.stage === "early_warning") {
      hasEarlyWarning = true;
      const sev = sig.severity > 0 ? sig.severity : 68;
      const isSevere =
        SEVERE_EARLY_WARNING_REGEX.test(combinedText) || sev >= 76;

      if (isSevere) {
        hasSevereEarlyWarning = true;
      }

      // Ennakkosignaalit (tulosvaroitus, ohjeistuksen lasku, säästö-/tehostamis-/kannattavuusohjelma, sopeutustarve, lomautusvaroitus): 65–82°
      const rawTarget = isSevere
        ? clampInt(
            75 + ((Math.max(68, Math.min(90, sev)) - 68) / 22) * 7,
            75,
            EARLY_WARNING_TEMP_CAP
          )
        : clampInt(
            EARLY_WARNING_TEMP_FLOOR +
              ((Math.max(45, Math.min(82, sev)) - 45) / 37) * 14,
            EARLY_WARNING_TEMP_FLOOR,
            NON_CRITICAL_TEMP_CAP
          );

      const decayedTarget = Math.max(
        EARLY_WARNING_TEMP_FLOOR,
        Math.min(
          isSevere ? EARLY_WARNING_TEMP_CAP : NON_CRITICAL_TEMP_CAP,
          Math.round(rawTarget * recencyFactor)
        )
      );

      earlyWarningTargetTemp =
        earlyWarningTargetTemp === null
          ? decayedTarget
          : Math.max(earlyWarningTargetTemp, decayedTarget);
    }
  }

  const currentPhase: CompanyPhase = hasActiveYt
    ? "active_yt"
    : hasEarlyWarning
      ? "early_warning"
      : "stable";

  return {
    currentPhase,
    isConcluded: false,
    hasActiveYt,
    hasEarlyWarning,
    hasSevereEarlyWarning,
    earlyWarningTargetTemp,
    activeYtFloorTemp,
  };
}

export interface PredictiveTempResult {
  temp: number;
  isConcluded: boolean;
  currentPhase: CompanyPhase;
  statusLabelOverride: string | null;
}

/**
 * Soveltaa YT-tutkan ennakoivan pisteytyksen lämpötilaan (0–100°):
 * 1. `finished_yt` (`YT päättyneet`): yläraja 45° (`30–45°`), ellei sen jälkeen ole tullut uudempaa ennakkosignaalia tai neuvottelukierrosta.
 * 2. `early_warning` (Ennakkosignaali): 65–82° (vakava tulosvaroitus max 82°, säästö-/kannattavuusohjelmat 65–79°).
 * 3. `active_yt` (Muutosneuvottelut): 85–100°.
 */
export function applyPredictiveTempRules(
  rawTemp: number,
  signals: ScoringSignalInput[],
  nowMs = Date.now(),
  existingStatusLabel?: string | null
): PredictiveTempResult {
  const baseTemp = clampInt(rawTemp, 0, 100);
  const state = evaluateCompanySignals(signals, nowMs, existingStatusLabel);

  // 1. Päättyneet muutosneuvottelut: enintään 45° (30–45° rauhallinen jälkitila)
  if (state.isConcluded) {
    const cappedTemp =
      baseTemp > CONCLUDED_TEMP_FLOOR
        ? Math.min(
            baseTemp,
            CONCLUDED_TEMP_CAP,
            clampInt(
              CONCLUDED_TEMP_FLOOR +
                ((baseTemp - CONCLUDED_TEMP_FLOOR) /
                  (100 - CONCLUDED_TEMP_FLOOR)) *
                  (CONCLUDED_TEMP_CAP - CONCLUDED_TEMP_FLOOR),
              CONCLUDED_TEMP_FLOOR,
              CONCLUDED_TEMP_CAP
            )
          )
        : Math.min(CONCLUDED_TEMP_CAP, baseTemp);

    return {
      temp: cappedTemp,
      isConcluded: true,
      currentPhase: "finished_yt",
      statusLabelOverride: "YT päättyneet",
    };
  }

  let adjusted = baseTemp;

  // 2. Painota ennakkosignaaleja (65–82°)
  if (state.earlyWarningTargetTemp !== null) {
    adjusted = Math.max(adjusted, state.earlyWarningTargetTemp);
  }

  // 3. Aktiiviset muutosneuvottelut -> 85–100°
  if (state.activeYtFloorTemp !== null) {
    adjusted = Math.max(adjusted, state.activeYtFloorTemp);
  }

  // Pidä 85–100° varattuna aktiivisille muutosneuvotteluille (ennakkosignaalit enintään 82°)
  if (!state.hasActiveYt) {
    if (state.hasSevereEarlyWarning) {
      adjusted = Math.min(adjusted, EARLY_WARNING_TEMP_CAP);
    } else if (adjusted >= 80) {
      adjusted = NON_CRITICAL_TEMP_CAP;
    }
  }

  const finalTemp = clampInt(adjusted, 0, 100);
  const currentPhase: CompanyPhase =
    state.currentPhase !== "stable"
      ? state.currentPhase
      : finalTemp >= 30
        ? "early_warning"
        : "stable";

  return {
    temp: finalTemp,
    isConcluded: false,
    currentPhase,
    statusLabelOverride: null,
  };
}
