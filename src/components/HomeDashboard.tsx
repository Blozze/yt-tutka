"use client";

import { useState } from "react";
import type {
  CompanyWithMetrics,
  MacroHistoryPoint,
  TimeframeKey,
} from "@/types/database";
import { RadarTopFive } from "@/components/RadarTopFive";
import { MacroHistoryChart } from "@/components/MacroHistoryChart";
import { HeatMap } from "@/components/HeatMap";
import { CompanyQuickCard } from "@/components/CompanyQuickCard";

interface HomeDashboardProps {
  companies: CompanyWithMetrics[];
  macroHistory: MacroHistoryPoint[];
  lastUpdatedIso?: string | null;
}

/**
 * Yhdistää Tutka-aseman (Mission Control), Suomen YT-tilanteen makrograafin ja
 * YT-lämpökartan (Treemap + Bento) saman yhteisen `CompanyQuickCard`-pikakortin alle.
 */
export function HomeDashboard({
  companies,
  macroHistory,
  lastUpdatedIso,
}: HomeDashboardProps) {
  const [selectedCompany, setSelectedCompany] =
    useState<CompanyWithMetrics | null>(null);
  const [quickCardTimeframe, setQuickCardTimeframe] =
    useState<TimeframeKey>("30d");

  function openQuickCard(
    company: CompanyWithMetrics,
    timeframe: TimeframeKey = "30d"
  ) {
    setSelectedCompany(company);
    setQuickCardTimeframe(timeframe);
  }

  return (
    <>
      {/* 3. Tutkan kuumin viisikko — 3-palstainen Mission Control */}
      <RadarTopFive
        companies={companies}
        activeCompanyId={selectedCompany?.id ?? null}
        lastUpdatedIso={lastUpdatedIso}
        onSelectCompany={(company) => openQuickCard(company, "30d")}
      />

      {/* 4. Suomen YT-tilanne ja kehitys — makrotason aikasarjagraafi */}
      <MacroHistoryChart
        points={macroHistory}
        totalCompanies={companies.length}
      />

      {/* 5. Suomen YT-lämpökartta (Desktop: Finviz Treemap, Mobiili/Kortit: Bento-seinä) */}
      <HeatMap
        companies={companies}
        activeCompanyId={selectedCompany?.id ?? null}
        onSelectCompany={(company, timeframe) =>
          openQuickCard(company, timeframe)
        }
      />

      {/* Yhteinen pikakortti (Desktop: keskitetty modal, Mobiili: alhaalta liukuva Bottom Sheet) */}
      <CompanyQuickCard
        company={selectedCompany}
        timeframe={quickCardTimeframe}
        onClose={() => setSelectedCompany(null)}
      />
    </>
  );
}
