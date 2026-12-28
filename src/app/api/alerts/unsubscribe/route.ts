import { NextResponse } from "next/server";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const token = typeof body?.token === "string" ? body.token.trim() : "";

    if (!token || token.length > 128) {
      return NextResponse.json(
        { error: "Virheellinen peruutustunniste." },
        { status: 400 }
      );
    }

    const supabase = createAdminSupabaseClient();

    const { data, error } = await supabase
      .from("company_alerts")
      .delete()
      .eq("unsubscribe_token", token)
      .select("id, company_slug, company_name");

    if (error) {
      console.error("[alerts/unsubscribe] Poisto epäonnistui:", error);
      return NextResponse.json(
        { error: "Ilmoitusten peruuttaminen epäonnistui. Yritä uudelleen." },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      deleted: (data?.length ?? 0) > 0,
    });
  } catch (err) {
    console.error("[alerts/unsubscribe] Odottamaton virhe:", err);
    return NextResponse.json(
      { error: "Peruutuksen käsittely epäonnistui." },
      { status: 500 }
    );
  }
}
