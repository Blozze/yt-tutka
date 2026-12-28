export type AnalyticsEventData = Record<string, string | number>;

declare global {
  interface Window {
    umami?: {
      track: (eventName: string, data?: AnalyticsEventData) => void;
    };
  }
}

/**
 * Lähettää mukautetun tapahtuman Umami Cloud -analytiikkaan.
 * Suoritetaan vain selaimessa eikä koskaan heitä virhettä, vaikka skripti olisi estetty.
 */
export function trackEvent(
  eventName: string,
  data?: AnalyticsEventData
): void {
  if (typeof window === "undefined") return;
  try {
    window.umami?.track(eventName, data);
  } catch {
    // Analytiikkavirheet eivät saa koskaan häiritä käyttäjäkokemusta
  }
}

/**
 * Ratkaisee uutislähteen nimen tai domainin `news_source_click`-tapahtumaa varten.
 */
export function resolveNewsSourceLabel(
  sourceName?: string | null,
  sourceUrl?: string | null
): string {
  const cleanedName = sourceName?.trim();
  if (cleanedName) return cleanedName;

  if (sourceUrl) {
    try {
      return new URL(sourceUrl).hostname.replace(/^www\./i, "");
    } catch {
      // Virheellinen URL -> käytetään oletusarvoa
    }
  }

  return "unknown";
}
