import { getAllCompanies, getRecentSignals } from "@/lib/data";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { HomeDashboard } from "@/components/HomeDashboard";
import { RecentSignalsFeed } from "@/components/RecentSignalsFeed";
import { getTempStyle } from "@/lib/temperature";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const { companies, isDemoMode } = await getAllCompanies();
  const recentSignals = await getRecentSignals(companies, 10);
  const lastUpdatedIso =
    recentSignals[0]?.created_at ??
    recentSignals[0]?.published_at ??
    companies[0]?.updated_at ??
    null;

  const elevatedCount = companies.filter((c) => c.current_temp >= 60).length;
  const watchCount = companies.filter(
    (c) => c.current_temp >= 30 && c.current_temp < 60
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
      {/* 1. Kompakti yläpalkki: YT-tutka.fi logo + live-hakupalkki */}
      <Navbar companies={companies} isDemoMode={isDemoMode} />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-6 pb-10 sm:px-6 lg:px-8 space-y-10">
        {/* 2. Tiivis Hero-otsikko (max 2 riviä, kompakti tilannekatsaus) */}
        <section className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-[#1E293B] pb-5">
          <div className="space-y-1 max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#F8FAFC]">
              Suomen työnantajien YT-lämpömittari
            </h1>
            <p className="text-sm text-[#94A3B8]">
              Reaaliaikainen 0–100° indeksi pörssitiedotteista, talousuutisista
              ja anonyymistä työpaikkapulssista.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-mono shrink-0">
            <div className="rounded-lg border border-[#1E293B] bg-[#151E32] px-3 py-2">
              <span className="text-[#94A3B8]">Seurannassa </span>
              <strong className="text-[#F8FAFC] tabular-nums">
                {companies.length}
              </strong>
            </div>
            <div className="rounded-lg border border-[#1E293B] bg-[#151E32] px-3 py-2">
              <span className="text-[#94A3B8]">Koholla 60°+ </span>
              <strong className="text-[#F97316] tabular-nums">
                {elevatedCount}
              </strong>
              <span className="text-[#94A3B8]"> · Tarkk. </span>
              <strong className="text-[#F59E0B] tabular-nums">
                {watchCount}
              </strong>
            </div>
            <div className="rounded-lg border border-[#1E293B] bg-[#151E32] px-3 py-2">
              <span className="text-[#94A3B8]">Keskilämpö </span>
              <strong
                className="tabular-nums"
                style={{ color: avgStyle.hex }}
              >
                {avgTemp}°
              </strong>
            </div>
          </div>
        </section>

        {/* 3 & 4. Tutkan kuumin viisikko + Suomen YT-lämpökartta yhteisellä pikakortilla */}
        <HomeDashboard companies={companies} lastUpdatedIso={lastUpdatedIso} />

        {/* 5. Viimeisimmät signaalit -syöte */}
        <RecentSignalsFeed signals={recentSignals} />
      </main>

      {/* Siisti footer vastuuvapauslausekkeella */}
      <Footer />
    </>
  );
}
