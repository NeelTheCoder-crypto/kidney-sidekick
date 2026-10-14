# Kidney Sidekick: local-copy handoff

## Required workflow

This handoff is for an independent local copy backed by Supabase, not a cutover
of the running Replit application. Read docs/LOCAL_COPY_PLAN.md first.
Audit the code and propose a plan before editing application code.

- Never use the original Replit DATABASE_URL in the local copy.
- Configure the Supabase PostgreSQL connection as DATABASE_URL in the local
  clone's gitignored .env. Do not put it in source code or chat.
- Use a new local SESSION_SECRET, independent AI credentials, and test service
  credentials. Do not copy Replit-managed credentials.
- Keep credentials, database dumps, uploaded medical documents, and private logs
  out of Git and AI prompts. Inspect the files and history before uploading code.
- Do not change the live Replit secrets, database, or publishing configuration.
- Do not run destructive schema commands or restore over existing data without
  explicit approval. The Supabase schema is already restored.

## Architecture and initial run

The project is a pnpm workspace. Preserve artifacts/, lib/, scripts/,
pnpm-workspace.yaml, and pnpm-lock.yaml.

- artifacts/mobile: Expo/React Native app with a browser export.
- artifacts/api-server: Express API plus exported browser website.
- lib/db: PostgreSQL via pg and Drizzle; reads DATABASE_URL.
- Current toolchain audited: Node 24.13.0 and pnpm 10.26.1.

From the local clone's workspace root, after configuring .env:

```sh
pnpm install --frozen-lockfile
pnpm --filter @workspace/api-server run build:website
node --env-file=.env --enable-source-maps artifacts/api-server/dist/index.mjs
```

Set PORT=4000 and NODE_ENV=production locally, then open http://localhost:4000.
Existing shell environment variables override --env-file; verify the database
target without printing credentials. A root .env is not automatically loaded
by the server's ordinary start script.

Do not use the root recursive build or mobile tunnel/build scripts for the
first website test. The production browser export already uses same-origin API
requests; no Expo Go is required. Rebuild after frontend edits.

## Audit priorities before edits

1. **AI startup:** lib/integrations-openai-ai-server/src/client.ts requires
   AI_INTEGRATIONS_OPENAI_BASE_URL and AI_INTEGRATIONS_OPENAI_API_KEY at import
   time. Supply an independent compatible provider or plan an explicit local
   adapter/mock; check text/image model support and spending before AI calls.
2. **Storage:** artifacts/api-server/src/routes/meal-images.ts calls the Replit
   storage sidecar at 127.0.0.1:1106. It will not exist locally. Plan private
   replacement storage; the database dump does not include stored image files.
3. **Development/native URLs:** artifacts/mobile/lib/apiClient.ts constructs
   HTTPS from EXPO_PUBLIC_DOMAIN outside the production web branch. Design local
   HTTP/native development support separately; do not point at the live backend.
4. **Launch/config:** inspect mobile scripts, app.json's Replit router origin,
   .replit/artifact metadata, and the optional sandbox's @replit Vite plugins.
   Preserve references without assuming they are required for local Node use.
5. **Authentication:** retain the custom bcrypt/JWT account system. Supabase
   Auth users are not interchangeable with these identities. Set a strong local
   signing secret rather than relying on the existing development fallback.
6. **Data privacy:** preserve API user ownership filters and Supabase RLS. Do not
   add blanket anon/authenticated policies to copied account or health tables.
7. **External data:** restaurant lookups use public Google Sheets, and food
   lookups use USDA. These still require network access and appropriate keys.

## Completion checks

Verify website loading, deep-link refresh, font/icon assets, sign-in persistence,
and isolated writes using synthetic users. Confirm the destination is Supabase
and that anonymous API access cannot read private records. Validate AI and
storage only after their local configuration/adapters are approved.

The restored backup was taken from the Replit workspace database, not verified
against the published production database. It is a snapshot, not a live sync.
Any future live migration requires a separate approved cutover and rollback plan.
