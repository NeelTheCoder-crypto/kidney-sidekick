# Kidney Sidekick: independent local copy with Supabase

## Scope and current status

Create an independent local/test copy. Do not change the running Replit app,
its DATABASE_URL, production secrets, workflows, or published configuration.
This document is an audit and proposed setup, not proof that the application
has been run on another computer.

- The workspace database backup has been restored to Supabase.
- All 14 table row counts matched the archive at verification time.
- Row-level security is enabled without browser Data API policies. Anonymous
  account-table access returned zero rows.
- The existing application still uses its original database.
- The backup came from the workspace DATABASE_URL. It was not verified as a
  backup of the published application's production database.
- The Supabase copy is a snapshot: changes made afterward are not synchronized.

## 1. Transfer the code safely

Use a private Git repository or a source archive. Transfer the whole pnpm
workspace, including artifacts/, lib/, scripts/, the lockfile, and workspace
configuration. The API depends on shared workspace packages; copying only its
directory is insufficient.

Before committing or packaging the local copy, exclude:

- .env, .env.*, except an intentionally sanitized .env.example
- kidney_sidekick.dump and any other database backups
- node_modules, generated dist/web-dist output, caches, and logs
- attached_assets and any other uploaded health reports or private documents
- private diagnostic files and credentials

The current .gitignore excludes the named backup, but does not explicitly
exclude .env files. Add those rules **in the independent copy** before creating
one. Do not upload the database backup to GitHub or paste it into an AI chat.
Never copy the original Replit database connection into the local copy.

## 2. Match the current toolchain

The inspected workspace runs Node.js 24.13.0 and pnpm 10.26.1.
Use these versions initially to reduce unrelated compatibility issues.

From the cloned workspace root:

```sh
pnpm install --frozen-lockfile
```

Keep the pnpm workspace package-release-age protection enabled.

## 3. Configure local secrets only

Create a gitignored .env at the cloned workspace root. The existing database
code reads DATABASE_URL, so use the **Supabase** PostgreSQL connection string as
DATABASE_URL in that local file. There is no need to replace the database library
or adopt Supabase Auth.

Required for the proposed website run:

| Variable | Local purpose |
| --- | --- |
| DATABASE_URL | Supabase PostgreSQL/session-pooler connection; never the original database |
| PORT | 4000, or another available local port |
| NODE_ENV | production for the exported browser app |
| SESSION_SECRET | Newly generated local-only JWT signing secret |
| AI_INTEGRATIONS_OPENAI_BASE_URL | Independent OpenAI-compatible API endpoint |
| AI_INTEGRATIONS_OPENAI_API_KEY | Independent server-side credential for that endpoint |

Optional/feature-specific:

- USDA_API_KEY: food database lookups; use a separately authorized local key.
- LOG_LEVEL: server logging.
- A replacement storage configuration: needed for generated meal images.

Do not reuse Replit-managed AI credentials in another environment or expose
server credentials through EXPO_PUBLIC_* variables. Restrict access to .env.

The server imports its AI client during startup and throws if the AI variables
are missing. A database URL alone is therefore not enough to start it.
Use a local mock or a separately authorized, limited-spend AI account; a fake
credential is not a functional substitute. The configured models and image
API compatibility must be checked before claiming those features work.

## 4. First run: exported website, not Expo Go

The existing production browser client uses window.location.origin for API
requests. Serving it alongside the API avoids the development launcher's
Replit-domain and HTTPS assumptions.

From the cloned workspace root:

```sh
pnpm --filter @workspace/api-server run build:website
node --env-file=.env --enable-source-maps artifacts/api-server/dist/index.mjs
```

Open http://localhost:4000 (or the chosen PORT).
Node's --env-file option loads the local file; the app does not currently load
a root .env automatically. Run from the workspace root, and ensure your shell
does not already export conflicting variables: existing shell values take
precedence over --env-file. In particular, verify the effective database target
without printing credentials.

Do not initially use:

- Root pnpm run build: it invokes the workspace-wide typecheck and native builds.
- The mobile dev script: it starts a Replit/Cloudflare-specific Expo tunnel.
- The mobile build script: it builds the separate Expo Go publishing service.
- drizzle push or push-force: the restored schema already exists; these are not
  prerequisites for testing and can change or destroy copied data.

