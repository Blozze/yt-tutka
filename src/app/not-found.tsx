import Link from "next/link";
import { Radio, ArrowLeft } from "lucide-react";

export default function NotFound() {
  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <div className="max-w-md w-full rounded-2xl border border-[#1E293B] bg-[#151E32] p-8 text-center space-y-4">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-[#1E293B] bg-[#0B1120]">
          <Radio className="h-6 w-6 text-[#94A3B8]" />
        </div>
        <h1 className="text-xl font-semibold text-[#F8FAFC]">
          Sivua tai yritystä ei löytynyt
        </h1>
        <p className="text-sm text-[#94A3B8]">
          Etsimääsi työnantajaa ei löytynyt YT-tutkan tietokannasta tai osoite
          on muuttunut.
        </p>
        <div className="pt-2">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-lg bg-[#10B981] px-4 py-2 text-xs font-semibold text-[#0B1120] hover:bg-[#34D399] transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Palaa YT-tutkan etusivulle
          </Link>
        </div>
      </div>
    </div>
  );
}
