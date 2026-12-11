import type { SignalEventType, SignalSourceType } from "@/types/database";

export const CONCLUDED_TEMP_CAP = 45;
export const CONCLUDED_TEMP_FLOOR = 30;
export const NON_CRITICAL_TEMP_CAP = 79;
export const SEVERE_WARNING_TEMP_CAP = 85;

export interface ScoringSignalInput {
  source_type: SignalSourceType;
  event_type: SignalEventType;
  severity: number;
  published_at: string;
  title?: string | null;
  ai_summary?: string | null;
}

const PREDICTIVE_WARNING_REGEX =
  /(tulosvaroitus|negatiivinen tulosvaroitus|profit warning|säästöohjelm|kannattavuusohjelm|tehostamisohjelm|heikentyneet näkym|heikentää näkym|laskee ohjeistus|laski ohjeistus|ohjeistusta alaspäin|tulosennuste|säästötavoit|säästökuur)/i;

const SEVERE_PROFIT_WARNING_REGEX =
  /(tulosvaroitus|negatiivinen tulosvaroitus|profit warning|laskee merkittävästi|merkittävästi heikom|romaht|syöksyy tappiolle)/i;

const CONCLUDED_TEXT_REGEX =
  /((muutosneuvottelut|yt-neuvottelut|neuvottelut)\s+(ovat\s+)?(päättyneet|päättyivät|saatiin päätökseen|saatu päätökseen|ovat ohi|on saatu päätökseen)|(päätti|saattoi päätökseen|sai päätökseen)\s+(muutosneuvottelut|yt-neuvottelut)|\byt\s+päättyneet\b)/i;

const SAME_CYCLE_GRACE_MS = 24 * 60 * 60 * 1000;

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

const SUBSTANTIVE_EVENTS = new Set<SignalEventType>([
  "layoff_start",
  "layoff_end",
  "furlough",
  "profit_warning",
]);

function clampInt(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(val)));
}

/**
 * Kalibroi yksittäisen uutis-/tiedotesignaalin `severity`-arvon (-20..100)
 * ennakoivan YT-tutkan sääntöjen mukaiseksi:
 * - `layoff_start` (aktiiviset muutosneuvottelut / neuvottelukutsu): 72..95 (nostaa 80–100° tasolle)
 * - `profit_warning` (tulosvaroitus, säästöohjelma, kannattavuusohjelma, heikentyneet näkymät): 60..85 (nostaa 65–85° tasolle)
 * - `furlough` (lomautukset): 45..70
 * - `layoff_end` (päättyneet muutosneuvottelut): 20..35 (ei koskaan hälytystason pisteitä)
 * - `rumor`: 10..25
 * - `hiring`: -20..-10
 */
export function calibrateSignalSeverity(
  eventType: SignalEventType,
  rawSeverity: number,
  text = ""
): number {
  const num = Number.isFinite(rawSeverity) ? rawSeverity : 40;

  switch (eventType) {
    case "layoff_start":
      return clampInt(Math.max(72, num), 72, 95);

    case "profit_warning": {
      const isSevere =
        SEVERE_PROFIT_WARNING_REGEX.test(text) || num >= 80;
      if (isSevere) {
        return clampInt(Math.max(75, num), 75, 85);
      }
      return clampInt(Math.max(62, num), 60, 78);
    }

    case "furlough":
      return clampInt(num, 45, 70);

    case "layoff_end":
      return clampInt(Math.min(35, Math.max(20, Math.round(num * 0.42))), 20, 35);

    case "rumor":
      return clampInt(num, 10, 25);

    case "hiring":
      return clampInt(num > 0 ? -15 : num, -20, -10);

    default:
      return clampInt(num, -20, 100);
  }
}

export interface EvaluatedSignalState {
  /** True, kun uusin/hallitseva tila on `YT päättyneet` ilman sen jälkeistä uutta tulosvaroitusta tai neuvottelukierrosta */
  isConcluded: boolean;
  /** True, kun yhtiöllä on aktiivinen muutosneuvottelukierros käynnissä viimeisen 90 vrk ajalta */
  hasActiveLayoffStart: boolean;
  /** True, kun yhtiöllä on tuore (<= 90 vrk) ennakoiva signaali (tulosvaroitus, säästö-/kannattavuusohjelma, heikentyneet näkymät) */
  hasPredictiveWarning: boolean;
  /** True, kun yhtiöllä on vakava tulosvaroitus (sallii nousun 80–85° vyöhykkeelle) */
  hasSevereProfitWarning: boolean;
  /** Laskettu ennakoiva minimilämpötila (65–85°) ennakoiville signaaleille */
  predictiveTargetTemp: number | null;
  /** Aktiivisen neuvottelukierroksen minimilämpötila (80–95°) */
  activeLayoffFloorTemp: number | null;
}

