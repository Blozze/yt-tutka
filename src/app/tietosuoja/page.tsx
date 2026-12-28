import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ShieldCheck, Database, Cookie, Trash2, Mail } from "lucide-react";
import { getAllCompanies } from "@/lib/data";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Tietosuoja",
  description:
    "YT-tutka.fi:n tietosuojaseloste: sähköpostihälytysten tiedot, tietojen säilytys EU-alueella, evästeetön analytiikka ja tietojen poistaminen.",
  alternates: {
    canonical: "/tietosuoja",
  },
};

export default async function PrivacyPage() {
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

        <article className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32] p-6 sm:p-8 space-y-6 shadow-sm dark:shadow-none">
          <div className="space-y-2 border-b border-[#E2E8F0] dark:border-[#1E293B] pb-5">
            <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-[#059669] dark:text-[#10B981]">
              <ShieldCheck className="h-4 w-4" />
              <span>Yksityisyys & tietosuoja</span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
              Tietosuojaseloste
            </h1>
            <p className="text-sm leading-relaxed text-[#475569] dark:text-[#94A3B8]">
              YT-tutka.fi on kevyt ja läpinäkyvä seurantapalvelu ilman
              käyttäjätilejä. Keräämme vain välttämättömimmät tiedot
              sähköpostihälytysten toimittamista varten.
            </p>
          </div>

          <div className="space-y-5 text-sm leading-relaxed text-[#334155] dark:text-[#CBD5E1]">
            <section className="space-y-2">
              <h2 className="flex items-center gap-2 text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                <Mail className="h-4 w-4 text-[#059669] dark:text-[#10B981]" />
                <span>Mitä tietoja keräämme?</span>
              </h2>
              <p>
                Kun tilaat työnantajakohtaisen sähköpostihälytyksen, tallennamme{" "}
                <strong className="font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                  vain sähköpostiosoitteesi ja valitsemasi työnantajan
                </strong>{" "}
                sekä vahvistus- ja peruutuslinkeissä käytettävät satunnaiset
                tunnisteet. Emme luo käyttäjätilejä emmekä käytä osoitettasi
                markkinointiin tai luovuta sitä ulkopuolisille.
              </p>
              <p className="text-xs text-[#475569] dark:text-[#94A3B8]">
                Jos lähetät erillisen oikaisupyynnön{" "}
                <Link
                  href="/oikaisu"
                  className="underline hover:text-[#0F172A] dark:hover:text-[#F8FAFC]"
                >
                  /oikaisu
                </Link>
                -lomakkeella, käsittelemme antamiasi tietoja vain kyseisen
                oikaisupyynnön selvittämiseksi.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="flex items-center gap-2 text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                <Database className="h-4 w-4 text-[#059669] dark:text-[#10B981]" />
                <span>Missä tiedot säilytetään?</span>
              </h2>
              <p>
                Hälytystilaukset tallennetaan EU-alueella sijaitsevaan{" "}
                <strong className="font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                  Supabase EU
                </strong>{" "}
                -tietokantaan, jossa pääsy tietoihin on rajoitettu vain
                palvelimen taustaprosesseille (Row Level Security).
                Vahvistus- ja hälytyssähköpostit lähetetään EU-alueella toimivan{" "}
                <strong className="font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                  Resend EU
                </strong>{" "}
                -sähköpostipalvelun kautta.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="flex items-center gap-2 text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                <Cookie className="h-4 w-4 text-[#059669] dark:text-[#10B981]" />
                <span>Evästeet ja analytiikka</span>
              </h2>
              <p>
                YT-tutka.fi{" "}
                <strong className="font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                  ei käytä evästeitä
                </strong>{" "}
                eikä mainosseurantaa. Palvelun käytön mittaamiseen käytetään
                evästeetöntä ja yksityisyyttä kunnioittavaa Umami-analytiikkaa,
                joka ei tallenna henkilötietoja eikä yksilöi kävijöitä.
              </p>
            </section>

            <section className="space-y-2">
              <h2 className="flex items-center gap-2 text-base font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                <Trash2 className="h-4 w-4 text-[#059669] dark:text-[#10B981]" />
                <span>Tietojen poistaminen</span>
              </h2>
              <p>
                Jokaisen hälytysviestin lopussa on henkilökohtainen
                peruutuslinkki. Peruutuksen vahvistaminen poistaa
                sähköpostiosoitteesi ja seurantarivin{" "}
                <strong className="font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                  välittömästi ja pysyvästi
                </strong>{" "}
                tietokannasta.
              </p>
            </section>

            <section className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#1E293B] dark:bg-[#0B1120] p-4 space-y-1.5">
              <h2 className="text-sm font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
                Yhteydenotto
              </h2>
              <p className="text-xs leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                Jos sinulla on kysyttävää tietosuojasta tai haluat pyytää kaikkien
                tietojesi tarkistamista tai poistamista, ota yhteyttä
                sähköpostitse:{" "}
                <a
                  href="mailto:info@yt-tutka.fi"
                  className="font-medium text-[#059669] hover:underline dark:text-[#10B981]"
                >
                  info@yt-tutka.fi
                </a>
                .
              </p>
            </section>
          </div>
        </article>
      </main>

      <Footer />
    </>
  );
}
