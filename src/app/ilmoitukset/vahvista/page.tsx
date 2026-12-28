import type { Metadata } from "next";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  BellRing,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { getAllCompanies } from "@/lib/data";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Vahvista sähköpostiseuranta",
  description: "Vahvista YT-tutka.fi:n työnantajakohtainen sähköpostiseuranta.",
  robots: {
    index: false,
    follow: false,
  },
};

interface VerifyPageProps {
  searchParams: Promise<{ token?: string | string[] }>;
}

type VerifyState =
  | {
      status: "success";
      companyName: string;
      companySlug: string;
      alreadyVerified: boolean;
    }
  | {
      status: "invalid";
      reason: string;
    }
  | {
      status: "error";
      reason: string;
    };

async function verifyAlertToken(rawToken: string): Promise<VerifyState> {
  const token = rawToken.trim();
  if (!token || token.length > 128) {
    return {
      status: "invalid",
      reason: "Vahvistuslinkki on puutteellinen tai virheellinen.",
    };
  }

  try {
    const supabase = createAdminSupabaseClient();
    const { data: alert, error } = await supabase
      .from("company_alerts")
      .select("id, company_slug, company_name, verified")
      .eq("verify_token", token)
      .maybeSingle();

    if (error) {
      console.error("[ilmoitukset/vahvista] Haku epäonnistui:", error);
      return {
        status: "error",
        reason:
          "Vahvistuksen käsittelyssä tapahtui tilapäinen virhe. Yritä ladata sivu hetken kuluttua uudelleen.",
      };
    }

    if (!alert) {
      return {
        status: "invalid",
        reason:
          "Vahvistuslinkkiä ei löytynyt. Linkki on saattanut vanhentua tai seuranta on jo peruutettu.",
      };
    }

    if (!alert.verified) {
      const { error: updateError } = await supabase
        .from("company_alerts")
        .update({ verified: true })
        .eq("id", alert.id);

      if (updateError) {
        console.error(
          "[ilmoitukset/vahvista] Päivitys epäonnistui:",
          updateError
        );
        return {
          status: "error",
          reason:
            "Tilauksen vahvistaminen epäonnistui. Yritä ladata sivu hetken kuluttua uudelleen.",
        };
      }
    }

    return {
      status: "success",
      companyName: alert.company_name,
      companySlug: alert.company_slug,
      alreadyVerified: Boolean(alert.verified),
    };
  } catch (err) {
    console.error("[ilmoitukset/vahvista] Odottamaton virhe:", err);
    return {
      status: "error",
      reason:
        "Vahvistuksen käsittelyssä tapahtui tilapäinen virhe. Yritä hetken kuluttua uudelleen.",
    };
  }
}

export default async function VerifyAlertPage({
  searchParams,
}: VerifyPageProps) {
  const resolvedParams = await searchParams;
  const tokenParam = Array.isArray(resolvedParams.token)
    ? resolvedParams.token[0] ?? ""
    : resolvedParams.token ?? "";

  const [{ companies, isDemoMode }, result] = await Promise.all([
    getAllCompanies(),
    verifyAlertToken(tokenParam),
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

        <section className="rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32] p-6 sm:p-8 space-y-6 shadow-sm dark:shadow-none">
          {result.status === "success" ? (
            <>
              <div className="space-y-3">
                <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 dark:border-[#10B981]/30 dark:bg-[#10B981]/10 dark:text-[#10B981]">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>
                    {result.alreadyVerified
                      ? "Seuranta on jo aktiivinen"
                      : "Seuranta vahvistettu"}
                  </span>
                </div>

                <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
                  Seuraat nyt työnantajaa {result.companyName}
                </h1>

                <p className="text-sm leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                  Saat sähköposti-ilmoituksen heti, kun YT-tutka havaitsee
                  yrityksestä uuden merkittävän muutosneuvottelu-, lomautus- tai
                  riskisignaalin. Voit peruuttaa seurannan milloin tahansa
                  ilmoitusviestin lopussa olevasta linkistä.
                </p>
              </div>

              <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#1E293B] dark:bg-[#0B1120] p-4 flex items-center gap-3 text-xs text-[#475569] dark:text-[#94A3B8]">
                <BellRing className="h-4 w-4 shrink-0 text-[#059669] dark:text-[#10B981]" />
                <span>
                  Lähetämme enintään yhden hälytyksen 24 tunnin sisällä samaa
                  työnantajaa kohden, jotta postilaatikkosi pysyy rauhallisena.
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <Link
                  href={`/yritys/${result.companySlug}`}
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2.5 text-sm font-semibold text-[#FFFFFF] hover:bg-slate-800 dark:bg-[#10B981] dark:text-[#0B1120] dark:hover:bg-[#34D399] transition-colors"
                >
                  <span>Siirry yrityssivulle ({result.companyName})</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>

                <Link
                  href="/"
                  className="inline-flex items-center gap-2 rounded-lg border border-[#CBD5E1] bg-[#F8FAFC] px-4 py-2.5 text-sm font-medium text-[#0F172A] hover:bg-[#F1F5F9] dark:border-[#1E293B] dark:bg-[#0B1120] dark:text-[#F8FAFC] dark:hover:border-[#334155] transition-colors"
                >
                  Etusivulle
                </Link>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-3">
                <div className="inline-flex items-center gap-2 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-medium text-rose-800 dark:border-[#EF4444]/30 dark:bg-[#EF4444]/10 dark:text-[#EF4444]">
                  <AlertCircle className="h-3.5 w-3.5" />
                  <span>Vahvistus ei onnistunut</span>
                </div>

                <h1 className="text-2xl font-semibold tracking-tight text-[#0F172A] dark:text-[#F8FAFC]">
                  Vahvistuslinkki ei ole kelvollinen
                </h1>

                <p className="text-sm leading-relaxed text-[#475569] dark:text-[#94A3B8]">
                  {result.reason}
                </p>
              </div>

              <div className="pt-1">
                <Link
                  href="/"
                  className="inline-flex items-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2.5 text-sm font-semibold text-[#FFFFFF] hover:bg-slate-800 dark:bg-[#10B981] dark:text-[#0B1120] dark:hover:bg-[#34D399] transition-colors"
                >
                  <ArrowLeft className="h-4 w-4" />
                  <span>Palaa YT-tutkan etusivulle</span>
                </Link>
              </div>
            </>
          )}
        </section>
      </main>

      <Footer />
    </>
  );
}
