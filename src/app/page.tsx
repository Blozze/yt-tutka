import { getAllCompanies, getMacroHistory, getRecentSignals } from "@/lib/data";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { HomeDashboard } from "@/components/HomeDashboard";
import { RecentSignalsFeed } from "@/components/RecentSignalsFeed";
import { getTempStyle } from "@/lib/temperature";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const { companies, isDemoMode } = await getAllCompanies();
  const [recentSignals, macroHistory] = await Promise.all([
    getRecentSignals(companies, 10),
    getMacroHistory(companies),
  ]);
  const lastUpdatedIso =
    recentSignals[0]?.created_at ??
    recentSignals[0]?.published_at ??
    companies[0]?.updated_at ??
    null;

  const elevatedCount = companies.filter((c) => c.current_temp >= 60).length;
  const watchCount = companies.filter(
    (c) => c.current_temp >= 40 && c.current_temp < 60
  ).length;
  const avgTemp =
    companies.length > 0
      ? Math.round(
          companies.reduce((sum, c) => sum + c.current_temp, 0) /
            companies.length
        )
      : 0;
  const avgStyle = getTempStyle(avgTemp);

  return (
    <>
      {/* 1. Yläpalkki: YT-tutka.fi logo + live-haku + Vaalea/Tumma -teemavaihtaja */}
      <Navbar companies={companies} isDemoMode={isDemoMode} />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-6 pb-10 sm:px-6 lg:px-8 space-y-10">
        {/* 2. Arvolupaus, keskeiset tunnusluvut ja asteikon selite */}
        <section className="space-y-4 border-b border-[#E2E8F0] dark:border-[#1E293B] pb-5">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="space-y-1.5 max-w-2xl">
              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
                Suomen työnantajien YT-lämpömittari
              </h1>
              <p className="text-sm leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                Tarkista työnantajan muutosneuvottelu- ja riskisignaalit ennen
                työsopimusta tai kumppanuutta. Indeksi yhdistää pörssitiedotteet,
                talousuutiset ja anonyymin työpaikkapulssin.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs font-mono shrink-0">
              <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32] px-3 py-2 shadow-sm dark:shadow-none">
                <span className="text-[#475569] dark:text-[#94A3B8]">
                  Seurannassa{" "}
                </span>
                <strong className="text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
                  {companies.length}
                </strong>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32] px-3 py-2 shadow-sm dark:shadow-none">
                <span className="text-[#475569] dark:text-[#94A3B8]">
                  Koholla 60°+{" "}
                </span>
                <strong className="text-[#C2410C] dark:text-[#F97316] tabular-nums">
                  {elevatedCount}
                </strong>
                <span className="text-[#475569] dark:text-[#94A3B8]">
                  {" "}
                  · Tarkk.{" "}
                </span>
                <strong className="text-[#A16207] dark:text-[#F59E0B] tabular-nums">
                  {watchCount}
                </strong>
              </div>
              <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32] px-3 py-2 shadow-sm dark:shadow-none">
                <span className="text-[#475569] dark:text-[#94A3B8]">
                  Keskilämpö{" "}
                </span>
                <strong
                  className="tabular-nums"
                  style={{ color: avgStyle.cssColor }}
                >
                  {avgTemp}°
                </strong>
              </div>
            </div>
          </div>

          {/* Kompakti yksirivinen asteikon selite */}
          <div className="rounded-lg border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32]/70 px-3.5 py-2 text-xs text-[#475569] dark:text-[#94A3B8] overflow-x-auto">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 leading-relaxed">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#15803D] dark:bg-[#10B981]" />
                <strong className="font-mono text-[#0F172A] dark:text-[#F8FAFC]">
                  0–39°
                </strong>{" "}
                Vakaa
              </span>
              <span className="text-[#CBD5E1] dark:text-[#334155]">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#A16207] dark:bg-[#F59E0B]" />
                <strong className="font-mono text-[#0F172A] dark:text-[#F8FAFC]">
                  40–59°
                </strong>{" "}
                Tarkkailussa
              </span>
              <span className="text-[#CBD5E1] dark:text-[#334155]">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#C2410C] dark:bg-[#F97316]" />
                <strong className="font-mono text-[#0F172A] dark:text-[#F8FAFC]">
                  60–79°
                </strong>{" "}
                Koholla (ennakkosignaaleja)
              </span>
              <span className="text-[#CBD5E1] dark:text-[#334155]">·</span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#B91C1C] dark:bg-[#EF4444]" />
                <strong className="font-mono text-[#0F172A] dark:text-[#F8FAFC]">
                  80–100°
                </strong>{" "}
                Kriittinen (YT-uhka tai neuvottelut käynnissä)
              </span>
            </div>
          </div>
        </section>

        {/* 3, 4 & 5. Tilannekuva / Tutkan kuumin viisikko + Suomen YT-tilanne ja kehitys + Lämpökartta */}
        <HomeDashboard
          companies={companies}
          macroHistory={macroHistory}
          lastUpdatedIso={lastUpdatedIso}
        />

        {/* 5. Viimeisimmät signaalit -syöte */}
        <RecentSignalsFeed signals={recentSignals} />
      </main>

      {/* Alapalkki vastuuvapauslausekkeella */}
      <Footer />
    </>
  );
}