The exported website is not hot-reloading development mode. Rebuild it after
frontend edits. Ordinary local browser use does not require Expo Go.

## 5. Audit findings and proposed local-only changes

| Area | Finding | Proposed action in the independent copy |
| --- | --- | --- |
| Database | lib/db/src/index.ts and lib/db/drizzle.config.ts use DATABASE_URL with pg/Drizzle | Retain them; supply the Supabase URL locally. Confirm TLS/session-pooler settings. |
| Authentication | Custom bcrypt passwords and JWTs; not Replit Auth or Clerk | Keep current auth. Use a different SESSION_SECRET and sign in afresh. Remove the weak fallback secret before any public hosting of the copy. |
| AI | lib/integrations-openai-ai-server/src/client.ts and image/client.ts require Replit-named endpoint/key variables | Configure an independently authorized compatible provider, or add an explicit local-only adapter/mock. Confirm supported text/image models. |
| Meal images | artifacts/api-server/src/routes/meal-images.ts calls a local Replit storage sidecar on port 1106 | Replace with private Supabase Storage or another supported store. A database dump does not copy stored image files. Do not silently show unverified images. |
| Web client | Production uses same-origin API; development/native constructs HTTPS from EXPO_PUBLIC_DOMAIN | Start with the exported website. Later add an explicit local API URL for native/hot-reload development, supporting local HTTP without hardcoding the live app. |
| Native launch | artifacts/mobile/scripts/dev-with-tunnel.sh and build.js expect Replit domains/tunnel tooling | Bypass for the website; design portable Expo scripts only if native development is needed. |
| Expo config | app.json contains an expo-router origin of https://replit.com/ | Review/remove or parameterize locally; preserve the same-origin exported website behavior. |
| Mockup sandbox | Its Vite configuration includes Replit plugins | Not needed to run the product website; review separately if keeping the design sandbox. |
| Restaurants | Public Google Sheets are fetched over the network | Still external dependencies; expect network/header failures and verify nutrition source behavior. |
| Food lookup | USDA uses its API and key | Provide a local authorized key or explicitly disable the feature in the local copy. |
| Platform files | .replit and artifact metadata configure Replit hosting | Keep as reference; ordinary local Node startup does not run these services. Never change the live configuration for this copy. |

The copied data can contain real account hashes and health records. Prefer an
anonymized dataset or synthetic users for experiments, and restrict access to
the Supabase project. RLS does not restrict a privileged database owner: retain
the API's user ownership checks. Existing app identities are not automatically
Supabase Auth identities; do not add broad anonymous/authenticated policies.

## 6. Verification before calling the local copy ready

1. Confirm the effective database target is Supabase, not Replit.
2. Load / and refresh /meals without a 404; check fonts and icons.
3. Sign in with a permitted test account, refresh, and confirm session persistence.
4. Verify API ownership: another user's health data must remain inaccessible.
5. Create and remove a synthetic record in Supabase; confirm it never appears in
   the original app's database.
6. Verify food checks, restaurant inference, and nutrition logging.
7. Use an explicit spending allowance before exercising AI meal/lab features.
8. Verify private image storage after its adapter is implemented.
9. Confirm Supabase anonymous API access still cannot read private records.

Avoid real-user email/SMS/payment actions in the copy. No implementation of such
providers was identified in this audit, but recheck before enabling new services.

## 7. Suggested first prompt for Claude Code

Read docs/LOCAL_COPY_PLAN.md and inspect this cloned pnpm workspace. This is an
independent local/test copy; do not connect to or modify the original Replit
database or deployment. Audit Replit-specific AI, storage, startup, and frontend
URL assumptions. Propose a plan before editing application code. Use the
exported website plus Node API for the first local run. Preserve existing
authentication and data ownership checks, keep secrets and dumps out of Git,
and create CLAUDE.md with the approved local workflow. Do not treat a restored
database as permission to cut over the live app.

## 8. No live cutover in this plan

Any later production move requires a separate decision, a verified production
backup, reconciliation of changes since this snapshot, an approved write-pause
or synchronization strategy, verification, and a rollback plan. Do not blindly
restore over this Supabase copy or the current live database.
