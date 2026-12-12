import Link from "next/link";
import { Radio, ArrowLeft } from "lucide-react";

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <div className="max-w-md w-full rounded-2xl border border-[#E2E8F0] bg-[#FFFFFF] dark:border-[#1E293B] dark:bg-[#151E32] p-8 text-center space-y-4 shadow-sm dark:shadow-none">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] dark:border-[#1E293B] dark:bg-[#0B1120]">
          <Radio className="h-6 w-6 text-[#475569] dark:text-[#94A3B8]" />
        </div>
        <h1 className="text-xl font-semibold text-[#0F172A] dark:text-[#F8FAFC]">
          Sivua tai yritystä ei löytynyt
        </h1>
        <p className="text-sm text-[#475569] dark:text-[#94A3B8]">
          Etsimääsi työnantajaa ei löytynyt YT-tutkan tietokannasta tai osoite
          on muuttunut.
        </p>
        <div className="pt-2">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-semibold text-[#FFFFFF] hover:bg-slate-800 dark:bg-[#10B981] dark:text-[#0B1120] dark:hover:bg-[#34D399] transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Palaa YT-tutkan etusivulle
          </Link>
        </div>
      </div>
    </div>
  );
}
