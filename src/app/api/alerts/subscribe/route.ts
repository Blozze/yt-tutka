import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";
import { sendVerificationEmail } from "@/lib/email";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);

    if (!body || typeof body !== "object") {
      return NextResponse.json(
        { error: "Virheellinen pyyntö." },
        { status: 400 }
      );
    }

    // Piilotettu honeypot-kenttä boteille: jos täytetty, palauta 200 OK tekemättä mitään
    const honeypot =
      typeof body.website === "string" ? body.website.trim() : "";
    if (honeypot.length > 0) {
      return NextResponse.json({
        ok: true,
        message: "Lähetimme vahvistuslinkin sähköpostiisi.",
      });
    }

    const email =
      typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const companySlug =
      typeof body.companySlug === "string" ? body.companySlug.trim() : "";

    if (!email || email.length > 254 || !EMAIL_REGEX.test(email)) {
      return NextResponse.json(
        { error: "Anna kelvollinen sähköpostiosoite." },
        { status: 400 }
      );
    }

    if (!companySlug || companySlug.length > 120) {
      return NextResponse.json(
        { error: "Virheellinen työnantajatunniste." },
        { status: 400 }
      );
    }

    const supabase = createAdminSupabaseClient();

    // Tarkista että yritys on olemassa ja hae virallinen nimi
    const { data: company, error: companyError } = await supabase
      .from("companies")
      .select("slug, name")
      .eq("slug", companySlug)
      .maybeSingle();

    if (companyError) {
      console.error("[alerts/subscribe] Yrityshaku epäonnistui:", companyError);
      return NextResponse.json(
        { error: "Yritystietojen tarkistus epäonnistui. Yritä hetken kuluttua uudelleen." },
        { status: 500 }
      );
    }

    if (!company) {
      return NextResponse.json(
        { error: "Työnantajaa ei löytynyt." },
        { status: 404 }
      );
    }

    // Tarkista onko (email, company_slug) jo olemassa
    const { data: existing, error: existingError } = await supabase
      .from("company_alerts")
      .select("id, verified")
      .eq("email", email)
      .eq("company_slug", company.slug)
      .maybeSingle();

    if (existingError) {
      console.error("[alerts/subscribe] Tilaustarkistus epäonnistui:", existingError);
      return NextResponse.json(
        { error: "Tilauksen tarkistus epäonnistui. Yritä hetken kuluttua uudelleen." },
        { status: 500 }
      );
    }

    if (existing?.verified) {
      return NextResponse.json({
        ok: true,
        alreadyVerified: true,
        message: "Seuraat jo tätä työnantajaa.",
      });
    }

    const verifyToken = crypto.randomBytes(24).toString("hex");
    const unsubscribeToken = crypto.randomBytes(24).toString("hex");

    if (existing) {
      const { error: updateError } = await supabase
        .from("company_alerts")
        .update({
          company_name: company.name,
          verify_token: verifyToken,
          unsubscribe_token: unsubscribeToken,
          verified: false,
        })
        .eq("id", existing.id);

      if (updateError) {
        console.error("[alerts/subscribe] Päivitys epäonnistui:", updateError);
        return NextResponse.json(
          { error: "Tilauksen tallennus epäonnistui. Yritä hetken kuluttua uudelleen." },
          { status: 500 }
        );
      }
    } else {
      const { error: insertError } = await supabase
        .from("company_alerts")
        .insert({
          email,
          company_slug: company.slug,
          company_name: company.name,
          verified: false,
          verify_token: verifyToken,
          unsubscribe_token: unsubscribeToken,
        });

      if (insertError) {
        console.error("[alerts/subscribe] Lisäys epäonnistui:", insertError);
        return NextResponse.json(
          { error: "Tilauksen tallennus epäonnistui. Yritä hetken kuluttua uudelleen." },
          { status: 500 }
        );
      }
    }

    const emailResult = await sendVerificationEmail({
      to: email,
      companyName: company.name,
      verifyToken,
    });

    if (!emailResult.ok && !emailResult.skipped) {
      return NextResponse.json(
        {
          error:
            "Vahvistussähköpostin lähetys epäonnistui. Yritä hetken kuluttua uudelleen.",
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      ok: true,
      message:
        "Lähetimme vahvistuslinkin sähköpostiisi. Vahvista tilaus sähköpostissa olevasta linkistä.",
    });
  } catch (err) {
    console.error("[alerts/subscribe] Odottamaton virhe:", err);
    return NextResponse.json(
      { error: "Tilauksen käsittely epäonnistui. Yritä hetken kuluttua uudelleen." },
      { status: 500 }
    );
  }
}
