const LEADING_LEGAL_PREFIXES: RegExp[] = [
  /^keskinäinen\s+työeläkevakuutusyhtiö\s+/i,
  /^keskinäinen\s+eläkevakuutusyhtiö\s+/i,
  /^keskinäinen\s+henkivakuutusyhtiö\s+/i,
  /^keskinäinen\s+vahinkovakuutusyhtiö\s+/i,
  /^keskinäinen\s+vakuutusyhtiö\s+/i,
  /^keskinäinen\s+kiinteistöosakeyhtiö\s+/i,
  /^työeläkevakuutusyhtiö\s+/i,
  /^eläkevakuutusyhtiö\s+/i,
  /^henkivakuutusyhtiö\s+/i,
  /^vahinkovakuutusyhtiö\s+/i,
  /^vakuutusosakeyhtiö\s+/i,
  /^vakuutusyhtiö\s+/i,
  /^julkinen\s+osakeyhtiö\s+/i,
  /^kiinteistöosakeyhtiö\s+/i,
  /^asunto-osakeyhtiö\s+/i,
  /^asunto\s+oy\s+/i,
  /^osakeyhtiö\s+/i,
  /^osuuskunta\s+/i,
  /^(?:oyj|oy|abp|ab)\s+/i,
];

const TRAILING_LEGAL_SUFFIXES: RegExp[] = [
  /[\s,]+(?:oyj|oy|abp|ab|ltd|limited|plc|inc|corp|corporation|gmbh|osk|ky|ay|se)\.?$/i,
];

/**
 * Muodostaa yrityksen virallisesta nimestä selkeän kutsumanimen SEO-otsikoihin
 * poistamalla alusta ja lopusta raskaat oikeudelliset etu- ja jälkiliitteet
 * (esim. "Keskinäinen Vakuutusyhtiö", "Oyj", "Oy", "Abp", "Ab", "Ltd").
 * Virallinen nimi säilytetään edelleen sivun varsinaisessa sisällössä.
 */
export function formatShortCompanyName(fullName: string): string {
  const original = fullName.replace(/\s+/g, " ").trim();
  if (!original) return "";

  let current = original;

  // Poista alusta oikeudelliset etuliitteet (toista jos yhdistelmä, esim. "Oyj ...")
  let changed = true;
  while (changed) {
    changed = false;
    for (const pattern of LEADING_LEGAL_PREFIXES) {
      const next = current.replace(pattern, "").trim();
      if (next !== current && next.length >= 2) {
        current = next;
        changed = true;
        break;
      }
    }
  }

  // Poista lopusta oikeudelliset jälkiliitteet (toista esim. "Oyj Abp", "Oy Ltd")
  changed = true;
  while (changed) {
    changed = false;
    for (const pattern of TRAILING_LEGAL_SUFFIXES) {
      const next = current
        .replace(pattern, "")
        .replace(/[\s,.-]+$/, "")
        .trim();
      if (next !== current && next.length >= 2) {
        current = next;
        changed = true;
        break;
      }
    }
  }

  return current || original;
}

export function buildCompanySeoTitle(params: {
  shortName: string;
  year: number;
  score: number | null | undefined;
}): string {
  const { shortName, year, score } = params;
  const hasValidScore =
    typeof score === "number" && Number.isFinite(score) && Math.round(score) > 0;

  if (hasValidScore) {
    return `${shortName} YT- ja muutosneuvottelut ${year} – Lämpötila ${Math.round(score)}° | YT-tutka.fi`;
  }

  return `${shortName} YT- ja muutosneuvottelut ${year} – YT-tilanne | YT-tutka.fi`;
}

export function buildCompanySeoDescription(params: {
  shortName: string;
  year: number;
  score: number | null | undefined;
  statusText?: string | null;
}): string {
  const { shortName, year, score, statusText } = params;
  const hasValidScore =
    typeof score === "number" && Number.isFinite(score) && Math.round(score) > 0;
  const cleanStatus = statusText?.trim();

  if (hasValidScore && cleanStatus) {
    return `${shortName} (${cleanStatus}, ${Math.round(score)}°): tuoreimmat uutiset, muutosneuvottelut, tulosvaroitukset ja YT-lämpömittarin historia vuonna ${year}. Tarkista tilanne reaaliajassa.`;
  }

  if (cleanStatus) {
    return `${shortName} (${cleanStatus}): tuoreimmat uutiset, muutosneuvottelut, tulosvaroitukset ja YT-lämpömittarin historia vuonna ${year}. Tarkista tilanne reaaliajassa.`;
  }

  return `${shortName}: tuoreimmat uutiset, muutosneuvottelut, tulosvaroitukset ja YT-lämpömittarin historia vuonna ${year}. Tarkista tilanne reaaliajassa.`;
}
