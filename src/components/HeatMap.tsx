"use client";

import {
  type CSSProperties,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  hierarchy,
  treemap,
  treemapSquarify,
  type HierarchyRectangularNode,
} from "d3-hierarchy";
import {
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  EyeOff,
  Filter,
  Flame,
  LayoutGrid,
  List,
  Minus,
  SquareKanban,
  TrendingDown,
  TrendingUp,
} from "lucide-react";
import {
  INDUSTRIES,
  type CompanyWithMetrics,
  type Industry,
  type SignalEventType,
  type TimeframeKey,
} from "@/types/database";
import { formatTempChange, getTempStyle } from "@/lib/temperature";
import { getShortName } from "@/components/RadarTopFive";

interface HeatMapProps {
  companies: CompanyWithMetrics[];
  activeCompanyId?: string | null;
  onSelectCompany: (
    company: CompanyWithMetrics,
    timeframe: TimeframeKey
  ) => void;
}

interface TreemapCompanyDatum {
  name: string;
  company?: CompanyWithMetrics;
  temp?: number;
  weight?: number;
  children?: TreemapCompanyDatum[];
}

interface HoveredTileState {
  company: CompanyWithMetrics;
  temp: number;
  left: number;
  top: number;
}

const TIMEFRAMES: Array<{ key: TimeframeKey; label: string }> = [
  { key: "30d", label: "30 pv" },
  { key: "6m", label: "6 kk" },
  { key: "12m", label: "12 kk" },
];

const SHORT_EVENT_LABELS: Record<SignalEventType, string> = {
  layoff_start: "Muutosneuvottelut",
  layoff_end: "YT päättyneet",
  furlough: "Lomautus",
  profit_warning: "Tulosvaroitus",
  rumor: "Keskusteluhuhu",
  hiring: "Rekrytointi",
};

// Tunnetuimmat suomalaiset suuryritykset taustakontekstiksi (10° täydennysjärjestys)
const FLAGSHIP_SLUGS = new Set([
  "nokia",
  "kone",
  "upm-kymmene",
  "nordea",
  "kesko",
  "s-ryhma-sok",
  "fortum",
  "neste",
  "finnair",
  "op-ryhma",
  "elisa",
  "stora-enso",
  "wartsila",
  "valmet",
  "metso",
  "posti",
  "vr-group",
  "sampo",
  "orion",
  "mehilainen",
  "terveystalo",
  "lidl-suomi",
  "fazer",
  "valio",
  "outokumpu",
  "konecranes",
  "sanoma",
  "yit",
  "tietoevry",
  "metsa-group",
]);

const TREEMAP_HEIGHT = 520;
const MIN_SIDE_BY_SIDE_WIDTH = 85;
const MIN_STACK_HEIGHT = 56;
const GOLDEN_RATIO = (1 + Math.sqrt(5)) / 2;

function layoutHorizontalSlices(
  nodes: HierarchyRectangularNode<TreemapCompanyDatum>[],
  x0: number,
  y0: number,
  x1: number,
  y1: number
) {
  const total = nodes.reduce((sum, n) => sum + Math.max(0, n.value ?? 0), 0);
  if (total <= 0 || nodes.length === 0) return;
  const dy = y1 - y0;
  let y = y0;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const h =
      i === nodes.length - 1
        ? y1 - y
        : (Math.max(0, node.value ?? 0) / total) * dy;
    node.x0 = x0;
    node.x1 = x1;
    node.y0 = y;
    node.y1 = y + h;
    y += h;
  }
}

function layoutVerticalColumns(
  nodes: HierarchyRectangularNode<TreemapCompanyDatum>[],
  x0: number,
  y0: number,
  x1: number,
  y1: number
) {
  const total = nodes.reduce((sum, n) => sum + Math.max(0, n.value ?? 0), 0);
  if (total <= 0 || nodes.length === 0) return;
  const dx = x1 - x0;
  let x = x0;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i];
    const w =
      i === nodes.length - 1
        ? x1 - x
        : (Math.max(0, node.value ?? 0) / total) * dx;
    node.x0 = x;
    node.x1 = x + w;
    node.y0 = y0;
    node.y1 = y1;
    x += w;
  }
}

function worstAspectRatio(
  rowValues: number[],
  rowSum: number,
  stripLength: number,
  remainingArea: number,
  remainingValue: number
): number {
  if (rowValues.length === 0 || rowSum <= 0 || stripLength <= 0 || remainingValue <= 0) {
    return Infinity;
  }
  const rowArea = (rowSum / remainingValue) * remainingArea;
  const thickness = rowArea / stripLength;
  if (thickness <= 0) return Infinity;

  let worst = 0;
  for (const val of rowValues) {
    const itemLen = (val / rowSum) * stripLength;
    if (itemLen <= 0) continue;
    const ratio = Math.max(
      (itemLen / thickness) / GOLDEN_RATIO,
      (thickness / itemLen) * GOLDEN_RATIO
    );
    if (ratio > worst) worst = ratio;
  }
  return worst;
}

/**
 * Mukautettu D3-treemap-jako:
 * - Päätasolla (toimialat) käytetään normaalia `treemapSquarify`-jakoa.
 * - Toimialojen sisällä estetään kapeat (< 85 px) vierekkäiset pystysuikaleet:
 *   jos rinnakkain jakaminen tekisi yksittäisestä ruudusta kapeamman kuin 85 px
 *   ja korkeutta on >= 56 px, ruudut pinotaan allekkain täysleveiksi vaakaruuduiksi.
 */
