import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { getAllCompanies } from "@/lib/data";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { CorrectionForm } from "@/components/CorrectionForm";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Oikaisupyyntö",
  description:
    "Ilmoita virheellisestä tai vanhentuneesta tiedosta YT-tutka.fi-palvelussa.",
};

export default async function CorrectionPage() {
  const { companies, isDemoMode } = await getAllCompanies();

  return (
    <>
      <Navbar companies={companies} isDemoMode={isDemoMode} />

      <main className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6 lg:px-8 space-y-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Takaisin etusivulle
        </Link>

        <div className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32] p-6 sm:p-8 space-y-6 shadow-sm dark:shadow-none">
          <div className="space-y-2">
            <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-amber-700 dark:text-[#F59E0B]">
              <ShieldAlert className="h-4 w-4" />
              <span>Läpinäkyvyys & korjaukset</span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
              Oikaisupyyntö
            </h1>
            <p className="text-sm leading-relaxed text-[#475569] dark:text-[#94A3B8]">
              YT-tutka.fi kokoaa tietoja julkisista lähteistä automatisoidusti.
              Jos havaitset virheellisen yritysyhdistämisen, vanhentuneen tiedon
              tai haluat esittää perustellun oikaisupyynnön, täytä alla oleva
              lomake. Käsittelemme pyynnöt viivytyksettä.
            </p>
          </div>

          <CorrectionForm />
        </div>
      </main>

      <Footer />
    </>
  );
}
