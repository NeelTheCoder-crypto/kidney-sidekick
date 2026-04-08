# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Auth**: JWT (jsonwebtoken) + bcryptjs
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (ESM bundle)

## Structure

```text
artifacts-monorepo/
├── artifacts/              # Deployable applications
│   ├── api-server/         # Express API server
│   └── mobile/             # Expo React Native app (Kidney Sidekick)
├── lib/                    # Shared libraries
│   ├── api-spec/           # OpenAPI spec + Orval codegen config
│   ├── api-client-react/   # Generated React Query hooks
│   ├── api-zod/            # Generated Zod schemas from OpenAPI
│   └── db/                 # Drizzle ORM schema + DB connection
├── scripts/                # Utility scripts (single workspace package)
│   └── src/                # Individual .ts scripts
├── pnpm-workspace.yaml     # pnpm workspace
├── tsconfig.base.json      # Shared TS options
├── tsconfig.json           # Root TS project references
└── package.json            # Root package with hoisted devDeps
```

## TypeScript & Composite Projects

Every package extends `tsconfig.base.json` which sets `composite: true`. Run `pnpm run typecheck` from root.

## Root Scripts

- `pnpm run build` — runs `typecheck` first, then recursively runs `build` in all packages
- `pnpm run typecheck` — runs `tsc --build --emitDeclarationOnly` using project references

## Packages

### `artifacts/api-server` (`@workspace/api-server`)

Express 5 API server for **Kidney Sidekick** — a CKD food safety app.

- Entry: `src/index.ts` — reads `PORT`, starts Express
- App setup: `src/app.ts` — CORS, JSON parsing, pino logging, routes at `/api`
- Middleware: `src/middlewares/auth.ts` — JWT auth middleware (`requireAuth`)

#### Routes

| File | Path(s) | Auth |
|------|---------|------|
| `routes/health.ts` | `GET /api/healthz` | No |
| `routes/food.ts` | `GET /api/`, `POST /api/food/check`, `POST /api/food/restaurant-check` | Optional |
| `routes/auth.ts` | `POST /api/auth/register`, `POST /api/auth/login` | No |
| `routes/meals.ts` | `GET/POST /api/meals`, `POST /api/meals/preference`, `GET /api/meals/favorites` | Yes |
| `routes/logs.ts` | `GET/POST /api/logs/daily` | Yes |
| `routes/labs.ts` | `POST /api/labs/upload`, `GET /api/labs/trends` | Yes |
| `routes/preferences.ts` | `GET/POST /api/preferences`, `/preferences/thresholds`, `/preferences/exclusions`, `/preferences/comorbidities` | Yes |

#### Key behaviors

- **Auth**: `POST /api/auth/register` creates user + auto-provisions default NKF/KDOQI nutrient thresholds based on CKD stage, weight, and dialysis type. Returns JWT.
- **Food Checker**: Works without auth (basic mock data) or with auth (personalized — checks exclusions, projects today's running totals vs thresholds). Returns `Green/Yellow/Red` + full nutrient breakdown + portion guidance.
- **Restaurant Mode**: `POST /api/food/restaurant-check` accepts `restaurant_name` + `menu_item`. Uses GPT-4o with a 10s timeout to estimate real nutritional data for specific restaurant menu items. When rating is Yellow/Red, makes a second AI call to suggest the best kidney-friendly alternative from the same restaurant.
- **Diet Logger**: Accumulates daily totals; returns threshold warnings when ≥80% of any daily limit is reached.
- **Lab Analyzer**: Accepts lab entries, computes trend (increasing/decreasing/stable) and alert level (normal/warning/critical). If potassium is critical, auto-adjusts the user's potassium threshold.
- **Preferences**: Manages diet type, fluid limits, cuisine preferences, food exclusions, comorbidities, and nutrient thresholds.

### `lib/db` (`@workspace/db`)

Database layer using Drizzle ORM with PostgreSQL.

#### Schema tables

| Table | File |
|-------|------|
| `users` | `schema/users.ts` |
| `comorbidities` | `schema/comorbidities.ts` |
| `preferences` | `schema/preferences.ts` |
| `nutrient_thresholds` | `schema/nutrient_thresholds.ts` |
| `food_exclusions` | `schema/food_exclusions.ts` |
| `daily_logs` + `logged_foods` | `schema/daily_logs.ts` |
| `meals` + `meal_preference_logs` | `schema/meals.ts` |
| `shopping_lists` | `schema/shopping_lists.ts` |
| `lab_reports` | `schema/lab_reports.ts` |
| `ai_insights` + `audit_logs` | `schema/ai_insights.ts` |
| `recipe_qa_logs` | `schema/recipe_qa_logs.ts` |

Push schema: `pnpm --filter @workspace/db run push`

### `lib/api-spec` (`@workspace/api-spec`)

Owns the OpenAPI 3.1 spec and Orval codegen config.
Run codegen: `pnpm --filter @workspace/api-spec run codegen`

### `lib/api-zod` (`@workspace/api-zod`)

Generated Zod schemas from OpenAPI spec.

### `lib/api-client-react` (`@workspace/api-client-react`)

Generated React Query hooks from OpenAPI spec.

### `artifacts/mobile` (`@workspace/mobile`)

Expo React Native mobile app for **Kidney Sidekick**.

- Entry: `app/_layout.tsx` — fonts (Rubik), providers, auth guard with `useSegments` + `router.replace`
- Auth: JWT stored in `expo-secure-store` (polyfilled localStorage on web); `AuthContext` provides `login`, `register`, `logout`
- API: `setBaseUrl` + `setAuthTokenGetter` from `@workspace/api-client-react` for Bearer token on all API calls
- Navigation: Stack-based auth flow (`(auth)/login`, `(auth)/register`) → 5-tab `(tabs)` layout
- Tab bar: NativeTabs (iOS 26+ liquid glass) with BlurView fallback for older iOS/Android/web
- Home screen: 4 animated `NutrientRing` progress rings (Potassium, Sodium, Phosphorus, Protein) from `GET /api/logs/daily`
- Placeholder tabs: Food Checker, Meals, Log, Labs (to be built in Task #3)
- Theme: health-focused teal palette, dark mode support

### `scripts` (`@workspace/scripts`)

Utility scripts. Each script is a `.ts` file in `src/` with a matching npm script.

## Known Pitfalls / Historical Bugs Fixed

- **Dynamic JWT import in food route**: Originally used `await import("jsonwebtoken")` inside the route handler. In the esbuild ESM bundle this caused silent failure (jwt.default was undefined), leaving `userId` null and disabling personalization. Fixed by exporting `verifyToken()` from `middlewares/auth.ts` and using a static import.
- **Field name mismatch in food checker**: `computePersonalizedRating` read `todayTotals.potassium_mg` but the `daily_logs` table stores `total_potassium_mg`. The projected-total check always received `undefined` (treated as 0), so Red ratings were never triggered by running totals. Fixed by aligning field names across the type declaration and the `check()` calls.
- **Zod import path**: Use `import { z } from "zod"` (not `"zod/v4"`) — esbuild cannot resolve the subpath export with the current workspace setup.

## NKF/KDOQI Default Threshold Logic

Protein (g/day) = weight_kg × rate based on CKD stage:
- Stage 1–3: 0.7 g/kg
- Stage 4: 0.6 g/kg
- Stage 5 (no dialysis): 0.575 g/kg
- Dialysis: 1.1 g/kg

Potassium: 2500 mg (stage 4–5 / dialysis), 3000 mg otherwise
Sodium: 2300 mg (all stages)
Phosphorus: 900 mg/day
