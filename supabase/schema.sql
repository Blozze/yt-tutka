-- YT-tutka.fi — Olemassa olevaa Supabase-skeemaa vastaava idempotentti SQL-viiteskripti
-- Älä aja terminaalin `npm run seed` -komentoa SQL Editorissa;
-- aja `npm run seed` paikallisessa terminaalissa (c:\Projects\YT-tutka).

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. companies
CREATE TABLE IF NOT EXISTS public.companies (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  slug TEXT UNIQUE NOT NULL,
  aliases TEXT[] NOT NULL DEFAULT '{}',
  industry TEXT NOT NULL,
  employee_count_band TEXT,
  current_temp INTEGER NOT NULL DEFAULT 10 CHECK (current_temp >= 0 AND current_temp <= 100),
  temp_delta_24h INTEGER NOT NULL DEFAULT 0,
  status_label TEXT NOT NULL DEFAULT 'Vakaa',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_companies_slug ON public.companies (slug);
CREATE INDEX IF NOT EXISTS idx_companies_industry ON public.companies (industry);
CREATE INDEX IF NOT EXISTS idx_companies_current_temp ON public.companies (current_temp DESC);

-- 2. signals
CREATE TABLE IF NOT EXISTS public.signals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL CHECK (source_type IN ('official', 'news', 'social')),
  source_name TEXT NOT NULL,
  source_url TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (
    event_type IN ('layoff_start', 'layoff_end', 'furlough', 'profit_warning', 'rumor', 'hiring')
  ),
  severity INTEGER NOT NULL CHECK (severity >= -20 AND severity <= 100),
  confidence DOUBLE PRECISION NOT NULL CHECK (confidence >= 0.0 AND confidence <= 1.0),
  ai_summary TEXT NOT NULL,
  published_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  ig_posted_at TIMESTAMPTZ
);

ALTER TABLE public.signals
  ADD COLUMN IF NOT EXISTS ig_posted_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_signals_company_published ON public.signals (company_id, published_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_signals_source_url ON public.signals (source_url);
CREATE INDEX IF NOT EXISTS idx_signals_ig_posted ON public.signals (published_at DESC) WHERE ig_posted_at IS NULL;

-- 3. community_pulses (sentiment: 1 = Vakaa, 2 = Kireää, 3 = Säästökuuri)
CREATE TABLE IF NOT EXISTS public.community_pulses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  sentiment INTEGER NOT NULL CHECK (sentiment IN (1, 2, 3)),
  ip_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_community_pulses_company_created ON public.community_pulses (company_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_pulses_rate_limit ON public.community_pulses (company_id, ip_hash, created_at DESC);

-- 4. temperature_snapshots
CREATE TABLE IF NOT EXISTS public.temperature_snapshots (
  company_id UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  snapshot_date DATE NOT NULL,
  temp INTEGER NOT NULL CHECK (temp >= 0 AND temp <= 100),
  PRIMARY KEY (company_id, snapshot_date)
);

-- 5. corrections (/oikaisu-lomake)
CREATE TABLE IF NOT EXISTS public.corrections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_name TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  signal_url TEXT,
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. processed_urls (Geminin jo tarkistamat RSS-URL:t -> estää turhat uudelleenkutsut)
CREATE TABLE IF NOT EXISTS public.processed_urls (
  url TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  processed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 7. ig_weekly_posts (viikoittaisten Instagram-karusellien duplikaattiesto ja julkaisuloki)
CREATE TABLE IF NOT EXISTS public.ig_weekly_posts (
  week_key TEXT PRIMARY KEY,
  ig_media_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 8. Käyttöoikeudet Supabasen API-rooleille
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;

GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

GRANT SELECT ON TABLE public.companies, public.signals, public.temperature_snapshots TO anon, authenticated;
