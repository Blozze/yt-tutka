import { formatShortCompanyName } from "@/lib/seo";
import { formatFinnishDate, getTempStyle } from "@/lib/temperature";
import type { SignalEventType } from "@/types/database";

const MAX_CAPTION_LENGTH = 2200;
const DEFAULT_SUMMARY_MAX_LENGTH = 240;
const MAX_HASHTAGS = 5;
const MAX_COMPANY_TAG_LENGTH = 28;

export interface InstagramCaptionInput {
  title: string;
  ai_summary: string;
  source_name: string;
  event_type: SignalEventType;
  published_at: string;
  company: {
    name: string;
    industry: string;
    current_temp: number;
    status_label?: string;
  };
}

/**
 * Poistaa otsikosta ja tiivistelmästä raa'at URL-osoitteet, ylimääräiset rivinvaihdot,
 * roskamerkit (esim. RSS-syötteiden "👉 http://..." -lisäykset) ja peräkkäiset välilyönnit.
 */
export function cleanTextForCaption(raw: string): string {
  if (!raw) return "";

  const hadUrl = /https?:\/\/\S+|\bwww\.\S+/i.test(raw);

  let cleaned = raw
    // Poista raa'at URL-osoitteet
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(/\bwww\.[^\s)\]]+/gi, " ")
    // Poista yleiset HTML-entiteetit ja jäännöstagit
    .replace(/&nbsp;/gi, " ")
    .replace(/<[^>]+>/g, " ")
    // Korvaa rivinvaihdot, sarkaimet, ohjausmerkit ja nollaleveysmerkit välilyönnillä
    .replace(/[\r\n\t\u0000-\u001F\u007F\u200B-\u200D\uFEFF\u00AD]+/g, " ")
    // Poista RSS-syötteiden osoitin-, linkki- ja roskamerkit
    .replace(/[👉👈👇👆🔗➡️➡➔➜➤►▸▪•◆◇■□\uFFFD]+/gu, " ")
    // Poista URL-poiston jäljelle jättämät tyhjät sulkeet
    .replace(/\(\s*\)|\[\s*\]/g, " ")
    // Tiivistä peräkkäiset välilyönnit
    .replace(/\s+/g, " ")
    // Siivoa välilyönnit välimerkkien edestä
    .replace(/\s+([,.;:!?])/g, "$1")
    .trim();

  if (hadUrl) {
    cleaned = cleaned
      .replace(
        /(?:^|\s)(?:lue\s+lisää|read\s+more|lisätietoa|lähde)\s*[:–—-]*\s*$/i,
        ""
      )
      .replace(/[\s|:;–—/»›-]+$/, "")
      .trim();
  }

  return cleaned;
}

/**
 * Katkaisee tekstin siististi sanarajalta annettuun enimmäispituuteen ja lisää "..." perään.
 */
export function truncateAtWordBoundary(
  text: string,
  maxLength = DEFAULT_SUMMARY_MAX_LENGTH
): string {
  const normalized = text.trim();
  if (!normalized || maxLength <= 0) return "";
  if (normalized.length <= maxLength) return normalized;
  if (maxLength <= 3) return normalized.slice(0, maxLength);

  const budget = maxLength - 3;
  let sliced = normalized.slice(0, budget);

  const nextChar = normalized[budget];
  if (nextChar && !/\s/.test(nextChar)) {
    const lastSpace = sliced.lastIndexOf(" ");
    if (lastSpace >= Math.floor(budget * 0.4)) {
      sliced = sliced.slice(0, lastSpace);
    }
  }

  sliced = sliced.replace(/[\s.,;:–—-]+$/, "").trim();
  if (!sliced) {
    sliced = normalized.slice(0, budget).trim();
  }

  return `${sliced}...`;
}

/**
 * Muodostaa enintään 5 duplikaatitonta brändi- ja aihehashtagia.
 */
export function buildInstagramHashtags(params: {
  shortName: string;
  eventType: SignalEventType;
  cleanTitle: string;
}): string[] {
  const { shortName, eventType, cleanTitle } = params;
  const tags: string[] = [];
  const seen = new Set<string>();

  const addTag = (rawTag: string) => {
    if (tags.length >= MAX_HASHTAGS) return;
    const normalized = rawTag.startsWith("#") ? rawTag : `#${rawTag}`;
    const key = normalized.toLowerCase();
    if (normalized.length <= 1 || seen.has(key)) return;
    seen.add(key);
    tags.push(normalized);
  };

  // 1. Aina ensimmäisenä bränditunniste
  addTag("#yttutka");

  // 2. Siistitty yritystag (säilytä kirjaimet ml. äöå ja numerot, pois jos yli 28 merkkiä)
  const companyTagBody = shortName.replace(/[^\p{L}\p{N}]/gu, "");
  if (
    companyTagBody.length > 0 &&
    companyTagBody.length + 1 <= MAX_COMPANY_TAG_LENGTH
  ) {
    addTag(`#${companyTagBody}`);
  }

  // 3. Kaksi aiheeseen osuvaa tunnistetta
  const isProfitWarning =
    eventType === "profit_warning" || /tulosvaroitu/i.test(cleanTitle);

  if (isProfitWarning) {
    addTag("#tulosvaroitus");
    addTag("#muutosneuvottelut");
  } else {
    addTag("#muutosneuvottelut");
    addTag("#ytneuvottelut");
  }

  // 4. #työelämä ensin; #suomi vain jos tagien määrä jäisi muuten alle 5:n
  addTag("#työelämä");
  if (tags.length < MAX_HASHTAGS) {
    addTag("#suomi");
  }

  return tags;
}