function smartHorizontalSquarify(
  parent: HierarchyRectangularNode<TreemapCompanyDatum>,
  x0: number,
  y0: number,
  x1: number,
  y1: number
) {
  if (parent.depth === 0) {
    treemapSquarify(parent, x0, y0, x1, y1);
    return;
  }

  const children = parent.children;
  if (!children || children.length === 0) return;

  if (children.length === 1) {
    children[0].x0 = x0;
    children[0].y0 = y0;
    children[0].x1 = x1;
    children[0].y1 = y1;
    return;
  }

  let rx0 = x0;
  let ry0 = y0;
  const rx1 = x1;
  const ry1 = y1;
  let i0 = 0;
  let remainingValue = children.reduce(
    (sum, n) => sum + Math.max(0, n.value ?? 0),
    0
  );

  while (i0 < children.length) {
    const dx = rx1 - rx0;
    const dy = ry1 - ry0;
    const remCount = children.length - i0;

    if (remCount === 1 || remainingValue <= 0) {
      layoutHorizontalSlices(children.slice(i0), rx0, ry0, rx1, ry1);
      break;
    }

    // Jos jäljellä oleva suorakulmio on niin kapea, ettei edes 2 ruutua mahdu rinnakkain >= 85 px leveinä,
    // ja korkeutta on >= 56 px, pinoa loput allekkain leveiksi vaakaruuduiksi.
    if (dx < MIN_SIDE_BY_SIDE_WIDTH * 2 && dy >= MIN_STACK_HEIGHT) {
      layoutHorizontalSlices(children.slice(i0), rx0, ry0, rx1, ry1);
      break;
    }

    const remainingArea = dx * dy;
    const placeSideBySideRow = dx <= dy;

    if (placeSideBySideRow) {
      // Rakenna yläreunaan vaakasuuntainen rivi (ruudut vierekkäin) varmistaen jokaisen leveys >= 85 px
      const rowNodes = [children[i0]];
      const rowValues = [Math.max(0, children[i0].value ?? 0)];
      let rowSum = rowValues[0];
      let bestScore = worstAspectRatio(
        rowValues,
        rowSum,
        dx,
        remainingArea,
        remainingValue
      );

      for (let j = i0 + 1; j < children.length; j++) {
        const nextVal = Math.max(0, children[j].value ?? 0);
        const nextSum = rowSum + nextVal;
        const nextValues = [...rowValues, nextVal];

        // Estä kapeat vierekkäiset suikaleet (< 85 px), kun pystytilaa riittää (>= 56 px)
        if (dy >= MIN_STACK_HEIGHT && nextSum > 0) {
          const minValInRow = Math.min(...nextValues);
          const minTileWidth = (minValInRow / nextSum) * dx;
          if (minTileWidth < MIN_SIDE_BY_SIDE_WIDTH) {
            break;
          }
        }

        const nextScore = worstAspectRatio(
          nextValues,
          nextSum,
          dx,
          remainingArea,
          remainingValue
        );
        if (nextScore <= bestScore) {
          rowNodes.push(children[j]);
          rowValues.push(nextVal);
          rowSum = nextSum;
          bestScore = nextScore;
        } else {
          break;
        }
      }

      const rowHeight =
        i0 + rowNodes.length === children.length
          ? dy
          : (rowSum / remainingValue) * dy;

      layoutVerticalColumns(rowNodes, rx0, ry0, rx1, ry0 + rowHeight);
      ry0 += rowHeight;
      i0 += rowNodes.length;
      remainingValue -= rowSum;
    } else {
      // Rakenna vasempaan reunaan pystypino (ruudut allekkain sarakkeessa)
      const colNodes = [children[i0]];
      const colValues = [Math.max(0, children[i0].value ?? 0)];
      let colSum = colValues[0];
      let bestScore = worstAspectRatio(
        colValues,
        colSum,
        dy,
        remainingArea,
        remainingValue
      );

      for (let j = i0 + 1; j < children.length; j++) {
        const nextVal = Math.max(0, children[j].value ?? 0);
        const nextSum = colSum + nextVal;
        const nextValues = [...colValues, nextVal];
        const nextScore = worstAspectRatio(
          nextValues,
          nextSum,
          dy,
          remainingArea,
          remainingValue
        );
        if (nextScore <= bestScore) {
          colNodes.push(children[j]);
          colValues.push(nextVal);
          colSum = nextSum;
          bestScore = nextScore;
        } else {
          break;
        }
      }

      const colWidth =
        i0 + colNodes.length === children.length
          ? dx
          : (colSum / remainingValue) * dx;
      const leftoverWidth = dx - colWidth;
      const hasMoreAfterCol = i0 + colNodes.length < children.length;

      // Jos pystysarake tai sen oikealle jäävä osa olisi kapeampi kuin 85 px (ja korkeus >= 56 px),
      // pinoa jäljellä olevat ruudut allekkain täysleveinä vaakaruutuina.
      if (
        dy >= MIN_STACK_HEIGHT &&
        (colWidth < MIN_SIDE_BY_SIDE_WIDTH ||
          (hasMoreAfterCol && leftoverWidth < MIN_SIDE_BY_SIDE_WIDTH))
      ) {
        layoutHorizontalSlices(children.slice(i0), rx0, ry0, rx1, ry1);
        break;
      }

      layoutHorizontalSlices(colNodes, rx0, ry0, rx0 + colWidth, ry1);
      rx0 += colWidth;
      i0 += colNodes.length;
      remainingValue -= colSum;
    }
  }
}

function getEventTag(eventType: SignalEventType | null): string | null {
  if (!eventType) return null;
  return SHORT_EVENT_LABELS[eventType] ?? null;
}

function getTempForTimeframe(
  company: CompanyWithMetrics,
  timeframe: TimeframeKey
): number {
  if (timeframe === "30d") return company.temp_30d || company.current_temp;
  if (timeframe === "6m") return company.temp_6m || company.current_temp;
  return company.temp_12m || company.current_temp;
}

function getSignalCountForTimeframe(
  company: CompanyWithMetrics,
  timeframe: TimeframeKey
): number {
  if (timeframe === "30d") return company.signal_count_30d;
  if (timeframe === "6m") return company.signal_count_6m;
  return company.signal_count_12m;
}

function isActiveCompany(
  company: CompanyWithMetrics,
  timeframe: TimeframeKey
): boolean {
  return getTempForTimeframe(company, timeframe) > 10;
}

/**
 * Pisteyttää henkilöstöluokan (`employee_count_band`) niin, että 10°-täydennykseen
 * nousevat Suomen suurimmat ja tunnetuimmat työnantajat eikä pelkkä aakkosjärjestys A–F.
 */
function employeeBandScore(company: CompanyWithMetrics): number {
  const band = (company.employee_count_band ?? "").replace(/\s/g, "");
  let score = 10;
  if (band.includes("10000+")) score = 50;
  else if (band.includes("5000")) score = 40;
  else if (band.includes("1000")) score = 30;
  else if (band.includes("250")) score = 20;

  if (FLAGSHIP_SLUGS.has(company.slug)) {
    score += 25;
  }
  return score;
}

