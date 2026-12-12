export const INDUSTRIES = [
  "IT & Telekom",
  "Teollisuus",
  "Kauppa & Palvelut",
  "Rahoitus & Vakuutus",
  "Rakentaminen & Logistiikka",
  "Energia & Terveys",
  "Julkinen & Koulutus",
] as const;

export type Industry = (typeof INDUSTRIES)[number];

export type SignalSourceType = "official" | "news" | "social";

export const SIGNAL_EVENT_TYPES = [
  "layoff_start",
  "layoff_end",
  "furlough",
  "profit_warning",
  "rumor",
  "hiring",
] as const;

export type SignalEventType = (typeof SIGNAL_EVENT_TYPES)[number];

/**
 * Johdettu signaalin vaiheluokka (ei vaadi uusia tietokantasarakkeita):
 * - early_warning: Ennakkosignaali (tulosvaroitus, säästö-/tehostamis-/kannattavuusohjelma, sopeutustarve, lomautusvaroitus)
 * - active_yt: Käynnissä olevat tai alkavat muutosneuvottelut
 * - finished_yt: Päättyneet muutosneuvottelut
 * - neutral: Rekrytointi tai neutraali keskusteluhavainto
 */
export type SignalStage =
  | "early_warning"
  | "active_yt"
  | "finished_yt"
  | "neutral";

/**
 * Yrityksen 4-portainen tilannevaihe yrityssivun vaiheindikaattorille:
 * 1. Vakaa -> 2. Ennakkosignaali -> 3. Muutosneuvottelut -> 4. YT päättyneet
 */
export type CompanyPhase =
  | "stable"
  | "early_warning"
  | "active_yt"
  | "finished_yt";

/**
 * community_pulses.sentiment: 1 = Vakaa, 2 = Kireää, 3 = Säästökuuri
 */
export type PulseSentiment = 1 | 2 | 3;

export type TimeframeKey = "30d" | "6m" | "12m";

/**
 * Vastaa täsmälleen Supabasen `companies`-taulun sarakkeita.
 */
export interface Company {
  id: string;
  business_id: string;
  name: string;
  slug: string;
  aliases: string[];
  industry: Industry;
  employee_count_band: string | null;
  current_temp: number; // integer 0..100
  temp_delta_24h: number;
  status_label: string;
  updated_at: string;
}

/**
 * Palvelinpuolella `signals`- ja `temperature_snapshots`-tauluista rikastettu näkymä käyttöliittymää varten.
 */
export interface CompanyWithMetrics extends Company {
  temp_30d: number;
  temp_6m: number;
  temp_12m: number;
  temp_delta_7d: number;
  latest_summary: string | null;
  latest_source_url: string | null;
  latest_source_name: string | null;
  latest_event_type: SignalEventType | null;
  is_yt_concluded: boolean;
  current_phase: CompanyPhase;
  signal_count_30d: number;
  signal_count_6m: number;
  signal_count_12m: number;
  pulse_count: number;
}

/**
 * Vastaa täsmälleen Supabasen `signals`-taulun sarakkeita ja CHECK-rajoitteita.
 */
export interface Signal {
  id: string;
  company_id: string;
  source_type: SignalSourceType;
  source_name: string;
  source_url: string;
  title: string;
  event_type: SignalEventType;
  severity: number; // integer -20..100
  confidence: number; // float 0.0..1.0
  ai_summary: string;
  published_at: string;
  created_at: string;
  ig_posted_at?: string | null;
}

/**
 * Vastaa täsmälleen Supabasen `community_pulses`-taulun sarakkeita.
 */
export interface CommunityPulse {
  id: string;
  company_id: string;
  sentiment: PulseSentiment; // 1 = Vakaa, 2 = Kireää, 3 = Säästökuuri
  ip_hash: string;
  created_at: string;
}

/**
 * Vastaa täsmälleen Supabasen `temperature_snapshots`-taulun sarakkeita.
 */
export interface TemperatureSnapshot {
  company_id: string;
  snapshot_date: string;
  temp: number; // integer 0..100
}

export interface PulseSummary {
  vakaa: number;
  kireaa: number;
  saastokuuri: number;
  total: number;
}

export interface CorrectionSubmission {
  company_name: string;
  contact_email: string;
  signal_url?: string | null;
  message: string;
}

export interface MacroHistoryPoint {
  date: string; // YYYY-MM-DD
  avg_temp: number; // Koko seurantajoukon keskilämpö (1 desimaali)
  elevated_count: number; // >= 60° työnantajien määrä
  critical_count: number; // >= 80° työnantajien määrä
  snapshot_count: number; // Aktiivisten snapshot-rivien määrä päivänä
}

export type CyclicityStatus = "recurring" | "single_spike" | "stable";

export interface CompanyHistorySummary {
  latest_signal_at: string | null;
  signal_count: number;
  peak_temp: number;
  cyclicity_status: CyclicityStatus;
  cyclicity_label: string;
  distinct_risk_episodes: number;
}

export interface CompanyHistoryResponse {
  company_id: string;
  company_slug: string;
  signals: Signal[];
  snapshots: TemperatureSnapshot[];
  summary: CompanyHistorySummary;
}
