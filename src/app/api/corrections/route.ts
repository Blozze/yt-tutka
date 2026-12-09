import { NextResponse } from "next/server";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const companyName = String(body?.company_name ?? "").trim();
    const contactEmail = String(body?.contact_email ?? "").trim();
    const signalUrl = body?.signal_url ? String(body.signal_url).trim() : null;
    const message = String(body?.message ?? "").trim();

    if (!companyName || !contactEmail || !message) {
      return NextResponse.json(
        { error: "Täytä kaikki pakolliset kentät." },
        { status: 400 }
      );
    }

    if (!contactEmail.includes("@") || message.length < 10) {
      return NextResponse.json(
        { error: "Tarkista sähköpostiosoite ja kirjoita vähintään 10 merkin kuvaus." },
        { status: 400 }
      );
    }

    const supabaseUrl =
      process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!supabaseUrl || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
      return NextResponse.json({ ok: true, demoMode: true });
    }

    const { createAdminSupabaseClient } = await import("@/lib/supabase/admin");
    const supabase = createAdminSupabaseClient();

    const { error } = await supabase.from("corrections").insert({
      company_name: companyName.slice(0, 200),
      contact_email: contactEmail.slice(0, 200),
      signal_url: signalUrl ? signalUrl.slice(0, 500) : null,
      message: message.slice(0, 3000),
    });

    if (error) {
      return NextResponse.json(
        { error: "Tallennus tietokantaan epäonnistui." },
        { status: 500 }
      );
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json(
      { error: "Virheellinen pyyntö." },
      { status: 400 }
    );
  }
}
