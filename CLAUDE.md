# Kidney Sidekick

Web app hosted on Google Cloud Run, backed by Supabase (Postgres and Storage).
It began as a Replit app; Replit is no longer used. The Supabase database,
restored from a Replit workspace snapshot, is now the real database.
Background: docs/LOCAL_COPY_PLAN.md.

## Safety rules

- Never use the original Replit DATABASE_URL here.
- Do not run `drizzle-kit push`, `pnpm --filter @workspace/db run push` /
  `push-force`, or `scripts/post-merge.sh`. Do not change schema or data, or
  restore over existing data, without explicit approval.
- Secrets live only in the gitignored root `.env` / `.env.test`. Never print
  them, put them in source, or paste them into prompts. Keep dumps, uploaded
  medical documents and private logs out of Git.
- Keep the custom bcrypt/JWT auth and the API's per-user ownership filters.
  Do not add anon/authenticated RLS or Storage policies to account/health data.
- Before spending on AI calls (text, image generation, transcription), ask first.

## Layout

pnpm workspace (Node 24, pnpm 10.26.1 pinned via `packageManager`):

- `artifacts/api-server`: Express API; also serves the exported website.
- `artifacts/mobile`: Expo/React Native app; browser export in `web-dist/`.
- `artifacts/mockup-sandbox`: design sandbox (not needed for the product).
- `lib/db`: pg + Drizzle, reads DATABASE_URL. Schema changes are hand-written
  SQL in `lib/db/migrations/`: apply to the test DB first, then Supabase (with
  approval). `lib/integrations-openai-ai-server`: shared lazy OpenAI client.
  `lib/api-spec`, `lib/api-zod`, `lib/api-client-react`: OpenAPI contracts and
  generated clients.

## Environment (root `.env`, names only)

| Variable | Purpose |
| --- | --- |
| DATABASE_URL | Supabase pooler URL. Add TLS (`sslmode=...`), or start with `PGSSLMODE=no-verify` |
| PORT | 4000 |
| NODE_ENV | `production` for the exported website (override on the command line) |
| SESSION_SECRET | Local-only JWT secret; required when NODE_ENV=production |
| OPENAI_API_KEY | Optional; AI routes fail gracefully without it. Old `AI_INTEGRATIONS_OPENAI_*` names still work |
| OPENAI_BASE_URL | Optional; defaults to api.openai.com |
| OPENAI_IMAGE_MODEL | Optional; meal images, defaults to `gpt-image-2` (`gpt-image-1` was shut down 2026-10-23) |
| SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY | Server-only; meal images in private Storage |
| SUPABASE_STORAGE_BUCKET | Optional; defaults to `meal-images` (private bucket) |
| USDA_API_KEY | Optional; USDA food lookups |

Never expose server keys through `EXPO_PUBLIC_*`. Shell variables override
`--env-file`; check the target without printing credentials:

```sh
node --env-file=.env -e "console.log(new URL(process.env.DATABASE_URL).hostname.endsWith('.pooler.supabase.com'))"
```

## Run the website

Use plain `pnpm` (it switches to 10.26.1 itself); `corepack pnpm` breaks the
nested pnpm calls in build:website.

```sh
pnpm install --frozen-lockfile
pnpm --filter @workspace/api-server run build:website
NODE_ENV=production pnpm start:local      # http://localhost:4000
```

`start:local` runs `node --env-file=.env artifacts/api-server/dist/index.mjs`.
The export is not hot-reloading: rebuild after frontend edits. After changing
`app.json` or other Expo config, clear Metro's cache or the old config stays
embedded: `pnpm --filter @workspace/mobile exec expo export --platform web --output-dir web-dist --clear`.

For native/Metro development, set `EXPO_PUBLIC_API_URL=http://localhost:4000`
(read by `artifacts/mobile/lib/apiClient.ts`); never point it at the live app.

## Typecheck and tests

```sh
pnpm run typecheck   # libs (tsc --build) then every artifact + scripts
pnpm test            # api-server vitest
```

- Unit tests need no database or keys; the vitest config injects a dummy
  DATABASE_URL and an unreachable OpenAI endpoint.
- Integration tests (`src/__tests__/integration/`) register and delete users,
  so they only run when `TEST_DATABASE_URL` is set (root `.env.test` or shell).
  It must be a separate throwaway Postgres with the schema loaded; the config
  refuses a URL matching `.env`'s DATABASE_URL (host, port, db, user).
  `PGSSLMODE` in `.env.test` is passed through.

Test database: Homebrew `postgresql@17` (matches Supabase's 17.x), database
`kidney_sidekick_test` on localhost, trust auth. `.env.test` holds
`TEST_DATABASE_URL=postgres://<mac-user>@localhost:5432/kidney_sidekick_test`
and `PGSSLMODE=disable`. To rebuild it, dump the Supabase structure with
`pg_dump --schema-only --schema=public --no-owner --no-privileges`
(credentials via PG* environment variables, never argv). Then remove the
`CREATE SCHEMA public;` line and apply it with
`psql -v ON_ERROR_STOP=1 --single-transaction` to a freshly created database.
Never apply anything to the Supabase copy.
`brew services stop postgresql@17` stops the server.

## Cloud Run (main website)

`Dockerfile` builds the website and API bundle, then ships only
`artifacts/api-server/dist`, `artifacts/mobile/web-dist`, `pnpm-workspace.yaml`
and `certs/supabase-ca-2021.crt` (the public Supabase root CA). Cloud Run
supplies PORT. Set the other variables in Cloud Run, with secrets in Secret
Manager. DATABASE_URL there uses
`sslmode=verify-full&sslrootcert=/app/certs/supabase-ca-2021.crt`. Deploys come
from the `claude-migration` branch; `main` stays Replit's.

- Service `kidney-sidekick-git`, project `kidney-sidekick`, region `us-east1`
  (Supabase is AWS us-east-1): https://kidney-sidekick-git-1061683964681.us-east1.run.app
- Every push to `claude-migration` triggers Cloud Build and a redeploy
  (about 30 minutes). Roll back via Cloud Run → Revisions.
- Free-tier settings: request-based billing, min instances 0, max 1. Runtime
  and build both use the default compute service account.
- The hosted site and the local server share the same (real) Supabase
  database. Use the local test DB (a second server on another port) for
  destructive testing.

## Current status (2026-10-31)

- The Cloud Run site is the main website (web only). Replit is gone and had no
  real users, so no production data needed migrating.
- Deploys come from `claude-migration`; `main` holds the old Replit history.
  Don't push to `main` until the branches are deliberately consolidated.
  PR #1 stays open, unmerged.
- To check in Cloud Run: service and revision scaling both min 0 / max 1,
  no leading space in SUPABASE_URL, and an Artifact Registry cleanup policy
  (keep the 2 most recent images).
- Not started (only on request): App Store and Play Store builds with EAS
  (replacing the Replit mobile build scripts), a custom domain before the store
  apps ship, tighter CORS, a separate build service account.

## Do not run here

- Root `pnpm run build` (workspace-wide typecheck plus native builds).
- `pnpm --filter @workspace/mobile run dev` / `build` / `serve`: Replit domains,
  Cloudflare tunnel (Linux binary), Replit Expo login.
- Anything driven by `.replit` or `.replit-artifact/artifact.toml`. These files
  are kept for reference and are inert locally.

## Known gaps

- Meal images saved on Replit were not in the dump; they regenerate on demand
  (AI cost).
- Restaurant data comes from public Google Sheets; food data from USDA.
  Both need network access.
