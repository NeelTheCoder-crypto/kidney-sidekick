-- Sign-up asks for age instead of date of birth, and no longer asks for height.
-- Additive only: existing rows keep their values. Apply manually with
-- psql -v ON_ERROR_STOP=1 --single-transaction (credentials via PG* variables).
ALTER TABLE public.users ALTER COLUMN date_of_birth DROP NOT NULL;
ALTER TABLE public.users ALTER COLUMN height_cm DROP NOT NULL;
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS birth_year integer;
