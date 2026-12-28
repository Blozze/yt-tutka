import Link from "next/link";
import { Radio, ShieldAlert, ShieldCheck, Info } from "lucide-react";
import { InstagramFollowCta } from "@/components/InstagramFollowCta";

export function Footer() {
  return (
    <footer className="mt-auto border-t border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#0B1120]">
      <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid gap-8 md:grid-cols-12">
          {/* Brändi & menetelmä */}
          <div className="md:col-span-5 space-y-3">
            <div className="flex items-center gap-2">
              <Radio className="h-4 w-4 text-[#059669] dark:text-[#10B981]" />
              <span className="font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
                YT-tutka
                <span className="text-[#059669] dark:text-[#10B981]">.fi</span>
              </span>
            </div>
            <p className="text-xs leading-relaxed text-[#475569] dark:text-[#94A3B8]">
              Riippumaton suomalainen tilasto- ja seurantapalvelu, joka kokoaa
              julkiset pörssitiedotteet, talousuutiset ja anonyymin
              työpaikkapulssin selkeäksi YT-lämpötilaindeksiksi (0–100°).
            </p>
          </div>

          {/* Vastuuvapauslauseke */}
          <div className="md:col-span-5">
            <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#1E293B] dark:bg-[#151E32]/70 p-4">
              <div className="flex items-start gap-2.5">
                <Info className="h-4 w-4 shrink-0 text-[#475569] dark:text-[#94A3B8] mt-0.5" />
                <div className="space-y-1 text-xs leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                  <p className="font-medium text-[#0F172A] dark:text-[#F8FAFC]">
                    Vastuuvapauslauseke
                  </p>
                  <p>
                    YT-tutka.fi:ssä esitettävät tiedot ja lämpötilaindeksit
                    perustuvat automaattisesti kerättyihin julkisiin lähteisiin
                    sekä käyttäjien anonyymeihin havaintoihin. Tiedot ovat
                    suuntaa-antavia eivätkä muodosta sijoitus-, laki- tai
                    henkilöstöneuvontaa. Tarkista viralliset tiedot aina
                    kyseisen yhtiön pörssi- ja lehdistötiedotteista.
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Linkit */}
          <div className="md:col-span-2 flex flex-col justify-between gap-4">
            <div className="space-y-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[#475569] dark:text-[#94A3B8]">
                Läpinäkyvyys
              </h3>
              <ul className="space-y-2 text-xs">
                <li>
                  <Link
                    href="/oikaisu"
                    className="inline-flex items-center gap-1.5 text-[#0F172A] hover:text-[#059669] dark:text-[#F8FAFC] dark:hover:text-[#10B981] transition-colors"
                  >
                    <ShieldAlert className="h-3.5 w-3.5" />
                    Oikaisupyyntö
                  </Link>
                </li>
                <li>
                  <Link
                    href="/tietosuoja"
                    className="inline-flex items-center gap-1.5 text-[#0F172A] hover:text-[#059669] dark:text-[#F8FAFC] dark:hover:text-[#10B981] transition-colors"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Tietosuoja
                  </Link>
                </li>
                <li>
                  <Link
                    href="/#kuumin-viisikko"
                    className="text-[#475569] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] transition-colors"
                  >
                    Tutkan kuumin viisikko
                  </Link>
                </li>
                <li>
                  <Link
                    href="/#lampokartta"
                    className="text-[#475569] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] transition-colors"
                  >
                    Suomen YT-lämpökartta
                  </Link>
                </li>
              </ul>
            </div>
          </div>
        </div>

        <InstagramFollowCta
          variant="compact"
          location="footer"
          className="mt-8"
        />

        <div className="mt-6 flex flex-col sm:flex-row items-center justify-between gap-2 border-t border-[#E2E8F0] dark:border-[#1E293B] pt-6 text-[11px] text-[#475569] dark:text-[#94A3B8]">
          <p>
            © {new Date().getFullYear()} YT-tutka.fi — Kaikki oikeudet
            pidätetään.
          </p>
          <p className="font-mono">
            Asteikko: 0–39° Vakaa · 40–59° Tarkkailussa · 60–79° Koholla ·
            80–100° Kriittinen
          </p>
        </div>
      </div>
    </footer>
  );
}