/**
 * Rakentaa Instagram-julkaisun kuvatekstin ja varmistaa, ettei 2 200 merkin raja ylity.
 */
export function buildInstagramCaption(candidate: InstagramCaptionInput): string {
  const score = Math.max(
    0,
    Math.min(100, Math.round(candidate.company.current_temp))
  );
  const isConcluded = candidate.event_type === "layoff_end";
  const tempStyle = getTempStyle(score, isConcluded);
  const statusLabel = tempStyle.shortLabel;

  const severityEmoji = isConcluded
    ? "⚪"
    : score >= 80
      ? "🔴"
      : score >= 60
        ? "🟠"
        : score >= 40
          ? "🟡"
          : "🟢";

  const cleanedCompanyName = cleanTextForCaption(candidate.company.name || "");
  const shortName =
    formatShortCompanyName(cleanedCompanyName) || cleanedCompanyName;

  const cleanTitle = cleanTextForCaption(candidate.title || "");
  const cleanSummaryRaw = cleanTextForCaption(candidate.ai_summary || "");
  const hasDistinctSummary =
    cleanSummaryRaw.length > 0 &&
    cleanSummaryRaw.toLowerCase() !== cleanTitle.toLowerCase();

  const sector = cleanTextForCaption(candidate.company.industry || "");
  const source = cleanTextForCaption(candidate.source_name || "");
  const formattedDateFi = candidate.published_at
    ? formatFinnishDate(candidate.published_at)
    : "";

  const infoLines: string[] = [
    `📊 YT-lämpötila: ${score}° / 100° (${statusLabel})`,
  ];
  if (sector) {
    infoLines.push(`🏢 Toimiala: ${sector}`);
  }
  if (source && formattedDateFi) {
    infoLines.push(`🗞 Lähde: ${source} (${formattedDateFi})`);
  } else if (source) {
    infoLines.push(`🗞 Lähde: ${source}`);
  } else if (formattedDateFi) {
    infoLines.push(`🗞 Julkaistu: ${formattedDateFi}`);
  }

  const ctaBlock = [
    "🔎 Tarkista signaalihistoria ja taustat: yt-tutka.fi (linkki biossa).",
    "Jaa tämä työkaverille, jota tilanne voi koskea.",
  ].join("\n");

  const hashtagsLine = buildInstagramHashtags({
    shortName,
    eventType: candidate.event_type,
    cleanTitle,
  }).join(" ");

  const buildHookLine = (titleText: string) =>
    titleText
      ? `${severityEmoji} ${shortName}: ${titleText}`
      : `${severityEmoji} ${shortName} – YT-lämpötila nousi tasolle ${score}°`;

  const assemble = (titleText: string, summaryText: string): string => {
    const sections: string[] = [buildHookLine(titleText)];
    if (summaryText) {
      sections.push(summaryText);
    }
    sections.push(infoLines.join("\n"));
    sections.push(ctaBlock);
    sections.push(hashtagsLine);
    return sections.join("\n\n");
  };

  let summary = hasDistinctSummary
    ? truncateAtWordBoundary(cleanSummaryRaw, DEFAULT_SUMMARY_MAX_LENGTH)
    : "";
  let caption = assemble(cleanTitle, summary);

  // Varmista, ettei Instagramin 2 200 merkin raja ylity (lyhennä tarvittaessa tiivistelmää)
  if (caption.length > MAX_CAPTION_LENGTH && summary) {
    const captionWithoutSummary = assemble(cleanTitle, "");
    const availableForSummary =
      MAX_CAPTION_LENGTH - captionWithoutSummary.length - 2; // "\n\n"
    if (availableForSummary >= 20) {
      summary = truncateAtWordBoundary(cleanSummaryRaw, availableForSummary);
    } else {
      summary = "";
    }
    caption = assemble(cleanTitle, summary);
  }

  // Varasuojaus, jos pelkkä otsikko on poikkeuksellisen pitkä
  if (caption.length > MAX_CAPTION_LENGTH && cleanTitle) {
    const baseWithoutTitle = assemble("", summary);
    const titlePrefix = `${severityEmoji} ${shortName}: `;
    const fallbackHook = buildHookLine("");
    const overheadDiff = titlePrefix.length - fallbackHook.length;
    const availableForTitle =
      MAX_CAPTION_LENGTH - baseWithoutTitle.length - overheadDiff;
    const trimmedTitle =
      availableForTitle >= 20
        ? truncateAtWordBoundary(cleanTitle, availableForTitle)
        : "";
    caption = assemble(trimmedTitle, summary);
  }

  if (caption.length > MAX_CAPTION_LENGTH) {
    caption = truncateAtWordBoundary(caption, MAX_CAPTION_LENGTH);
  }

  return caption;
}