/**
 * Epälineaarinen pinta-alapaino lämpötilan mukaan:
 * - 10° (vakaa taustakonteksti): 14
 * - YT päättyneet (enintään 45°): rauhallinen maltillinen koko (24..42)
 * - 35°: ~40
 * - 70° (ennakoiva / koholla): ~95
 * - 90°+ (aktiivinen neuvottelu): ~130+
 */
function computeTreemapWeight(temp: number, isConcluded = false): number {
  const clamped = Math.max(0, Math.min(100, temp));
  if (isConcluded) {
    const capped = Math.min(45, clamped);
    return Math.round(24 + (capped / 45) * 18); // 24..42
  }
  if (clamped <= 10) return 14;
  if (clamped < 30) {
    return Math.round(18 + ((clamped - 11) / 18) * 14); // 18..32
  }
  if (clamped < 60) {
    return Math.round(35 + ((clamped - 30) / 29) * 33); // 35..68 (35° -> ~41)
  }
  if (clamped < 80) {
    return Math.round(76 + ((clamped - 60) / 19) * 38); // 76..114 (70° -> ~96)
  }
  return Math.round(122 + ((clamped - 80) / 20) * 24); // 122..146 (90° -> ~134)
}

interface TreemapTilePalette {
  tileBg: string;
  tileBgHover: string;
  borderColor: string;
  boxShadow?: string;
  nameColor: string;
  tempColor: string;
  tagBackgroundColor: string;
  tagBorderColor: string;
  tagColor: string;
}

type TileCssVars = CSSProperties & {
  "--tile-bg": string;
  "--tile-bg-hover": string;
};

const TREEMAP_LEGEND = [
  {
    label: "11–29°",
    backgroundColor: "rgba(6, 95, 70, 0.32)",
    borderColor: "rgba(16, 185, 129, 0.55)",
  },
  {
    label: "YT päättyneet",
    backgroundColor: "rgba(71, 85, 105, 0.30)",
    borderColor: "rgba(148, 163, 184, 0.55)",
  },
  {
    label: "30–59°",
    backgroundColor: "rgba(180, 83, 9, 0.32)",
    borderColor: "rgba(245, 158, 11, 0.6)",
  },
  {
    label: "60–79°",
    backgroundColor: "rgba(234, 88, 12, 0.22)",
    borderColor: "rgba(249, 115, 22, 0.65)",
  },
  {
    label: "80–100°",
    backgroundColor: "rgba(220, 38, 38, 0.24)",
    borderColor: "rgba(239, 68, 68, 0.7)",
  },
] as const;

/**
 * Eksplisiittiset CSS-muuttujat (`--tile-bg`, `--tile-bg-hover`) ja reunavärit
 * lämpökartan ruuduille, jotta Tailwindin luokkajärjestys tai CSS-siivous
 * ei voi koskaan yliajaa tai pudottaa värejä tuotantokäännöksessä.
 */
function getTreemapTilePalette(
  temp: number,
  isSelected = false,
  isConcluded = false
): TreemapTilePalette {
  if (isConcluded) {
    return {
      tileBg: "rgba(71, 85, 105, 0.30)",
      tileBgHover: "rgba(71, 85, 105, 0.44)",
      borderColor: isSelected ? "#F8FAFC" : "rgba(148, 163, 184, 0.55)",
      boxShadow: isSelected
        ? "0 0 0 1px rgba(203, 213, 225, 0.85)"
        : undefined,
      nameColor: "#E2E8F0",
      tempColor: "#CBD5E1",
      tagBackgroundColor: "rgba(30, 41, 59, 0.85)",
      tagBorderColor: "rgba(148, 163, 184, 0.45)",
      tagColor: "#CBD5E1",
    };
  }
  if (temp >= 80) {
    return {
      tileBg: "rgba(220, 38, 38, 0.24)",
      tileBgHover: "rgba(220, 38, 38, 0.36)",
      borderColor: isSelected ? "#F8FAFC" : "rgba(239, 68, 68, 0.7)",
      boxShadow: isSelected
        ? "0 0 0 1px rgba(252, 165, 165, 0.85)"
        : undefined,
      nameColor: "#F8FAFC",
      tempColor: "#FECACA",
      tagBackgroundColor: "rgba(69, 10, 10, 0.85)",
      tagBorderColor: "rgba(239, 68, 68, 0.48)",
      tagColor: "#FECACA",
    };
  }
  if (temp >= 60) {
    return {
      tileBg: "rgba(234, 88, 12, 0.22)",
      tileBgHover: "rgba(234, 88, 12, 0.34)",
      borderColor: isSelected ? "#F8FAFC" : "rgba(249, 115, 22, 0.65)",
      boxShadow: isSelected
        ? "0 0 0 1px rgba(253, 186, 116, 0.85)"
        : undefined,
      nameColor: "#F8FAFC",
      tempColor: "#FED7AA",
      tagBackgroundColor: "rgba(67, 20, 7, 0.85)",
      tagBorderColor: "rgba(249, 115, 22, 0.48)",
      tagColor: "#FED7AA",
    };
  }
  if (temp >= 30) {
    return {
      tileBg: "rgba(180, 83, 9, 0.32)",
      tileBgHover: "rgba(180, 83, 9, 0.44)",
      borderColor: isSelected ? "#F8FAFC" : "rgba(245, 158, 11, 0.6)",
      boxShadow: isSelected
        ? "0 0 0 1px rgba(252, 211, 77, 0.8)"
        : undefined,
      nameColor: "#F8FAFC",
      tempColor: "#FDE68A",
      tagBackgroundColor: "rgba(69, 26, 3, 0.85)",
      tagBorderColor: "rgba(245, 158, 11, 0.42)",
      tagColor: "#FDE68A",
    };
  }
  const isStable = temp <= 10;
  return {
    tileBg: "rgba(6, 95, 70, 0.32)",
    tileBgHover: "rgba(6, 95, 70, 0.44)",
    borderColor: isSelected ? "#F8FAFC" : "rgba(16, 185, 129, 0.55)",
    boxShadow: isSelected
      ? "0 0 0 1px rgba(110, 231, 183, 0.8)"
      : undefined,
    nameColor: isStable ? "#CBD5E1" : "#F8FAFC",
    tempColor: isStable ? "rgba(52, 211, 153, 0.92)" : "#A7F3D0",
    tagBackgroundColor: "rgba(2, 44, 34, 0.85)",
    tagBorderColor: "rgba(16, 185, 129, 0.4)",
    tagColor: "#A7F3D0",
  };
}

