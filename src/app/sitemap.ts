import type { MetadataRoute } from "next";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { fetchAllCompanies } from "@/lib/supabase/companies";
import { SEED_COMPANIES } from "@/lib/seed-data";

export const dynamic = "force-dynamic";

function getSiteUrl(): string {
  return (
    process.env.SITE_URL ||
    process.env.NEXT_PUBLIC_SITE_URL ||
    "https://yt-tutka.fi"
  ).replace(/\/+$/, "");
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = getSiteUrl();
  const now = new Date();

  const buildStaticEntries = (latestUpdated: Date): MetadataRoute.Sitemap => [
    {
      url: siteUrl,
      lastModified: latestUpdated,
      changeFrequency: "hourly",
      priority: 1.0,
    },
    {
      url: `${siteUrl}/oikaisu`,
      lastModified: latestUpdated,
      changeFrequency: "monthly",
      priority: 0.3,
    },
    {
      url: `${siteUrl}/tietosuoja`,
      lastModified: latestUpdated,
      changeFrequency: "monthly",
      priority: 0.3,
    },
  ];

  const supabase = createServerSupabaseClient();
  if (!supabase) {
    return [
      ...buildStaticEntries(now),
      ...SEED_COMPANIES.map((company) => ({
        url: `${siteUrl}/yritys/${company.slug}`,
        lastModified: now,
        changeFrequency: "daily" as const,
        priority: 0.8,
      })),
    ];
  }

  try {
    const { data, error } = await fetchAllCompanies<{
      slug: string;
      updated_at: string | null;
      current_temp: number | null;
    }>(supabase, "slug, updated_at, current_temp");

    if (error || !data || data.length === 0) {
      return [
        ...buildStaticEntries(now),
        ...SEED_COMPANIES.map((company) => ({
          url: `${siteUrl}/yritys/${company.slug}`,
          lastModified: now,
          changeFrequency: "daily" as const,
          priority: 0.8,
        })),
      ];
    }

    const sortedCompanies = [...data].sort(
      (a, b) => (b.current_temp ?? 0) - (a.current_temp ?? 0)
    );

    let latestTimestamp = 0;
    const companyEntries: MetadataRoute.Sitemap = sortedCompanies.map((row) => {
      const updatedDate = row.updated_at ? new Date(row.updated_at) : now;
      const ts = updatedDate.getTime();
      if (!Number.isNaN(ts) && ts > latestTimestamp) {
        latestTimestamp = ts;
      }
      return {
        url: `${siteUrl}/yritys/${row.slug}`,
        lastModified: Number.isNaN(ts) ? now : updatedDate,
        changeFrequency: "daily",
        priority: 0.8,
      };
    });

    const latestUpdated = latestTimestamp > 0 ? new Date(latestTimestamp) : now;
    return [...buildStaticEntries(latestUpdated), ...companyEntries];
  } catch {
    return buildStaticEntries(now);
  }
}
