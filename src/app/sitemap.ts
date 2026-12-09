import type { MetadataRoute } from "next";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { SEED_COMPANIES } from "@/lib/seed-data";

export const dynamic = "force-dynamic";

function getSiteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://yt-tutka.fi").replace(
    /\/+$/,
    ""
  );
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = getSiteUrl();
  const now = new Date();

  const staticEntries: MetadataRoute.Sitemap = [
    {
      url: `${siteUrl}/`,
      lastModified: now,
      changeFrequency: "hourly",
      priority: 1.0,
    },
    {
      url: `${siteUrl}/oikaisu`,
      lastModified: now,
      changeFrequency: "monthly",
      priority: 0.3,
    },
  ];

  const supabase = createServerSupabaseClient();
  if (!supabase) {
    return [
      ...staticEntries,
      ...SEED_COMPANIES.map((company) => ({
        url: `${siteUrl}/yritys/${company.slug}`,
        lastModified: now,
        changeFrequency: "daily" as const,
        priority: 0.8,
      })),
    ];
  }

  try {
    const { data, error } = await supabase
      .from("companies")
      .select("slug, updated_at")
      .order("current_temp", { ascending: false })
      .limit(5000);

    if (error || !data || data.length === 0) {
      return [
        ...staticEntries,
        ...SEED_COMPANIES.map((company) => ({
          url: `${siteUrl}/yritys/${company.slug}`,
          lastModified: now,
          changeFrequency: "daily" as const,
          priority: 0.8,
        })),
      ];
    }

    const companyEntries: MetadataRoute.Sitemap = data.map((row) => ({
      url: `${siteUrl}/yritys/${row.slug}`,
      lastModified: row.updated_at ? new Date(row.updated_at) : now,
      changeFrequency: "daily",
      priority: 0.8,
    }));

    return [...staticEntries, ...companyEntries];
  } catch {
    return staticEntries;
  }
}
