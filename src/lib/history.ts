import type {
  CompanyHistorySummary,
  CyclicityStatus,
  Signal,
  TemperatureSnapshot,
} from "@/types/database";
import { classifySignalStage } from "@/lib/scoring";

const DAY_MS = 24 * 60 * 60 * 1000;
const EPISODE_GAP_MS = 30 * DAY_MS;

/**
 * Laskee yrityksen YT-historian ja syklisyysarvion yhdistäen `signals`- ja `temperature_snapshots`-rivit:
 * - Jos yrityksellä on 2 tai useampia erillisiä YT-/riskipiikkejä yli 30 päivän välein -> "Toistuva riskisykli"
 * - Jos yrityksellä on yksittäinen riskipiikki tai YT-merkintä -> "Yksittäinen piikki"
 * - Muuten -> "Vakaa historia"
 */
export function computeCompanyHistorySummary(
  signals: Pick<
    Signal,
    "event_type" | "severity" | "published_at" | "title" | "ai_summary"
  >[],
  snapshots: Pick<TemperatureSnapshot, "snapshot_date" | "temp">[],
  currentTemp: number
): CompanyHistorySummary {
  const sortedSignalsDesc = [...signals].sort(
    (a, b) => Date.parse(b.published_at) - Date.parse(a.published_at)
  );

  const latestSignalAt = sortedSignalsDesc[0]?.published_at ?? null;

  const snapshotPeak = snapshots.reduce(
    (max, s) => (s.temp > max ? s.temp : max),
    0
  );
  const peakTemp = Math.max(Math.round(currentTemp), Math.round(snapshotPeak));

  // Kerää kaikki riskipiikkien aikaleimat (riskisignaalit + >= 60° lämpötilapiikit)
  const riskTimestamps: number[] = [];

  for (const sig of signals) {
    const ts = Date.parse(sig.published_at);
    if (Number.isNaN(ts)) continue;
    const stage = classifySignalStage(sig);
    const isRiskEvent =
      stage === "active_yt" ||
      stage === "early_warning" ||
      (sig.event_type !== "hiring" &&
        sig.event_type !== "layoff_end" &&
        sig.severity >= 35);

    if (isRiskEvent) {
      riskTimestamps.push(ts);
    }
  }

  for (const snap of snapshots) {
    if (snap.temp >= 60) {
      const ts = Date.parse(snap.snapshot_date);
      if (!Number.isNaN(ts)) {
        riskTimestamps.push(ts);
      }
    }
  }

  riskTimestamps.sort((a, b) => a - b);

  // Ryhmittele yli 30 päivän välein esiintyvät erilliset YT-/riskijaksot
  let distinctRiskEpisodes = 0;
  let lastEpisodeEndTs = -Infinity;

  for (const ts of riskTimestamps) {
    if (distinctRiskEpisodes === 0) {
      distinctRiskEpisodes = 1;
      lastEpisodeEndTs = ts;
    } else if (ts - lastEpisodeEndTs > EPISODE_GAP_MS) {
      distinctRiskEpisodes += 1;
      lastEpisodeEndTs = ts;
    } else {
      lastEpisodeEndTs = ts;
    }
  }

  const hasNonHiringSignal = signals.some((s) => s.event_type !== "hiring");

  let cyclicityStatus: CyclicityStatus;
  let cyclicityLabel: string;

  if (distinctRiskEpisodes >= 2) {
    cyclicityStatus = "recurring";
    cyclicityLabel = "Toistuva riskisykli";
  } else if (
    distinctRiskEpisodes === 1 ||
    peakTemp >= 40 ||
    hasNonHiringSignal
  ) {
    cyclicityStatus = "single_spike";
    cyclicityLabel = "Yksittäinen piikki";
  } else {
    cyclicityStatus = "stable";
    cyclicityLabel = "Vakaa historia";
  }

  return {
    latest_signal_at: latestSignalAt,
    signal_count: signals.length,
    peak_temp: peakTemp,
    cyclicity_status: cyclicityStatus,
    cyclicity_label: cyclicityLabel,
    distinct_risk_episodes: distinctRiskEpisodes,
  };
}

export function formatRelativeDaysAgoFi(
  isoDate: string,
  nowMs = Date.now()
): string {
  const ts = Date.parse(isoDate);
  if (Number.isNaN(ts)) return "";
  const diffDays = Math.max(0, Math.floor((nowMs - ts) / DAY_MS));
  if (diffDays === 0) return "tänään";
  if (diffDays === 1) return "1 pv sitten";
  if (diffDays < 30) return `${diffDays} pv sitten`;
  const months = Math.floor(diffDays / 30);
  if (months < 12) return `${months} kk sitten`;
  const years = Math.floor(diffDays / 365);
  return `${years} v sitten`;
}
