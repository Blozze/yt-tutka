import type { SignalSourceType } from "@/types/database";

export interface FeedSource {
  id: string;
  name: string;
  url: string;
  sourceType: SignalSourceType;
  isGoogleNews?: boolean;
  enabled: boolean;
}

function googleNewsRssUrl(query: string, days: number): string {
  const q = encodeURIComponent(`${query} when:${days}d`);
  return `https://news.google.com/rss/search?q=${q}&hl=fi&gl=FI&ceid=FI:fi`;
}

/**
 * Rakentaa RSS-lähdelistan annetulle aikaikkunalle (`days`, oletus 7, max 90).
 * Sisältää suomenkieliset Google News -haut (`when:${days}d`), kotimaiset talousmediat
 * sekä Cision/STT/Nasdaq-tiedotesyötteet.
 */
export function buildRssSources(days = 7): FeedSource[] {
  const safeDays = Math.min(90, Math.max(1, Math.round(days)));

  return [
    // Google News RSS -haut (900 ms viiveellä toteutettuna ingestissä 429-suojaksi)
    {
      id: "gnews-tyomarkkina",
      name: "Google News (Muutosneuvottelut)",
      url: googleNewsRssUrl(
        'muutosneuvottelut OR "yt-neuvottelut" OR lomautukset OR irtisanomiset',
        safeDays
      ),
      sourceType: "news",
      isGoogleNews: true,
      enabled: true,
    },
    {
      id: "gnews-ennakkosignaalit",
      name: "Google News (Ennakkosignaalit)",
      url: googleNewsRssUrl(
        'tulosvaroitus OR "negatiivinen tulosvaroitus" OR "laskee ohjeistusta" OR säästöohjelma OR tehostamisohjelma OR kannattavuusohjelma OR sopeutustarve OR lomautusvaroitus',
        safeDays
      ),
      sourceType: "news",
      isGoogleNews: true,
      enabled: true,
    },

    // Kotimaiset talous- ja uutissyötteet
    {
      id: "yle-talous",
      name: "Yle Talous",
      url: "https://feeds.yle.fi/uutiset/v1/recent.rss?publisherIds=YLE_UUTISET&concepts=18-19274",
      sourceType: "news",
      enabled: true,
    },
    {
      id: "yle-paauutiset",
      name: "Yle Uutiset",
      url: "https://feeds.yle.fi/uutiset/v1/majorHeadlines/YLE_UUTISET.rss",
      sourceType: "news",
      enabled: true,
    },
    {
      id: "kauppalehti",
      name: "Kauppalehti",
      url: "https://feeds.kauppalehti.fi/rss/main",
      sourceType: "news",
      enabled: true,
    },
    {
      id: "talouselama",
      name: "Talouselämä",
      url: "https://www.talouselama.fi/api/feed/v2/news/rss",
      sourceType: "news",
      enabled: true,
    },
    {
      id: "arvopaperi",
      name: "Arvopaperi",
      url: "https://www.arvopaperi.fi/api/feed/v2/news/rss",
      sourceType: "news",
      enabled: true,
    },
    {
      id: "hs-talous",
      name: "Helsingin Sanomat",
      url: "https://www.hs.fi/rss/talous.xml",
      sourceType: "news",
      enabled: true,
    },
    {
      id: "is-taloussanomat",
      name: "Taloussanomat",
      url: "https://www.is.fi/rss/taloussanomat.xml",
      sourceType: "news",
      enabled: true,
    },
    {
      id: "iltalehti",
      name: "Iltalehti",
      url: "https://www.iltalehti.fi/rss/uutiset.xml",
      sourceType: "news",
      enabled: true,
    },

    // Viralliset lehdistö- ja pörssitiedotteet (Cision Suomi, STT Info, Nasdaq Helsinki)
    {
      id: "cision-fi",
      name: "Cision News",
      url: "https://news.cision.com/fi/ListItems?format=rss",
      sourceType: "official",
      enabled: true,
    },
    {
      id: "stt-info",
      name: "STT Info",
      url: "https://www.sttinfo.fi/rss",
      sourceType: "official",
      enabled: true,
    },
    {
      id: "nasdaq-helsinki",
      name: "Nasdaq Helsinki",
      url: "https://api.news.eu.nasdaq.com/news/rssOutbound?category=Company%20News&market=Main%20Market%2C%20Helsinki",
      sourceType: "official",
      enabled: true,
    },
  ];
}

export const RSS_SOURCES: FeedSource[] = buildRssSources(7);

/**
 * Työmarkkina- ja sopeutusavainsanat RSS-otsikoiden ja kuvausten esisuodatukseen.
 */
export const LABOR_KEYWORDS: string[] = [
  "muutosneuvottelu",
  "yt-neuvottelu",
  "irtisano",
  "lomaut",
  "lomautusvaroitus",
  "vähentää",
  "vähennyk",
  "henkilöstövähenny",
  "säästöohjelm",
  "säästökuuri",
  "säästötavoit",
  "kustannussääst",
  "kannattavuusohjelm",
  "tehostamisohjelm",
  "tehosta",
  "sopeut",
  "sopeutustarve",
  "sopeuttamistarve",
  "sulkee tehtaan",
  "sulkee toimipist",
  "lakkauttaa",
  "alasajo",
  "työpaikkaa uhattuna",
  "työpaikkaa vaarassa",
  "työpaikkoja",
  "työvoiman vähent",
  "tulosvaroitus",
  "negatiivinen tulosvaroitus",
  "tulosennuste",
  "tulosohjeistus",
  "heikentyneet näkym",
  "heikentää näkym",
  "laskee ohjeistus",
  "laski ohjeistus",
  "ohjeistuksen lasku",
  "ohjeistusta alaspäin",
  "profit warning",
  "organisaatiomuuto",
  "change negotiation",
  "layoff",
  "redundanc",
  "restructuring",
  "cost-saving",
  "furlough",
];

/**
 * Tarkistaa sisältääkö teksti (otsikko + katkelma) työmarkkina-avainsanoja.
 */
export function matchesLaborKeywords(text: string): boolean {
  const lower = text.toLowerCase();
  return LABOR_KEYWORDS.some((keyword) => lower.includes(keyword));
}
