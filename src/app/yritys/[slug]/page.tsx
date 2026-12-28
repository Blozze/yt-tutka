import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  ArrowLeft,
  Building2,
  Briefcase,
  ShieldAlert,
  ExternalLink,
  Tag,
} from "lucide-react";
import { getAllCompanies, getCompanyBySlug } from "@/lib/data";
import {
  buildCompanySeoDescription,
  buildCompanySeoTitle,
  formatShortCompanyName,
} from "@/lib/seo";
import { getTempStyle } from "@/lib/temperature";
import type { SignalEventType } from "@/types/database";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { TempGauge } from "@/components/TempGauge";
import { TempHistoryChart } from "@/components/TempHistoryChart";
import {
  CompanyPhaseStepper,
  SignalTimeline,
} from "@/components/SignalTimeline";
import { PulseWidget } from "@/components/PulseWidget";
import { CompanyAlertForm } from "@/components/CompanyAlertForm";
import { InstagramFollowCta } from "@/components/InstagramFollowCta";

export const dynamic = "force-dynamic";

interface CompanyPageProps {
  params: Promise<{ slug: string }>;
}

const METADATA_EVENT_LABELS: Record<SignalEventType, string> = {
  layoff_start: "Muutosneuvottelut",
  layoff_end: "YT päättyneet",
  furlough: "Lomautus",
  profit_warning: "Tulosvaroitus",
  rumor: "Keskusteluhuhu",
  hiring: "Rekrytointi",
};

export async function generateMetadata({
  params,
}: CompanyPageProps): Promise<Metadata> {
  const { slug } = await params;
  const { company } = await getCompanyBySlug(slug);

  if (!company) {
    return {
      title: "Yritystä ei löytynyt",
    };
  }

  const year = new Date().getFullYear();
  const shortName = formatShortCompanyName(company.name);

  const statusText = company.is_yt_concluded
    ? "YT päättyneet"
    : company.latest_event_type && company.current_temp >= 30
      ? METADATA_EVENT_LABELS[company.latest_event_type]
      : company.status_label ||
        getTempStyle(company.current_temp, company.is_yt_concluded).shortLabel;

  const pageTitle = buildCompanySeoTitle({
    shortName,
    year,
    score: company.current_temp,
  });
  const description = buildCompanySeoDescription({
    shortName,
    year,
    score: company.current_temp,
    statusText,
  });
  const ogImageUrl = `/api/og?slug=${encodeURIComponent(company.slug)}`;

  return {
    title: {
      absolute: pageTitle,
    },
    description,
    alternates: {
      canonical: `/yritys/${company.slug}`,
    },
    openGraph: {
      type: "website",
      locale: "fi_FI",
      siteName: "YT-tutka.fi",
      url: `/yritys/${company.slug}`,
      title: pageTitle,
      description,
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: `${shortName} YT-lämpömittari ${year} | YT-tutka.fi`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: pageTitle,
      description,
      images: [ogImageUrl],
    },
  };
}