/**
 * Analysoi yrityksen signaalihistorian ja määrittää sen hallitsevan tilan:
 * - Onko uusin/hallitseva tila `YT päättyneet` (ilman sen jälkeistä uutta neuvottelukierrosta tai varoitusta)
 * - Onko aktiivisia muutosneuvotteluja tai ennakoivia säästö-/tulosvaroitussignaaleja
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
      isConcluded: statusIndicatesConcluded,
      hasActiveLayoffStart: false,
      hasPredictiveWarning: false,
      hasSevereProfitWarning: false,
      predictiveTargetTemp: null,
      activeLayoffFloorTemp: null,
    };
  }

  const editorialSignals = signals.filter(
    (s) => s.source_type === "official" || s.source_type === "news"
  );
  const pool = editorialSignals.length > 0 ? editorialSignals : signals;

  const sorted = [...pool]
    .map((sig) => ({
      ...sig,
      effectiveEventType: resolveEffectiveEventType(
        sig.event_type,
        `${sig.title ?? ""} ${sig.ai_summary ?? ""}`
      ),
    }))
    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at));

  // Etsi tuorein `layoff_end`-tapahtuma
  let latestEndTs = -Infinity;
  for (const sig of sorted) {
    if (sig.effectiveEventType === "layoff_end") {
      const ts = Date.parse(sig.published_at);
      if (!Number.isNaN(ts) && ts > latestEndTs) {
        latestEndTs = ts;
      }
    }
  }

  // Tarkista, onko päättyneiden neuvottelujen JÄLKEEN (> 24 h) tullut uutta neuvottelukierrosta, lomautusta tai tulosvaroitusta
  const hasNewerSubstantiveAfterEnd =
    latestEndTs > -Infinity &&
    sorted.some((sig) => {
      if (
        sig.effectiveEventType !== "layoff_start" &&
        sig.effectiveEventType !== "profit_warning" &&
        sig.effectiveEventType !== "furlough"
      ) {
        return false;
      }
      const ts = Date.parse(sig.published_at);
      return !Number.isNaN(ts) && ts > latestEndTs + SAME_CYCLE_GRACE_MS;
    });

  const latestSubstantive = sorted.find((s) =>
    SUBSTANTIVE_EVENTS.has(s.effectiveEventType)
  );

  const isConcluded =
    (latestEndTs > -Infinity && !hasNewerSubstantiveAfterEnd) ||
    (statusIndicatesConcluded &&
      (!latestSubstantive ||
        latestSubstantive.effectiveEventType === "layoff_end"));

  if (isConcluded) {
    return {
      isConcluded: true,
      hasActiveLayoffStart: false,
      hasPredictiveWarning: false,
      hasSevereProfitWarning: false,
      predictiveTargetTemp: null,
      activeLayoffFloorTemp: null,
    };
  }

  // Tarkastele päättymättömiä signaaleja (julkaistu viimeisimmän `layoff_end`:n jälkeen, <= 90 vrk)
  const cutoff90d = nowMs - 90 * 24 * 60 * 60 * 1000;
  const activeSignals = sorted.filter((sig) => {
    const ts = Date.parse(sig.published_at);
    if (Number.isNaN(ts)) return false;
    if (ts < cutoff90d) return false;
    if (latestEndTs > -Infinity && ts <= latestEndTs + SAME_CYCLE_GRACE_MS) {
      return false;
    }
    return true;
  });

  let hasActiveLayoffStart = false;
  let hasPredictiveWarning = false;
  let hasSevereProfitWarning = false;
  let predictiveTargetTemp: number | null = null;
  let activeLayoffFloorTemp: number | null = null;

  for (const sig of activeSignals) {
    const ts = Date.parse(sig.published_at);
    const ageDays = Math.max(0, (nowMs - ts) / (24 * 60 * 60 * 1000));
    const recencyFactor =
      ageDays <= 14 ? 1 : Math.max(0.86, 1 - ((ageDays - 14) / 76) * 0.14);
    const combinedText = `${sig.title ?? ""} ${sig.ai_summary ?? ""}`;

    if (sig.effectiveEventType === "layoff_start") {
      hasActiveLayoffStart = true;
      // Aktiivinen neuvottelukierros tai tuore kutsu -> 80–95° vyöhyke
      const sev = sig.severity > 0 ? sig.severity : 82;
      const base = clampInt(80 + ((Math.max(60, sev) - 60) / 35) * 15, 80, 95);
      const target =
        ageDays <= 45
          ? Math.max(80, Math.round(base * recencyFactor))
          : Math.round(base * recencyFactor);
      activeLayoffFloorTemp =
        activeLayoffFloorTemp === null
          ? target
          : Math.max(activeLayoffFloorTemp, target);
    }

    const isPredictiveSignal =
      sig.effectiveEventType === "profit_warning" ||
      (sig.effectiveEventType !== "hiring" &&
        sig.effectiveEventType !== "layoff_end" &&
        PREDICTIVE_WARNING_REGEX.test(combinedText));

    if (isPredictiveSignal) {
      hasPredictiveWarning = true;
      const sev = sig.severity > 0 ? sig.severity : 68;
      const isSevere =
        sig.effectiveEventType === "profit_warning" &&
        (SEVERE_PROFIT_WARNING_REGEX.test(combinedText) || sev >= 78);

      if (isSevere) {
        hasSevereProfitWarning = true;
      }

      // Ennakoivat signaalit (tulosvaroitus, säästö-/kannattavuusohjelma, heikentyneet näkymät): 65–85°
      const rawTarget = isSevere
        ? clampInt(76 + ((Math.max(70, Math.min(95, sev)) - 70) / 25) * 9, 76, 85)
        : clampInt(65 + ((Math.max(45, Math.min(85, sev)) - 45) / 40) * 14, 65, 79);

      const decayedTarget = Math.max(
        65,
        Math.min(
          isSevere ? SEVERE_WARNING_TEMP_CAP : NON_CRITICAL_TEMP_CAP,
          Math.round(rawTarget * recencyFactor)
        )
      );

      predictiveTargetTemp =
        predictiveTargetTemp === null
          ? decayedTarget
          : Math.max(predictiveTargetTemp, decayedTarget);
    }
  }

  return {
    isConcluded: false,
    hasActiveLayoffStart,
    hasPredictiveWarning,
    hasSevereProfitWarning,
    predictiveTargetTemp,
    activeLayoffFloorTemp,
  };
}

export interface PredictiveTempResult {
  temp: number;
  isConcluded: boolean;
  statusLabelOverride: string | null;
}

/**
 * Soveltaa YT-tutkan ennakoivan pisteytyksen lämpötilaan (0–100°):
 * 1. `YT päättyneet` (hallitseva tila): yläraja 45° (`Math.min(score, 45)` / skaalautuu 30–45° välille).
 * 2. Ennakoivat signaalit (tulosvaroitus, säästö-/kannattavuusohjelma, heikentyneet näkymät): 65–85°.
 * 3. `80–100°` varattu vain aktiivisille muutosneuvotteluille, neuvottelukutsuille ja vakaville tulosvaroituksille.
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
      statusLabelOverride: "YT päättyneet",
    };
  }

  let adjusted = baseTemp;

  // 2. Painota ennakoivia signaaleja (65–85°)
  if (state.predictiveTargetTemp !== null) {
    adjusted = Math.max(adjusted, state.predictiveTargetTemp);
  }

  // Aktiiviset muutosneuvottelut pysyvät 80–100° vyöhykkeellä
  if (state.activeLayoffFloorTemp !== null) {
    adjusted = Math.max(adjusted, state.activeLayoffFloorTemp);
  }

  // 3. Pidä 80–100° varattuna aktiivisille neuvotteluille ja vakaville tulosvaroituksille
  if (!state.hasActiveLayoffStart) {
    if (state.hasSevereProfitWarning) {
      adjusted = Math.min(adjusted, SEVERE_WARNING_TEMP_CAP);
    } else if (adjusted >= 80) {
      adjusted = NON_CRITICAL_TEMP_CAP;
    }
  }

  return {
    temp: clampInt(adjusted, 0, 100),
    isConcluded: false,
    statusLabelOverride: null,
  };
}
