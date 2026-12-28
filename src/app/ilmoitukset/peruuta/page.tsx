import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, Info } from "lucide-react";
import { getAllCompanies } from "@/lib/data";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { UnsubscribeCard } from "@/components/UnsubscribeCard";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Peruuta sähköposti-ilmoitukset",
  description: "Peruuta YT-tutka.fi:n työnantajakohtaiset sähköpostihälytykset.",
  robots: {
    index: false,
    follow: false,
  },
};

interface UnsubscribePageProps {
  searchParams: Promise<{ token?: string | string[] }>;
}

type LookupResult =
  | {
      found: true;
      token: string;
      companyName: string;
      companySlug: string;
    }
  | {
      found: false;
      message: string;
    };

async function lookupUnsubscribeToken(rawToken: string): Promise<LookupResult> {
  const token = rawToken.trim();
  if (!token || token.length > 128) {
    return {
      found: false,
      message: "Peruutuslinkki on puutteellinen tai virheellinen.",
    };
  }

  try {
    const supabase = createAdminSupabaseClient();
    const { data, error } = await supabase
      .from("company_alerts")
      .select("company_slug, company_name")
      .eq("unsubscribe_token", token)
      .maybeSingle();

    if (error) {
      console.error("[ilmoitukset/peruuta] Haku epäonnistui:", error);
      return {
        found: false,
        message:
          "Tilauksen tarkistuksessa tapahtui tilapäinen virhe. Yritä ladata sivu hetken kuluttua uudelleen.",
      };
    }

    if (!data) {
      return {
        found: false,
        message:
          "Ilmoitustilausta ei löytynyt — seuranta on todennäköisesti jo peruutettu.",
      };
    }

    return {
      found: true,
      token,
      companyName: data.company_name,
      companySlug: data.company_slug,
    };
  } catch (err) {
    console.error("[ilmoitukset/peruuta] Odottamaton virhe:", err);
    return {
      found: false,
      message:
        "Tilauksen tarkistuksessa tapahtui tilapäinen virhe. Yritä hetken kuluttua uudelleen.",
    };
  }
}

export default async function UnsubscribePage({
  searchParams,
}: UnsubscribePageProps) {
  const resolvedParams = await searchParams;
  const tokenParam = Array.isArray(resolvedParams.token)
    ? resolvedParams.token[0] ?? ""
    : resolvedParams.token ?? "";

  const [{ companies, isDemoMode }, lookup] = await Promise.all([
    getAllCompanies(),
    lookupUnsubscribeToken(tokenParam),
  ]);

  return (
    <>
      <Navbar companies={companies} isDemoMode={isDemoMode} />

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-12 sm:px-6 lg:px-8 space-y-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#475569] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:text-[#F8FAFC] transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Takaisin YT-tutkaan
        </Link>

        <section className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32] p-6 sm:p-8 shadow-sm dark:shadow-none">
          {lookup.found ? (
            <UnsubscribeCard
              token={lookup.token}
              companyName={lookup.companyName}
              companySlug={lookup.companySlug}
            />
          ) : (
            <div className="space-y-6">
              <div className="space-y-3">
                <div className="inline-flex items-center gap-2 rounded-full border border-[#CBD5E1] bg-[#F8FAFC] px-3 py-1 text-xs font-medium text-[#475569] dark:border-[#334155] dark:bg-[#0B1120] dark:text-[#94A3B8]">
                  <Info className="h-3.5 w-3.5" />
                  <span>Tilausta ei löytynyt</span>
                </div>

                <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
                  Ilmoitukset on jo peruutettu
                </h1>

                <p className="text-sm leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                  {lookup.message}
                </p>
              </div>

              <div>
                <Link
                  href="/"
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2.5 text-sm font-semibold text-[#FFFFFF] hover:bg-slate-800 dark:bg-[#10B981] dark:text-[#0B1120] dark:hover:bg-[#34D399] transition-colors"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Palaa YT-tutkan etusivulle</span>
                </Link>
              </div>
            </div>
          )}
        </section>
      </main>

      <Footer />
    </>
  );
}