export default async function CompanyPage({ params }: CompanyPageProps) {
  const { slug } = await params;

  const [{ companies }, { company, signals, snapshots, pulse, isDemoMode }] =
    await Promise.all([getAllCompanies(), getCompanyBySlug(slug)]);

  if (!company) {
    notFound();
  }

  return (
    <>
      <Navbar companies={companies} isDemoMode={isDemoMode} />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8 space-y-8">
        {/* Murupolku & oikaisulinkki */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Takaisin YT-tutkaan
          </Link>

          <Link
            href="/oikaisu"
            className="inline-flex items-center gap-1.5 text-xs text-[#475569] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] transition-colors"
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            Havaitsitko virheen? Tee oikaisupyyntö
          </Link>
        </div>

        {/* Yrityksen otsikkokortti */}
        <section className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32] p-6 shadow-sm dark:shadow-none">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 rounded-md border border-[#E2E8F0] bg-[#F8FAFC] px-2.5 py-1 text-[#475569] dark:border-[#1E293B] dark:bg-[#0B1120] dark:text-[#94A3B8]">
                  <Building2 className="h-3.5 w-3.5 text-[#0284C7] dark:text-[#38BDF8]" />
                  {company.industry}
                </span>
                <span className="font-mono text-[#475569] rounded-md border border-[#E2E8F0] bg-[#F8FAFC] dark:text-[#94A3B8] dark:border-[#1E293B] dark:bg-[#0B1120] px-2.5 py-1">
                  Y-tunnus: {company.business_id}
                </span>
                {company.employee_count_band && (
                  <span className="font-mono text-[#475569] rounded-md border border-[#E2E8F0] bg-[#F8FAFC] dark:text-[#94A3B8] dark:border-[#1E293B] dark:bg-[#0B1120] px-2.5 py-1">
                    Henkilöstö: {company.employee_count_band}
                  </span>
                )}
              </div>

              <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
                {company.name}
              </h1>

              {company.aliases.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#475569] dark:text-[#94A3B8]">
                  <Tag className="h-3.5 w-3.5 shrink-0" />
                  <span>Tunnetaan myös:</span>
                  <span className="text-[#0F172A]/80 dark:text-[#F8FAFC]/80">
                    {company.aliases.join(", ")}
                  </span>
                </div>
              )}
            </div>

            <div className="grid grid-cols-3 gap-2.5 shrink-0">
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#1E293B] dark:bg-[#0B1120] px-3 py-2.5 text-center">
                <div className="text-[10px] font-mono uppercase text-[#475569] dark:text-[#94A3B8]">
                  30 pv
                </div>
                <div className="mt-0.5 font-mono text-lg font-bold text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
                  {company.temp_30d}°
                </div>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#1E293B] dark:bg-[#0B1120] px-3 py-2.5 text-center">
                <div className="text-[10px] font-mono uppercase text-[#475569] dark:text-[#94A3B8]">
                  6 kk
                </div>
                <div className="mt-0.5 font-mono text-lg font-bold text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
                  {company.temp_6m}°
                </div>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#1E293B] dark:bg-[#0B1120] px-3 py-2.5 text-center">
                <div className="text-[10px] font-mono uppercase text-[#475569] dark:text-[#94A3B8]">
                  12 kk
                </div>
                <div className="mt-0.5 font-mono text-lg font-bold text-[#0F172A] dark:text-[#F8FAFC] tabular-nums">
                  {company.temp_12m}°
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* 4-portainen YT-tilannevaihe: 1. Vakaa -> 2. Ennakkosignaali -> 3. Muutosneuvottelut -> 4. YT päättyneet */}
        <CompanyPhaseStepper
          phase={company.current_phase}
          temperature={company.current_temp}
          signalCount={signals.length}
        />

        {/* Lämpömittari + 12 kk historiakäyrä */}
        <section className="grid gap-6 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <TempGauge
              temperature={company.current_temp}
              tempChange24h={company.temp_delta_24h}
              statusLabel={company.status_label}
              isConcluded={company.is_yt_concluded}
            />
          </div>
          <div className="lg:col-span-8">
            <TempHistoryChart
              snapshots={snapshots}
              currentTemp={company.current_temp}
            />
          </div>
        </section>

        {/* Instagram-seuraamiskehote */}
        <InstagramFollowCta location="company_page" />

        {/* Kronologinen Signaaliaikajana + Sivupalkki (Pulssi & Hillitty kumppanikortti) */}
        <section className="grid gap-6 lg:grid-cols-12 items-start">
          <div className="lg:col-span-8">
            <SignalTimeline
              signals={signals}
              companyName={company.name}
              companySlug={company.slug}
            />
          </div>

          <aside className="lg:col-span-4 space-y-6">
            {/* Sähköpostihälytys työnantajalle */}
            <CompanyAlertForm
              companySlug={company.slug}
              companyName={company.name}
            />

            {/* 1-klikkauksen anonyymi Pulssi */}
            <PulseWidget
              companyId={company.id}
              companyName={company.name}
              initialPulse={pulse}
            />

            {/* Hillitty paikkamerkki-kortti kumppanille (työttömyyskassa / uravinkit) */}
            <div className="rounded-xl border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32]/75 p-5 space-y-3 shadow-sm dark:shadow-none">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#475569] dark:text-[#94A3B8]">
                  <Briefcase className="h-3.5 w-3.5 text-[#059669] dark:text-[#10B981]" />
                  Yhteistyökumppani
                </span>
                <span className="rounded bg-[#F8FAFC] border border-[#E2E8F0] dark:bg-[#0B1120] dark:border-transparent px-1.5 py-0.5 font-mono text-[10px] text-[#64748B] dark:text-[#94A3B8]">
                  Ilmoitus
                </span>
              </div>

              <h3 className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                Varmista ansioturvasi ennen muutostilanteita
              </h3>

              <p className="text-xs leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                Tarkista työttömyyskassan jäsenyys, työssäoloehto sekä
                CV- ja uraneuvontapalvelut hyvissä ajoin. Tämä paikka on varattu
                YT-tutka.fi:n työelämä- ja kassakumppanille.
              </p>

              <div className="pt-1">
                <Link
                  href="/oikaisu"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#059669] hover:text-[#047857] dark:text-[#10B981] dark:hover:text-[#34D399] transition-colors"
                >
                  Kysy kumppanuudesta tai tutustu uravinkkeihin
                  <ExternalLink className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          </aside>
        </section>
      </main>

      <Footer />
    </>
  );
}