export function HeatMap({
  companies,
  activeCompanyId,
  onSelectCompany,
}: HeatMapProps) {
  const [selectedIndustry, setSelectedIndustry] = useState<Industry | "Kaikki">(
    "Kaikki"
  );
  const [timeframe, setTimeframe] = useState<TimeframeKey>("30d");
  const [desktopView, setDesktopView] = useState<"treemap" | "cards">(
    "treemap"
  );
  const [hideConcluded, setHideConcluded] = useState(false);
  const [showAllList, setShowAllList] = useState(false);
  const [hoveredTile, setHoveredTile] = useState<HoveredTileState | null>(null);
  const [treemapWidth, setTreemapWidth] = useState(1100);
  const treemapContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = treemapContainerRef.current;
    if (!el) return;

    const updateWidth = () => {
      if (el.clientWidth > 0) {
        setTreemapWidth(Math.round(el.clientWidth));
      }
    };

    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(el);
    window.addEventListener("resize", updateWidth);

    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateWidth);
    };
  }, [desktopView]);

  const concludedCount = useMemo(
    () => companies.filter((c) => c.is_yt_concluded).length,
    [companies]
  );

  const baselineCount = useMemo(
    () => companies.filter((c) => getTempForTimeframe(c, timeframe) <= 10).length,
    [companies, timeframe]
  );

  const visibleCompanies = useMemo(
    () =>
      hideConcluded
        ? companies.filter((c) => !c.is_yt_concluded)
        : companies,
    [companies, hideConcluded]
  );

  // Kaikki aktiiviset / kohonneet yritykset (temperature > 10, huomioiden YT päättyneet -suodatin)
  const allActiveCompanies = useMemo(() => {
    return visibleCompanies
      .filter((c) => isActiveCompany(c, timeframe))
      .sort((a, b) => {
        const diff =
          getTempForTimeframe(b, timeframe) - getTempForTimeframe(a, timeframe);
        if (diff !== 0) return diff;
        return b.signal_count_12m - a.signal_count_12m;
      });
  }, [visibleCompanies, timeframe]);

  // Toimialakohtaiset aktiivimäärät suodattimia varten
  const activeCountByIndustry = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of allActiveCompanies) {
      counts.set(c.industry, (counts.get(c.industry) ?? 0) + 1);
    }
    return counts;
  }, [allActiveCompanies]);

  // Valitun toimialan aktiiviset / kohonneet yritykset (> 10°) — käytetään sekä Treemapissa että Bento-seinässä
  const filteredActiveCompanies = useMemo(() => {
    if (selectedIndustry === "Kaikki") return allActiveCompanies;
    return allActiveCompanies.filter((c) => c.industry === selectedIndustry);
  }, [allActiveCompanies, selectedIndustry]);

  // Treemapissa näytetään VAIN aktiiviset / kohonneet työnantajat (temperature > 10)
  const treemapCompanies = filteredActiveCompanies;

  const treemapHeight =
    treemapWidth < 700 ? 920 : treemapWidth < 1024 ? 760 : TREEMAP_HEIGHT;

  // 2-tasoinen D3-Treemap-hierarkia: root -> toimiala -> yritys
  // HUOM: paddingOuter kutsutaan ENNEN paddingTop:ia, jotta toimialaotsikon 26px tila ei ylikirjoitu!
  const treemapLayout = useMemo(() => {
    if (treemapCompanies.length === 0 || treemapWidth <= 0) {
      return { sectors: [], leaves: [] };
    }

    const byIndustry = new Map<string, CompanyWithMetrics[]>();
    for (const company of treemapCompanies) {
      if (getTempForTimeframe(company, timeframe) <= 10) continue;
      const list = byIndustry.get(company.industry) ?? [];
      list.push(company);
      byIndustry.set(company.industry, list);
    }

    const nonEmptyIndustries = Array.from(byIndustry.entries()).filter(
      ([, list]) => list.length > 0
    );

    if (nonEmptyIndustries.length === 0) {
      return { sectors: [], leaves: [] };
    }

    const rootDatum: TreemapCompanyDatum = {
      name: "root",
      children: nonEmptyIndustries.map(([industry, list]) => ({
        name: industry,
        children: list.map((company) => {
          const temp = getTempForTimeframe(company, timeframe);
          const weight = computeTreemapWeight(temp, company.is_yt_concluded);
          return {
            name: company.name,
            company,
            temp,
            weight,
          };
        }),
      })),
    };

    const root = hierarchy<TreemapCompanyDatum>(rootDatum)
      .sum((d) => d.weight ?? 0)
      .sort((a, b) => (b.value ?? 0) - (a.value ?? 0));

    const layout = treemap<TreemapCompanyDatum>()
      .tile(smartHorizontalSquarify)
      .size([treemapWidth, treemapHeight])
      .paddingOuter(5)
      .paddingInner(4)
      .paddingTop((node) => (node.depth === 1 ? 26 : 5))
      .round(true);

    const tiledRoot = layout(root);

    const sectors = (tiledRoot.children ?? []).map((sectorNode) => ({
      name: sectorNode.data.name,
      x0: sectorNode.x0,
      y0: sectorNode.y0,
      width: Math.max(0, sectorNode.x1 - sectorNode.x0),
      height: Math.max(0, sectorNode.y1 - sectorNode.y0),
      count: sectorNode.children?.length ?? 0,
    }));

    const leaves = tiledRoot
      .leaves()
      .filter((leaf) => Boolean(leaf.data.company))
      .map((leaf) => ({
        company: leaf.data.company!,
        temp: leaf.data.temp ?? leaf.data.company!.current_temp,
        x0: leaf.x0,
        y0: leaf.y0,
        width: Math.max(0, leaf.x1 - leaf.x0),
        height: Math.max(0, leaf.y1 - leaf.y0),
      }));

    return { sectors, leaves };
  }, [treemapCompanies, timeframe, treemapWidth, treemapHeight]);

  // Bento-seinän jako (mobiili + desktopin Kortit-tila): aktiiviset kuumin ensin
  const hotActiveCompanies = useMemo(
    () =>
      filteredActiveCompanies.filter(
        (c) => !c.is_yt_concluded && getTempForTimeframe(c, timeframe) >= 60
      ),
    [filteredActiveCompanies, timeframe]
  );
  const moderateActiveCompanies = useMemo(
    () =>
      filteredActiveCompanies.filter(
        (c) => c.is_yt_concluded || getTempForTimeframe(c, timeframe) < 60
      ),
    [filteredActiveCompanies, timeframe]
  );

  // Kaikkien yritysten lista (kun "Näytä kaikki N (lista)" on avattuna)
  const allFilteredList = useMemo(() => {
    const base =
      selectedIndustry === "Kaikki"
        ? visibleCompanies
        : visibleCompanies.filter((c) => c.industry === selectedIndustry);
    return [...base].sort((a, b) => {
      const diff =
        getTempForTimeframe(b, timeframe) - getTempForTimeframe(a, timeframe);
      if (diff !== 0) return diff;
      const empDiff = employeeBandScore(b) - employeeBandScore(a);
      if (empDiff !== 0) return empDiff;
      return a.name.localeCompare(b.name, "fi");
    });
  }, [visibleCompanies, selectedIndustry, timeframe]);

  return (
    <section id="lampokartta" className="scroll-mt-20">
      {/* Otsikko + valitsimet */}
      <div className="mb-4 flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-widest text-[#38BDF8]">
            <Flame className="h-3.5 w-3.5 text-[#F97316]" />
            <span>Markkinakartta · Finviz-näkymä</span>
          </div>
          <h2 className="mt-0.5 text-xl sm:text-2xl font-semibold tracking-tight text-[#F8FAFC]">
            Suomen YT-lämpökartta
          </h2>
          <p className="mt-0.5 text-xs text-[#94A3B8]">
            <strong className="font-mono text-[#F8FAFC]">
              {allActiveCompanies.length} aktiivista työnantajaa
            </strong>{" "}
            ·{" "}
            <span className="font-mono text-[#CBD5E1]">
              {companies.length} seurannassa
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start xl:self-auto">
          {/* Pikavalinta: Piilota YT päättyneet (pelkkä ennustekartta) */}
          <button
            type="button"
            role="switch"
            aria-checked={hideConcluded}
            onClick={() => setHideConcluded((v) => !v)}
            className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors ${
              hideConcluded
                ? "border-[#38BDF8]/60 bg-[#38BDF8]/15 text-[#F8FAFC]"
                : "border-[#1E293B] bg-[#151E32] text-[#CBD5E1] hover:border-[#334155] hover:text-[#F8FAFC]"
            }`}
            title="Piilota jo päättyneet muutosneuvottelut ja näytä pelkkä ennustekartta"
          >
            {hideConcluded ? (
              <EyeOff className="h-3.5 w-3.5 text-[#38BDF8]" />
            ) : (
              <Eye className="h-3.5 w-3.5 text-[#94A3B8]" />
            )}
            <span>Piilota YT päättyneet</span>
            {concludedCount > 0 && (
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                  hideConcluded
                    ? "bg-[#38BDF8]/20 text-[#7DD3FC]"
                    : "bg-[#0B1120] text-[#94A3B8]"
                }`}
              >
                {concludedCount}
              </span>
            )}
            <span
              aria-hidden="true"
              className={`ml-0.5 inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
                hideConcluded ? "bg-[#38BDF8]" : "bg-[#334155]"
              }`}
            >
              <span
                className={`h-3 w-3 rounded-full bg-[#F8FAFC] transition-transform ${
                  hideConcluded ? "translate-x-3" : "translate-x-0"
                }`}
              />
            </span>
          </button>

          {/* Desktopin näkymävalitsin: Lämpökartta | Kortit */}
          <div className="hidden md:inline-flex items-center gap-1 rounded-xl border border-[#1E293B] bg-[#151E32] p-1">
            <button
              type="button"
              onClick={() => setDesktopView("treemap")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                desktopView === "treemap"
                  ? "bg-[#1E293B] text-[#F8FAFC] shadow-sm"
                  : "text-[#94A3B8] hover:text-[#F8FAFC]"
              }`}
            >
              <SquareKanban className="h-3.5 w-3.5" />
              Lämpökartta
            </button>
            <button
              type="button"
              onClick={() => setDesktopView("cards")}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                desktopView === "cards"
                  ? "bg-[#1E293B] text-[#F8FAFC] shadow-sm"
                  : "text-[#94A3B8] hover:text-[#F8FAFC]"
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Kortit
            </button>
          </div>

          {/* Aikavälivalitsin (30 pv / 6 kk / 12 kk) */}
          <div className="inline-flex items-center gap-1 rounded-xl border border-[#1E293B] bg-[#151E32] p-1">
            <Clock className="ml-2 mr-1 h-3.5 w-3.5 text-[#94A3B8]" />
            {TIMEFRAMES.map((tf) => {
              const active = timeframe === tf.key;
              return (
                <button
                  key={tf.key}
                  type="button"
                  onClick={() => setTimeframe(tf.key)}
                  className={`rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                    active
                      ? "bg-[#1E293B] text-[#F8FAFC] shadow-sm"
                      : "text-[#94A3B8] hover:text-[#F8FAFC]"
                  }`}
                >
                  {tf.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Toimialasuodattimet */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs text-[#94A3B8] mr-1">
          <Filter className="h-3.5 w-3.5" />
          Toimiala:
        </span>
        {(["Kaikki", ...INDUSTRIES] as const).map((industry) => {
          const active = selectedIndustry === industry;
          const count =
            industry === "Kaikki"
              ? allActiveCompanies.length
              : (activeCountByIndustry.get(industry) ?? 0);

          return (
            <button
              key={industry}
              type="button"
              onClick={() => setSelectedIndustry(industry)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                active
                  ? "border-[#38BDF8]/60 bg-[#38BDF8]/15 text-[#F8FAFC]"
                  : "border-[#1E293B] bg-[#151E32] text-[#94A3B8] hover:border-[#334155] hover:text-[#F8FAFC]"
              }`}
            >
              <span>{industry}</span>
              <span
                className={`font-mono text-[10px] ${
                  active ? "text-[#38BDF8]" : "text-[#64748B]"
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Pääkortti */}
      <div className="rounded-2xl border border-[#1E293B] bg-[#151E32] overflow-hidden">
        {/* Ylä-tilannepalkki + värilegenda */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1E293B] bg-[#0B1120]/60 px-4 py-2.5 text-xs text-[#94A3B8]">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              Kartassa{" "}
              <strong className="font-mono text-[#F97316]">
                {treemapCompanies.length}
              </strong>{" "}
              aktiivista työnantajaa (yli 10°)
            </span>
            {hideConcluded && (
              <span className="inline-flex items-center rounded border border-[#38BDF8]/40 bg-[#38BDF8]/10 px-1.5 py-0.5 font-mono text-[10px] text-[#7DD3FC]">
                Ennustekartta · YT päättyneet piilotettu
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 font-mono text-[11px]">
            {TREEMAP_LEGEND.map((item) => (
              <span key={item.label} className="inline-flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-sm border"
                  style={{
                    backgroundColor: item.backgroundColor,
                    borderColor: item.borderColor,
                  }}
                />
                {item.label}
              </span>
            ))}
          </div>
        </div>

        {/* ============================================================
            DESKTOP-NÄKYMÄ: FINVIZ-TYYLINEN TOIMIALALÄMPÖKARTTA (TREEMAP)
           ============================================================ */}
        {desktopView === "treemap" && (
          <div className="hidden md:block p-2 bg-[#0B1120]">
            {treemapCompanies.length === 0 ? (
              <div className="px-6 py-16 text-center space-y-2">
                <p className="text-sm font-medium text-[#F8FAFC]">
                  Toimialalla &ldquo;{selectedIndustry}&rdquo; ei ole kohonneita
                  (yli 10°) YT-signaaleja.
                </p>
                <p className="text-xs text-[#94A3B8]">
                  Avaa kaikkien työnantajien lista alta nähdäksesi vakaalla
                  perustasolla (10°) olevat yritykset.
                </p>
              </div>
            ) : (
              <div
                ref={treemapContainerRef}
                className="relative w-full select-none"
                style={{ height: `${treemapHeight}px` }}
              >
                {/* 2. Toimialalohkot: oma 26px otsikkopalkki selkeästi laatikoiden yläpuolella */}
                {treemapLayout.sectors.map((sector) => (
                  <div
                    key={sector.name}
                    style={{
                      left: `${sector.x0}px`,
                      top: `${sector.y0}px`,
                      width: `${sector.width}px`,
                      height: `${sector.height}px`,
                    }}
                    className="absolute rounded-lg border border-[#1E293B] bg-[#10182B] overflow-hidden pointer-events-none"
                  >
                    <div className="flex h-[26px] items-center justify-between px-2.5 border-b border-[#1E293B] bg-[#0B1120]/95">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300 truncate">
                        {sector.name}
                      </span>
                      {sector.width >= 130 && (
                        <span className="ml-2 shrink-0 font-mono text-[10px] text-slate-400">
                          {sector.count}
                        </span>
                      )}
                    </div>
                  </div>
                ))}

                {/* 3. Yrityslaatikot HTML/Tailwind <button>-elementteinä (pikselimittoihin mukautuva asettelu) */}
                {treemapLayout.leaves.map((leaf) => {
                  const isSelected = activeCompanyId === leaf.company.id;
                  const isConcluded = leaf.company.is_yt_concluded;
                  const palette = getTreemapTilePalette(
                    leaf.temp,
                    isSelected,
                    isConcluded
                  );
                  const eventTag = isConcluded
                    ? "YT päättyneet"
                    : getEventTag(leaf.company.latest_event_type);
                  const shortName = getShortName(leaf.company.name);

                  const isTinyTile =
                    leaf.height < 24 ||
                    (leaf.height < 52 && leaf.width < 65);
                  const isLowTile =
                    !isTinyTile && leaf.height < 52 && leaf.width >= 65;
                  const isNarrowTile =
                    !isTinyTile &&
                    !isLowTile &&
                    leaf.width < 95 &&
                    leaf.height >= 52;
                  const canShowStatusPill =
                    !isTinyTile &&
                    !isLowTile &&
                    !isNarrowTile &&
                    leaf.width >= 195 &&
                    leaf.height >= 105;

                  const tileLayoutClass = isTinyTile
                    ? "p-0.5 flex items-center justify-center text-center"
                    : isLowTile
                      ? "flex flex-row items-center justify-between gap-1.5 px-2 leading-none text-left"
                      : isNarrowTile
                        ? "flex flex-col items-center justify-center gap-0.5 px-1.5 py-1 text-center leading-tight"
                        : canShowStatusPill
                          ? "p-3 flex flex-col justify-between text-left"
                          : "p-2.5 flex flex-col justify-between text-left";

                  const tileStyle: TileCssVars = {
                    left: `${leaf.x0}px`,
                    top: `${leaf.y0}px`,
                    width: `${leaf.width}px`,
                    height: `${leaf.height}px`,
                    "--tile-bg": palette.tileBg,
                    "--tile-bg-hover": palette.tileBgHover,
                    borderColor: palette.borderColor,
                    boxShadow: palette.boxShadow,
                  };

                  return (
                    <button
                      key={leaf.company.id}
                      type="button"
                      title={`${leaf.company.name} · ${leaf.temp}°`}
                      onClick={() => onSelectCompany(leaf.company, timeframe)}
                      onMouseEnter={() =>
                        setHoveredTile({
                          company: leaf.company,
                          temp: leaf.temp,
                          left: leaf.x0 + leaf.width / 2,
                          top: leaf.y0,
                        })
                      }
                      onMouseLeave={() => setHoveredTile(null)}
                      style={tileStyle}
                      className={`absolute rounded-md border bg-[var(--tile-bg)] hover:bg-[var(--tile-bg-hover)] transition-colors duration-150 overflow-hidden focus:outline-none focus:ring-2 focus:ring-[#38BDF8] ${tileLayoutClass}`}
                    >
                      {isTinyTile ? (
                        <span
                          style={{ color: palette.tempColor }}
                          className="font-mono text-[11px] font-bold leading-none tabular-nums"
                        >
                          {leaf.temp}°
                        </span>
                      ) : isLowTile ? (
                        <>
                          <span
                            style={{ color: palette.nameColor }}
                            className="min-w-0 truncate text-[11px] font-medium leading-none"
                          >
                            {leaf.width >= 180 ? leaf.company.name : shortName}
                          </span>
                          <span
                            style={{ color: palette.tempColor }}
                            className="shrink-0 font-mono text-xs font-bold leading-none tabular-nums"
                          >
                            {leaf.temp}°
                          </span>
                        </>
                      ) : isNarrowTile ? (
                        <>
                          <span
                            style={{ color: palette.nameColor }}
                            className="max-w-full truncate text-[11px] font-medium leading-tight"
                          >
                            {shortName}
                          </span>
                          <span
                            style={{ color: palette.tempColor }}
                            className="font-mono text-sm font-bold leading-none tabular-nums"
                          >
                            {leaf.temp}°
                          </span>
                        </>
                      ) : canShowStatusPill ? (
                        <>
                          <div className="flex items-start justify-between gap-2 w-full min-w-0">
                            <span
                              style={{ color: palette.nameColor }}
                              className="font-bold text-sm lg:text-base leading-tight line-clamp-2"
                            >
                              {leaf.company.name}
                            </span>
                            {leaf.company.temp_delta_24h !== 0 && (
                              <span className="shrink-0 rounded bg-black/25 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-white/85 tabular-nums">
                                {formatTempChange(leaf.company.temp_delta_24h)}
                              </span>
                            )}
                          </div>

                          <div className="flex items-end justify-between gap-2 w-full min-w-0">
                            <span
                              style={{ color: palette.tempColor }}
                              className="font-mono text-2xl lg:text-3xl font-bold leading-none tabular-nums"
                            >
                              {leaf.temp}°
                            </span>
                            {eventTag && (
                              <span
                                style={{
                                  backgroundColor: palette.tagBackgroundColor,
                                  borderColor: palette.tagBorderColor,
                                  color: palette.tagColor,
                                }}
                                className="shrink-0 whitespace-nowrap rounded border px-1.5 py-0.5 text-[10px] font-medium"
                              >
                                {eventTag}
                              </span>
                            )}
                          </div>
                        </>
                      ) : (
                        <>
                          <span
                            style={{ color: palette.nameColor }}
                            className={`w-full font-semibold leading-tight ${
                              leaf.width >= 115 && leaf.height >= 72
                                ? "text-xs sm:text-sm line-clamp-2"
                                : "text-xs truncate"
                            }`}
                          >
                            {leaf.width >= 150 ? leaf.company.name : shortName}
                          </span>
                          <div className="flex items-end justify-between gap-1.5 w-full min-w-0">
                            <span
                              style={{ color: palette.tempColor }}
                              className={`font-mono font-bold leading-none tabular-nums ${
                                leaf.width >= 115 && leaf.height >= 64
                                  ? "text-lg sm:text-xl"
                                  : "text-sm"
                              }`}
                            >
                              {leaf.temp}°
                            </span>
                            {leaf.company.temp_delta_24h !== 0 &&
                              leaf.width >= 135 &&
                              leaf.height >= 72 && (
                                <span className="shrink-0 rounded bg-black/20 px-1 py-0.5 font-mono text-[10px] text-white/80 tabular-nums">
                                  {formatTempChange(leaf.company.temp_delta_24h)}
                                </span>
                              )}
                          </div>
                        </>
                      )}
                    </button>
                  );
                })}

                {/* Desktopin hover-tooltip */}
                {hoveredTile && !activeCompanyId && (
                  <div
                    className="pointer-events-none absolute z-30 w-72 rounded-xl border border-[#334155] bg-[#0B1120]/95 p-3 shadow-2xl shadow-black/70 backdrop-blur-md"
                    style={{
                      left: `${Math.max(
                        8,
                        Math.min(treemapWidth - 296, hoveredTile.left - 144)
                      )}px`,
                      top: `${
                        hoveredTile.top > 130
                          ? hoveredTile.top - 114
                          : Math.min(treemapHeight - 122, hoveredTile.top + 38)
                      }px`,
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-xs text-[#F8FAFC] truncate">
                        {hoveredTile.company.name}
                      </span>
                      <span
                        className="shrink-0 font-mono text-xs font-bold tabular-nums"
                        style={{
                          color: getTempStyle(
                            hoveredTile.temp,
                            hoveredTile.company.is_yt_concluded
                          ).hex,
                        }}
                      >
                        {hoveredTile.temp}°
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-[#94A3B8]">
                      <span className="truncate">
                        {hoveredTile.company.industry}
                      </span>
                      <span className="shrink-0 font-mono">
                        {getSignalCountForTimeframe(
                          hoveredTile.company,
                          timeframe
                        )}{" "}
                        signaalia
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] text-slate-300 truncate">
                      {hoveredTile.company.latest_summary ??
                        "Vakaa tilanne — ei tuoreita muutosneuvottelu-uutisia."}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ============================================================
            MOBIILINÄKYMÄ (< md) JA DESKTOPIN "KORTIT"-TILA: BENTO-SEINÄ
           ============================================================ */}
        <div
          className={
            desktopView === "cards"
              ? "p-4 sm:p-5 space-y-5"
              : "md:hidden p-4 space-y-5"
          }
        >
          {filteredActiveCompanies.length === 0 ? (
            <div className="py-10 text-center text-xs text-[#94A3B8]">
              Toimialalla ei ole aktiivisia YT-signaaleja. Avaa täysi lista
              alta.
            </div>
          ) : (
            <>
              {/* Kuumimmat kortit (>= 60°) */}
              {hotActiveCompanies.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-[#F97316]">
                    <span>Kuumimmat (60°+)</span>
                    <span>{hotActiveCompanies.length} kpl</span>
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {hotActiveCompanies.map((company) => {
                      const temp = getTempForTimeframe(company, timeframe);
                      const isConcluded = company.is_yt_concluded;
                      const style = getTempStyle(temp, isConcluded);
                      const palette = getTreemapTilePalette(
                        temp,
                        activeCompanyId === company.id,
                        isConcluded
                      );
                      const eventTag = isConcluded
                        ? "YT päättyneet"
                        : getEventTag(company.latest_event_type);
                      const delta = company.temp_delta_24h;
                      const cardStyle: TileCssVars = {
                        "--tile-bg": palette.tileBg,
                        "--tile-bg-hover": palette.tileBgHover,
                        borderColor: palette.borderColor,
                        boxShadow: palette.boxShadow,
                      };

                      return (
                        <button
                          key={company.id}
                          type="button"
                          onClick={() => onSelectCompany(company, timeframe)}
                          style={cardStyle}
                          className="group w-full text-left rounded-xl border bg-[var(--tile-bg)] hover:bg-[var(--tile-bg-hover)] p-4 transition-colors space-y-2.5 relative overflow-hidden"
                        >
                          <div
                            className="absolute inset-y-0 left-0 w-1"
                            style={{ backgroundColor: style.hex }}
                          />

                          <div className="flex items-start justify-between gap-3 pl-1.5">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="font-semibold text-base text-[#F8FAFC] group-hover:text-white truncate">
                                  {company.name}
                                </h3>
                                {eventTag && (
                                  <span
                                    className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[10px] font-medium ${style.bgClass} ${style.textClass} ${style.borderClass}`}
                                  >
                                    {eventTag}
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 text-xs text-[#94A3B8]">
                                {company.industry}
                              </p>
                            </div>

                            <div className="flex flex-col items-end shrink-0">
                              <span
                                className={`inline-flex items-center rounded-lg border px-2.5 py-1 font-mono text-base font-bold tabular-nums ${style.bgClass} ${style.textClass} ${style.borderClass}`}
                              >
                                {temp}°
                              </span>
                              <span
                                className={`mt-1 inline-flex items-center gap-0.5 font-mono text-[10px] tabular-nums ${
                                  delta > 0
                                    ? "text-[#EF4444]"
                                    : delta < 0
                                      ? "text-[#10B981]"
                                      : "text-[#94A3B8]"
                                }`}
                              >
                                {delta > 0 ? (
                                  <TrendingUp className="h-3 w-3" />
                                ) : delta < 0 ? (
                                  <TrendingDown className="h-3 w-3" />
                                ) : (
                                  <Minus className="h-3 w-3" />
                                )}
                                {formatTempChange(delta)}
                              </span>
                            </div>
                          </div>

                          <p className="pl-1.5 text-xs leading-relaxed text-[#94A3B8] line-clamp-2">
                            {company.latest_summary ??
                              "Ei tuoretta uutistiivistelmää."}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Muut aktiiviset (< 60°) */}
              {moderateActiveCompanies.length > 0 && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-[#94A3B8]">
                    <span>Tarkkailussa &amp; aktiiviset</span>
                    <span>{moderateActiveCompanies.length} kpl</span>
                  </div>
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-2.5">
                    {moderateActiveCompanies.map((company) => {
                      const temp = getTempForTimeframe(company, timeframe);
                      const isConcluded = company.is_yt_concluded;
                      const style = getTempStyle(temp, isConcluded);
                      const palette = getTreemapTilePalette(
                        temp,
                        activeCompanyId === company.id,
                        isConcluded
                      );
                      const eventTag = isConcluded
                        ? "YT päättyneet"
                        : getEventTag(company.latest_event_type);
                      const cardStyle: TileCssVars = {
                        "--tile-bg": palette.tileBg,
                        "--tile-bg-hover": palette.tileBgHover,
                        borderColor: palette.borderColor,
                        boxShadow: palette.boxShadow,
                      };

                      return (
                        <button
                          key={company.id}
                          type="button"
                          onClick={() => onSelectCompany(company, timeframe)}
                          style={cardStyle}
                          className="group text-left rounded-xl border bg-[var(--tile-bg)] hover:bg-[var(--tile-bg-hover)] p-3 transition-colors flex flex-col justify-between gap-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-xs sm:text-sm text-[#F8FAFC] leading-snug line-clamp-2">
                              {company.name}
                            </span>
                            <span
                              className={`shrink-0 inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-xs font-bold tabular-nums ${style.bgClass} ${style.textClass} ${style.borderClass}`}
                            >
                              {temp}°
                            </span>
                          </div>

                          <div className="flex items-center justify-between gap-1.5 text-[10px]">
                            <span className="truncate text-[#94A3B8]">
                              {eventTag || company.industry}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Hillitty alapalkki: pääsy kaikkien työnantajien listaan */}
        <div className="border-t border-[#1E293B] bg-[#0B1120]/50 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] text-[#94A3B8]">
            Vakaalla perustasolla (10°):{" "}
            <strong className="font-mono text-[#10B981]">
              {baselineCount}
            </strong>{" "}
            työnantajaa
          </span>

          <button
            type="button"
            onClick={() => setShowAllList((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1E293B] bg-[#151E32] px-3 py-1.5 text-xs font-medium text-[#CBD5E1] hover:border-[#334155] hover:text-[#F8FAFC] transition-colors"
          >
            <List className="h-3.5 w-3.5 text-[#94A3B8]" />
            <span>
              {showAllList
                ? "Piilota täysi lista"
                : `Näytä kaikki ${allFilteredList.length} (lista)`}
            </span>
            {showAllList ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </button>
        </div>

        {/* Valinnainen kaikkien työnantajien lista */}
        {showAllList && (
          <div className="border-t border-[#1E293B] bg-[#0B1120]/80 p-4 max-h-[380px] overflow-y-auto">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {allFilteredList.map((company) => {
                const temp = getTempForTimeframe(company, timeframe);
                const style = getTempStyle(temp, company.is_yt_concluded);
                return (
                  <button
                    key={company.id}
                    type="button"
                    onClick={() => onSelectCompany(company, timeframe)}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#1E293B]/80 bg-[#151E32]/70 px-3 py-2 text-left hover:border-[#334155] hover:bg-[#1E293B]/60 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-[#F8FAFC]">
                        {company.name}
                      </p>
                      <p className="truncate text-[10px] text-[#94A3B8]">
                        {company.industry}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[11px] font-bold tabular-nums ${style.bgClass} ${style.textClass} ${style.borderClass}`}
                    >
                      {temp}°
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
