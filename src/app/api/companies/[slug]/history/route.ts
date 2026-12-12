import { NextResponse } from "next/server";
import { getCompanyHistoryBySlug } from "@/lib/data";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ slug: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  const { slug } = await context.params;
  const cleanSlug = (slug ?? "").trim().toLowerCase();

  if (!cleanSlug || cleanSlug.length > 120 || !/^[a-z0-9-]+$/.test(cleanSlug)) {
    return NextResponse.json(
      { error: "Virheellinen yritystunniste." },
      { status: 400 }
    );
  }

  const history = await getCompanyHistoryBySlug(cleanSlug);

  if (!history) {
    return NextResponse.json(
      { error: "Yrityksen historiatietoja ei löytynyt." },
      { status: 404 }
    );
  }

  return NextResponse.json(history, {
    status: 200,
    headers: {
      "Cache-Control": "public, s-maxage=60, stale-while-revalidate=180",
    },
  });
}
