# Kidney Sidekick — Product Requirements Document

**Version:** 2.0  
**Last Updated:** June 15, 2026  
**Platform:** iOS / Android / Web (Expo React Native)  
**Backend:** Express 5 + PostgreSQL (Drizzle ORM)

---

## 1. Overview

**Kidney Sidekick** is an AI-powered mobile application for patients living with Chronic Kidney Disease (CKD). The app helps users make safe food decisions, plan kidney-friendly meals, track daily nutrient intake, monitor lab results, and manage a personalized shopping list — all calibrated to their specific CKD stage, dialysis status, comorbidities, and clinical nutrient thresholds.

### 1.1 Target Users

- Adults diagnosed with CKD (Stages 1–5), including dialysis patients
- Patients who need to closely manage potassium, sodium, phosphorus, protein, and fluid intake
- Caregivers managing diet for a CKD patient

### 1.2 Core Value Proposition

- Instant, personalized food safety ratings using a traffic light system (Green / Yellow / Red)
- AI meal planning tuned to each user's CKD stage and dietary restrictions
- Lab result tracking with automatic threshold adjustment suggestions based on clinical ranges
- Voice-enabled interactions for accessibility and ease of use
- An AI safety layer (Maker-Checker) that validates every AI suggestion against the user's hard limits before it is shown

### 1.3 Business Model

Free to use. No in-app purchases or paywalls.

### 1.4 Tone

Simple, friendly, and medically trustworthy. Plain language. Not prescriptive — the app advises but does not replace a dietitian or physician.

---

## 2. Architecture

### 2.1 Monorepo Structure

```
artifacts-monorepo/
├── artifacts/
│   ├── api-server/         Express 5 API (Node.js 24, TypeScript)
│   └── mobile/             Expo React Native app
├── lib/
│   ├── api-spec/           OpenAPI 3.1 spec + Orval codegen
│   ├── api-client-react/   Generated React Query hooks
│   ├── api-zod/            Generated Zod schemas
│   └── db/                 Drizzle ORM schema + PostgreSQL connection
└── scripts/                Utility scripts
```

### 2.2 Tech Stack

| Layer | Technology |
|---|---|
| Mobile | Expo SDK, React Native, Expo Router (file-based navigation) |
| State / Data fetching | TanStack React Query v5, Orval-generated hooks |
| UI | Custom `useColors` theme hook, Rubik font family, dark mode support |
| Tab bar | NativeTabs (iOS 26+ liquid glass) with BlurView fallback |
| Auth | JWT (`jsonwebtoken`) + `bcryptjs`; token stored in `expo-secure-store` |
| API | Express 5, Zod validation (`zod`), Pino logging |
| Database | PostgreSQL + Drizzle ORM |
| AI | OpenAI GPT-4o (food/meal/labs/insights) + Whisper (voice) |
| AI safety | Maker-Checker pattern with full audit log trail |
| API contract | OpenAPI 3.1 spec → Orval codegen (React Query hooks + Zod schemas) |
| Build | esbuild (ESM bundle for API server) |

### 2.3 API Contract

The OpenAPI spec lives in `lib/api-spec`. Running `pnpm --filter @workspace/api-spec run codegen` generates:
- `lib/api-client-react` — typed React Query hooks used by the mobile app
- `lib/api-zod` — Zod schemas for request/response validation

All API route handlers use `validateAndRespond()` which validates the outgoing response against the relevant Zod schema at runtime before sending — catching schema drift between AI output and the client contract.

---

## 3. Authentication & Onboarding

### 3.1 Registration (`POST /api/auth/register`)

Multi-step onboarding flow in `app/(auth)/register.tsx` collects:

| Field | Purpose |
|---|---|
| `email` / `password` | Account credentials |
| `name` | Display name |
| `ckd_stage` (1–5) | Drives threshold defaults and AI context |
| `weight_kg` | Used for protein threshold calculation |
| `gender` | Included in AI context |
| `dialysis_type` | `hemodialysis`, `peritoneal`, or none |
| `preferred_cuisines` | Array of cuisine preferences for meal planning |

**On registration**, the server auto-provisions NKF/KDOQI-compliant default nutrient thresholds:

| Nutrient | Stage 1–3 | Stage 4 | Stage 5 (no dialysis) | Dialysis |
|---|---|---|---|---|
| Protein | 0.7 g/kg | 0.6 g/kg | 0.575 g/kg | 1.1 g/kg |
| Potassium | 3000 mg | 2500 mg | 2500 mg | 2500 mg |
| Sodium | 2300 mg | 2300 mg | 2300 mg | 2300 mg |
| Phosphorus | 900 mg | 900 mg | 900 mg | 900 mg |

Returns a signed JWT on success.

### 3.2 Login (`POST /api/auth/login`)

Accepts `email` + `password`, returns JWT. The token is stored securely on-device via `expo-secure-store` (polyfilled to `localStorage` on web) and automatically attached as a `Bearer` header to all authenticated API calls via `setAuthTokenGetter`.

### 3.3 Auth Guard

`app/_layout.tsx` uses `useSegments` + `router.replace` to enforce the auth flow: unauthenticated users are redirected to `/(auth)/login`; authenticated users land in the 5-tab `(tabs)` layout. The `AuthContext` provides `login`, `register`, and `logout` actions.

---

## 4. Home Screen (Dashboard)

**Route:** `app/(tabs)/index.tsx`

### 4.1 Nutrient Rings

Four animated circular `NutrientRing` progress rings displayed in a 2×2 grid, each showing today's intake vs. the user's personalized daily limit:

| Ring | Nutrient | Default Limit |
|---|---|---|
| Potassium | `total_potassium_mg` | 2500 mg |
| Sodium | `total_sodium_mg` | 2300 mg |
| Phosphorus | `total_phosphorus_mg` | 900 mg |
| Protein | `total_protein_g` | Calculated (weight × stage rate) |

Data is fetched live from `GET /api/logs/daily` (today's date) and `GET /api/preferences`. Personalized thresholds from preferences override the defaults. Rings animate on load and update in real time as foods are logged.

### 4.2 Quick Actions

Shortcut buttons navigate directly to:
- Food Checker
- Log Food (opens Log tab with Add Food sheet)
- Meal Plan

### 4.3 Header

Displays the user's first name, current day/date, and a logout button. A warning banner appears when any nutrient reaches ≥80% of its daily threshold.

### 4.4 Data Freshness

Logs query uses `staleTime: 30_000` ms; preferences use `staleTime: 60_000` ms. Pull-to-refresh is available.

---

## 5. Food Checker

**Route:** `app/(tabs)/food.tsx`  
**API:** `POST /api/food/check`, `POST /api/food/restaurant-check`

The Food Checker is the core feature of the app. It provides instant, personalized safety ratings for any food a user considers eating.

### 5.1 Mode Toggle

A segmented control switches between two modes:
- **Food** — check any generic food or ingredient
- **Restaurant** — check a specific restaurant menu item

### 5.2 Food Mode

- Free-text search input for any food name
- Clear (✕) button when text is present
- Servings stepper: increments of 0.5, minimum 0.5, no maximum
- Voice mic button (powered by OpenAI Whisper) — tap to record, tap again to stop; audio transcribed and food name auto-populated + check triggered automatically
- Recent searches persisted in `AsyncStorage` (key `@food_recents`, up to 10 entries, de-duplicated case-insensitively)
- Suggestion chips: quick-tap to check common CKD-relevant foods (Apple, Chicken, White Rice, Banana, Spinach, Salmon, Egg White, Potato, Avocado)

### 5.3 Restaurant Mode

- Dual input: restaurant name + menu item
- Clear (✕) buttons per field
- "Check Menu Item" button (disabled until both fields have content)
- Pre-populated example suggestions: Chick-fil-A, McDonald's, Subway, Panera Bread, Chipotle (with specific menu items)
- AI uses GPT-4o to estimate nutritional data for the specific menu item at that specific restaurant
- 10-second timeout; returns 500 on timeout (no silent fallback)
- When rating is Yellow or Red, a second AI call generates the best kidney-friendly alternative from the same restaurant (`best_alternative` field)

### 5.4 Safety Rating System

| Rating | Meaning |
|---|---|
| 🟢 Green | Safe — low in all restricted nutrients |
| 🟡 Yellow | Caution — moderate levels; watch portion size |
| 🔴 Red | Avoid — high in one or more restricted nutrients |

### 5.5 Personalization Logic (authenticated users)

1. **Exclusion check** — if the food name matches anything in the user's personal exclusion list, it is immediately rated Red and no further checks are performed.
2. **Local database lookup** — checks the curated `FOOD_DATABASE` for the food. If found, base nutrients are scaled proportionally to the requested serving count. The database entry's `serving_label` (e.g., "1 cup cooked") is included in the result.
3. **AI fallback** — if the food is not in the local database, GPT-4o generates nutritional estimates with a full user AI context prompt (CKD stage, weight, dialysis type, comorbidities, thresholds, today's running totals). The AI also returns a `serving_label` and `portion_guidance`.
4. **Maker-Checker validation** — the projected daily total (today's running intake + this food's nutrients) is checked against each threshold:
   - Projected > 100% of any limit → overrides to Red + warning message
   - Projected > 80% of any limit → escalates to Yellow (or keeps Red) + warning message
5. **Audit log** — every check writes the AI's raw rating vs. the checker's final rating to `audit_logs`.

### 5.6 Unauthenticated Mode

Food checks work without login using the local food database and generic (non-personalized) reference thresholds. AI fallback is disabled for unauthenticated users. Restaurant checks use a generic CKD Stage 3 / 70 kg baseline context.

### 5.7 FoodResultCard Component

`components/FoodResultCard.tsx` renders the check result:
- Large color-coded rating badge (Green / Yellow / Red)
- Food name and serving label (e.g., "1 cup cooked")
- Serving count used
- Full nutrient breakdown: Calories, Protein, Potassium, Sodium, Phosphorus, Fluid
- Portion guidance and plain-language explanation
- Personalized warnings (threshold proximity alerts)
- Best alternative card (restaurant mode only, when Yellow/Red)
- **"Log This Food" button** — routes to `/(tabs)/log` with all nutrient values, serving count, and serving label pre-filled as route params
- Dismiss button

### 5.8 Loading State

Animated skeleton shimmer (three pulsing blocks) shown during API calls. Restaurant mode shows an additional "Checking restaurant nutritional data…" indicator.

### 5.9 Haptic Feedback

- Green result → `NotificationFeedbackType.Success`
- Yellow result → `NotificationFeedbackType.Warning`
- Red result → `NotificationFeedbackType.Error`
- Voice transcription success → `NotificationFeedbackType.Success`

---

## 6. Meal Planner

**Route:** `app/(tabs)/meals.tsx`  
**API:** `GET/POST /api/meals`, `POST /api/meals/:id/swap`, `POST /api/meals/:id/regenerate`, `POST /api/meals/preference`, `GET /api/meals/favorites`, `GET/POST /api/shopping`

### 6.1 Tabs

| Tab | Content |
|---|---|
| Plan | AI-generated daily/weekly meal cards |
| Favorites | Meals the user has liked |
| Shopping | Auto-generated shopping list from the current plan |

### 6.2 Weekly Calendar Strip

A horizontally scrollable day strip spanning yesterday through 5 days ahead (7 total days). Tapping a date loads that date's meal plan. Today is highlighted with a distinct style.

### 6.3 Meal Plan Generation (`GET /api/meals?generate=true&date=YYYY-MM-DD`)

- Generates all four meal types (Breakfast, Lunch, Dinner, Snack) for the selected date
- Meals are generated sequentially per meal type to maximise AI quality
- Full user AI context injected: CKD stage, dialysis type, weight, cuisine preferences, comorbidities, nutrient thresholds
- Each generated meal passes through `makerCheckerMeal` before being persisted:
  - Potassium >40% of daily limit in one meal → flagged
  - Sodium >50% of daily limit in one meal → flagged
  - Phosphorus >40% of daily limit in one meal → flagged
  - Protein >40% of daily limit in one meal → flagged
- Meals stored in the `meals` table and returned; subsequent `GET /api/meals?date=` reads from DB (no re-generation)

### 6.4 Meal Data Model

Each meal record contains:
- `meal_name`, `meal_type`, `cuisine_type`
- `calories`, `protein_g`, `potassium_mg`, `sodium_mg`, `phosphorus_mg`, `fluid_ml`
- `ingredients` — array of `{ name, quantity, unit }`
- `recipe_steps` — ordered array of instruction strings
- `plan_date`, `user_id`, `created_at`

### 6.5 Meal Card (`MealCard` component)

Each card displays:
- Meal type badge (color-coded: Breakfast=amber, Lunch=green, Dinner=indigo, Snack=pink) with icon
- Heart (♥) icon if the meal has been liked by the user
- Nutrient chips: K, Na, P, Prot (color-coded)
- Calorie count
- Regenerate button (↻) — immediately regenerates this meal type
- Swap button — opens Swap Modal
- "View Recipe →" — opens Recipe Detail Modal

### 6.6 Recipe Detail Modal

Full-screen slide-up `pageSheet` modal:
- Drag handle
- Meal name and close button
- **Like (♥) / Dislike (👎) buttons** — records preference via `POST /api/meals/preference`; liked meals appear in Favorites
- Nutrient grid: Calories, Protein, Potassium, Sodium, Phosphorus, Fluid
- Full ingredients list (name + quantity + unit per row)
- Numbered recipe steps
- **Recipe Q&A panel** (collapsible, see §6.7)

### 6.7 Recipe Q&A (`POST /api/recipe/qa`)

Interactive AI chat embedded within the Recipe Detail Modal. Users can ask about:
- Ingredient substitutions
- Portion adjustments
- Preparation and cooking tips
- CKD-specific guidance about the recipe

The `makerCheckerRecipeQA` layer scans every AI answer for ingredients matching the user's food exclusion list. If a match is found:
- A dietary review warning is appended to the answer
- The interaction is audit-logged with action `"flagged"`

Voice input is supported for Q&A questions via the same `useVoiceInput` hook.

Conversation history for the session is kept in component state (messages visible while modal is open). Q&A interactions are stored in `recipe_qa_logs`.

### 6.8 Swap Modal (`POST /api/meals/:meal_id/swap`)

Opens as a slide-up sheet with two options:
1. **Generate New Alternative** — calls the AI for a fresh meal of the same type; deletes and replaces the existing meal
2. **Pick from Favorites** — lists liked meals of the same meal type; selecting one swaps the current meal for the favorite

### 6.9 Regenerate (`POST /api/meals/:meal_id/regenerate`)

The ↻ button on a meal card triggers a new AI generation for the same meal type on the same date. The old meal is deleted and the new meal is returned. The meal list view refreshes automatically.

### 6.10 Favorites (`GET /api/meals/favorites`)

The server queries `meal_preference_logs` joined with `meals`, de-duplicates by meal ID (keeping the most recent preference), and returns only meals where the latest preference is `liked: true`.

The Favorites tab lists these meals. From Favorites, a user can also open the Recipe Detail Modal.

### 6.11 Shopping List

**API:** `GET /api/shopping?date=YYYY-MM-DD`, `POST /api/shopping`

- Auto-generated from all ingredients across the selected day's meal plan
- Items are categorized: Produce, Proteins, Grains, Dairy, Pantry, Beverages, Manual, Other
- Users can add custom items with a name, quantity, unit, and category
- Items can be checked off / unchecked while shopping
- The Shopping tab shows items grouped by category with a completion progress indicator
- Stored in `shopping_lists` table with JSONB `items` array

---

## 7. Diet Logger

**Route:** `app/(tabs)/log.tsx`  
**API:** `GET /api/logs/daily`, `POST /api/logs/daily`, `DELETE /api/logs/daily/food/:id`

### 7.1 Daily Summary View

- Header showing today's date and total calories consumed
- Four `NutrientBar` progress bars: Potassium, Sodium, Phosphorus, Protein — showing `current / max` with percentage
- Color coding: green (<60%), yellow (60–80%), orange (80–100%), red (>100%)
- Warning banner when any nutrient reaches ≥80% of its daily limit
- Logged food list grouped by meal type (Breakfast / Lunch / Dinner / Snack)
- Each entry shows: food name, serving label, serving count, and a compact nutrient breakdown
- Swipe-to-delete or delete button removes the entry and immediately subtracts nutrients from daily totals

### 7.2 Add Food Sheet

Opened via:
- "Log Food" quick action on Home screen
- "Add Food" button on the Log screen
- **"Log This Food" button in FoodResultCard** — pre-fills all fields automatically

Pre-fill route params (when coming from Food Checker):
- `prefill_food` — food name
- `prefill_servings` — serving count
- `prefill_serving_label` — serving label (e.g., "1 cup cooked")
- `prefill_cal`, `prefill_k`, `prefill_na`, `prefill_p`, `prefill_protein`, `prefill_fluid` — nutrient values

Manual form fields:
- Food name
- Meal type (Breakfast / Lunch / Dinner / Snack)
- Servings
- Calories, Potassium (mg), Sodium (mg), Phosphorus (mg), Protein (g), Fluid (ml)

### 7.3 Voice Logging

Tapping the voice mic button opens the recorder. The user speaks a natural-language phrase (e.g., "I had two servings of grilled chicken for lunch"). The phrase is transcribed via Whisper and the server parses it into a structured log entry.

### 7.4 Serving Label

The logger stores a human-readable `serving_label` alongside each food entry. On fetch (`GET /api/logs/daily`), if a logged food has no stored label, the server looks it up from the local food database by name, ensuring older entries show a label where possible.

### 7.5 Nutrient Auto-Resolution

When logging a food by name only (without explicit nutrient values), the server looks up the food in the local `FOOD_DATABASE` and automatically scales all nutrients to the requested serving count via `scaleNutrients()`.

### 7.6 Accumulation Logic

Daily log totals accumulate via upsert: `POST /api/logs/daily` adds to the existing `daily_logs` row for that date. Deleting a food entry subtracts its nutrients using:

```sql
GREATEST(0, COALESCE(total_potassium_mg, 0) - COALESCE(food.potassium_mg, 0))
```

This prevents totals from going negative.

### 7.7 Threshold Warnings

After every `POST /api/logs/daily`, the response includes a `warnings` array for any nutrient at ≥80% of the user's daily limit (e.g., `"Potassium at 84% of daily limit"`).

---

## 8. Lab Tracker

**Route:** `app/(tabs)/labs.tsx`  
**API:** `POST /api/labs/upload`, `GET /api/labs/trends`, `GET /api/labs/interpretation`, `DELETE /api/labs/:id`

### 8.1 Lab Upload — OCR (`POST /api/labs/upload` with image file)

- Accepts: JPEG, PNG, WebP, HEIC images (up to 10 MB)
- Image is base64-encoded and sent to GPT-4o (vision) which extracts:
  - Lab test name (standardised to lowercase: `potassium`, `creatinine`, `gfr`, etc.)
  - Numeric value
  - Unit (e.g., `mmol/L`, `mg/dL`, `mL/min/1.73m²`)
  - Reference range from the printed report
  - Lab date from the report header (falls back to today if not found)
  - Per-entry confidence level
- Returns `ocr_status`: `success`, `low_confidence`, or `failed`
- `low_confidence` → UI warning to verify values
- `failed` / no extractable entries → 422 with message to use manual entry

### 8.2 Lab Entry — Manual

Same `POST /api/labs/upload` endpoint with JSON body (no file). Required fields:
- `lab_date` (YYYY-MM-DD)
- `lab_type` (e.g., `potassium`)
- `value` (positive number)

Optional: `unit`, `reference_range`.

### 8.3 Supported Lab Types & Reference Ranges

| Lab | Normal Range | Unit |
|---|---|---|
| Potassium | 3.5–5.0 | mmol/L |
| Sodium | 136–145 | mmol/L |
| Creatinine | 0.6–1.2 | mg/dL |
| Phosphorus | 2.5–4.5 | mg/dL |
| Albumin | 3.5–5.0 | g/dL |
| Hemoglobin | 12.0–17.5 | g/dL |
| BUN | 7–20 | mg/dL |
| Calcium | 8.5–10.2 | mg/dL |
| GFR | 60–120 | mL/min/1.73m² |

### 8.4 Alert Levels

| Level | Condition |
|---|---|
| `normal` | Value within reference range |
| `warning` | Outside range but within 20% of bounds |
| `critical` | More than 20% outside bounds |

### 8.5 Trend Analysis

For each lab type, the server computes a trend across all stored values:
- `increasing` — latest >5% above previous
- `decreasing` — latest >5% below previous
- `stable` — delta within ±5%

Stored in JSONB (`trend_analysis` column) and returned in `GET /api/labs/trends`.

### 8.6 Automatic Threshold Adjustment Suggestions

When a lab result is `warning` or `critical`, the server suggests a dietary intake reduction for mapped nutrients:

| Lab | Mapped Nutrient | Warning | Critical |
|---|---|---|---|
| Potassium | `potassium_mg_max` | –10% | –20% |
| Sodium | `sodium_mg_max` | –10% | –20% |
| Phosphorus | `phosphorus_mg_max` | –10% | –20% |

- Rounded to nearest 50 mg
- Clamped within a safe dietary range (per-nutrient min/max)
- Returned as `threshold_suggestion` / `threshold_suggestions` in the response
- **Not auto-applied** — the UI shows the suggestion and the user must confirm

### 8.7 AI Interpretation (`GET /api/labs/interpretation?lab_type=X`)

GPT-4o generates a plain-language explanation of the user's most recent result for a given lab type, including:
- What the value means in the context of CKD
- The observed trend over the last 5 measurements
- General guidance (not medical advice)

### 8.8 Lab Deletion (`DELETE /api/labs/:lab_report_id`)

Users can delete individual lab entries. Server validates ownership before deletion.

### 8.9 Labs Screen (Mobile)

- Camera / gallery picker to upload a lab photo
- Manual entry form as an alternative
- List view of all lab types with most recent value + unit
- Per-type sparkline trend charts with historical data points
- Alert level color coding per entry
- Trend badge (Increasing ↑ / Decreasing ↓ / Stable →)
- "Interpret with AI" button per lab type — fetches and displays the GPT-4o interpretation

---

## 9. Preferences & Personalization

**API:** `GET /api/preferences`, `POST /api/preferences`, `POST /api/preferences/thresholds`, `POST /api/preferences/exclusions`, `POST /api/preferences/comorbidities`

### 9.1 Returned by `GET /api/preferences`

- User profile (name, CKD stage, weight, dialysis type)
- Diet preferences (diet type, fluid limit, cuisine preferences)
- Nutrient thresholds (potassium, sodium, protein, phosphorus)
- Food exclusions list
- Comorbidities list

### 9.2 Nutrient Thresholds (`POST /api/preferences/thresholds`)

Users or lab auto-suggestion confirmation can update:
- `potassium_mg_max`
- `sodium_mg_max`
- `protein_g_max`
- `phosphorus_mg_max`

These values are used throughout: home rings, food checker projections, log warnings, and meal validation.

### 9.3 Food Exclusions (`POST /api/preferences/exclusions`)

Adds a food to the user's personal exclusion list. Any food check (regular or restaurant) that matches an exclusion is immediately rated Red. The exclusion list is also scanned in Recipe Q&A answers and AI insights.

### 9.4 Comorbidities (`POST /api/preferences/comorbidities`)

Linked health conditions (e.g., diabetes, hypertension, heart disease) stored and injected into the AI context to influence food, meal, and restaurant recommendations.

---

## 10. AI Infrastructure

### 10.1 Models Used

| Task | Model |
|---|---|
| Food safety check (unknown foods) | GPT-4o |
| Restaurant item nutritional estimate | GPT-4o |
| Restaurant alternative suggestion | GPT-4o |
| Meal plan generation | GPT-4o |
| Recipe Q&A | GPT-4o |
| Lab result OCR + value extraction | GPT-4o (vision) |
| Lab trend interpretation | GPT-4o |
| AI insights generation | GPT-4o |
| Voice transcription | OpenAI Whisper (`whisper-1`) |

### 10.2 User AI Context (`lib/userContext.ts`)

Before any personalised AI call, `getUserAIContext()` assembles a context object:
- CKD stage and dialysis type
- Weight (kg) and gender
- Comorbidities list
- Personalized nutrient thresholds
- Today's running intake totals (when relevant for food checks)
- Cuisine preferences (for meal generation)
- Food exclusions list

This context is injected into every relevant system prompt to ensure AI responses are clinically calibrated to the individual user.

### 10.3 Maker-Checker Safety Layer (`lib/makerChecker.ts`)

Every AI output passes through a validation step before being shown:

| Checker Function | Input | What It Validates |
|---|---|---|
| `makerCheckerFoodCheck` | AI food rating + nutrients | Projected daily totals vs. thresholds; exclusion list |
| `makerCheckerMeal` | AI-generated meal | Per-meal share of daily nutrient limits |
| `makerCheckerRecipeQA` | AI Q&A answer | Answer text for exclusion list mentions |
| `makerCheckerInsights` | AI health observations | Observation text for exclusion list mentions |

The checker can take three actions:
- **`displayed`** — pass through unchanged
- **`adjusted`** — add warnings and/or escalate safety rating
- **`flagged`** — mark `review_needed: true`; may append a dietary caution note to the text

Every decision (maker raw output + checker final output + action) is written to `audit_logs`.

### 10.4 Response Validation (`lib/responseValidation.ts`)

All route handlers use `validateAndRespond(req, res, Schema, data, statusCode?)`. This validates the outgoing response body against the Zod schema before sending. Invalid shapes are logged and a sanitized response is returned, preventing schema drift from reaching the client silently.

---

## 11. Voice Input

**API:** `POST /api/voice/transcribe`

- Implemented via `useVoiceInput` hook in `hooks/useVoiceInput.ts`
- Device microphone is used to capture audio
- Audio is sent to the server which relays to OpenAI Whisper for transcription
- Transcribed text is returned and auto-populated into the relevant input field
- Supported surfaces:
  - Food Checker search (auto-triggers the food check on transcription success)
  - Diet Logger (natural-language food logging phrases)
  - Recipe Q&A (voice questions)

**Hook state machine:**

| State | Meaning |
|---|---|
| `idle` | Not recording |
| `listening` | Actively recording |
| `transcribing` | Audio sent, awaiting response |
| `error` | Device/browser does not support audio capture |

**Visual indicators:**
- Red mic button + "Listening… speak clearly" banner during capture
- If `state === "error"`, mic button is hidden and a text fallback hint is shown
- `isSupported` flag — mic button is only rendered when the platform supports audio

---

## 12. Database Schema

| Table | Purpose |
|---|---|
| `users` | Account credentials, CKD stage, weight, gender, dialysis type |
| `preferences` | Diet type, fluid limit, cuisine preferences |
| `nutrient_thresholds` | Per-user daily nutrient limits (potassium, sodium, protein, phosphorus) |
| `food_exclusions` | User-specific foods to always avoid |
| `comorbidities` | Linked health conditions per user |
| `daily_logs` | Accumulated daily nutrient totals per user per date |
| `logged_foods` | Individual food entries within a daily log, with serving label |
| `meals` | Generated/saved meals with full recipe data (ingredients + steps) |
| `meal_preference_logs` | Liked/disliked meal records with timestamp |
| `lab_reports` | Individual lab entries with trend analysis and alert level (JSONB) |
| `shopping_lists` | Shopping list items with category, quantity, unit, checked state |
| `ai_insights` | Stored AI-generated health observations |
| `audit_logs` | Full Maker-Checker decision trail for every AI output |
| `recipe_qa_logs` | Q&A question/answer history per meal |
| `conversations` / `messages` | AI conversation history |

---

## 13. Complete API Reference

### Auth

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/auth/register` | No | Create account, auto-provision thresholds, return JWT |
| POST | `/api/auth/login` | No | Authenticate, return JWT |

### Food

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/` | No | API info and endpoint directory |
| POST | `/api/food/check` | Optional | Check food safety; personalized when authenticated |
| POST | `/api/food/restaurant-check` | Optional | AI restaurant menu item check + best alternative |

### Meals

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/meals` | Yes | List meals for a date; `?generate=true` triggers AI generation |
| POST | `/api/meals` | Yes | Save a meal manually |
| GET | `/api/meals/favorites` | Yes | List all liked meals |
| GET | `/api/meals/:meal_id` | Yes | Get a single meal by ID |
| POST | `/api/meals/preference` | Yes | Record a like or dislike for a meal |
| POST | `/api/meals/:meal_id/swap` | Yes | Swap meal with AI alternative or a saved favorite |
| POST | `/api/meals/:meal_id/regenerate` | Yes | Regenerate a meal with a new AI suggestion |

### Diet Log

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/logs/daily` | Yes | Get daily logs; optional `?date=YYYY-MM-DD` filter |
| POST | `/api/logs/daily` | Yes | Log one or more foods; accumulates into day totals |
| DELETE | `/api/logs/daily/food/:id` | Yes | Remove a logged food and subtract its nutrients |

### Labs

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/labs/upload` | Yes | Upload lab image (OCR) or submit a manual lab entry |
| GET | `/api/labs/trends` | Yes | Get trend data grouped by lab type |
| GET | `/api/labs/interpretation` | Yes | AI plain-language explanation for a given `?lab_type=` |
| DELETE | `/api/labs/:lab_report_id` | Yes | Delete a lab entry |

### Preferences

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/preferences` | Yes | Get all preferences, thresholds, exclusions, comorbidities |
| POST | `/api/preferences` | Yes | Update diet preferences |
| POST | `/api/preferences/thresholds` | Yes | Update one or more nutrient threshold values |
| POST | `/api/preferences/exclusions` | Yes | Add a food to the exclusion list |
| POST | `/api/preferences/comorbidities` | Yes | Add a comorbidity |

### Recipe

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/recipe/qa` | Yes | Ask an AI question about a specific meal; returns checked answer |

### Shopping

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/shopping` | Yes | Get shopping list for a date |
| POST | `/api/shopping` | Yes | Create or update shopping list items |

### Voice

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/voice/transcribe` | Yes | Transcribe uploaded audio to text via Whisper |

### AI Insights

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/ai/insights` | Yes | Get AI-generated health observations for the user |

### Health

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/healthz` | No | Server health check |

---

## 14. Key Engineering Decisions & Historical Bug Fixes

### 14.1 Dynamic JWT Import (Resolved)
Originally used `await import("jsonwebtoken")` inside the food route handler. In the esbuild ESM bundle this caused silent failure (`jwt.default` was undefined), leaving `userId` null and disabling all personalization. Fixed by exporting `verifyToken()` from `middlewares/auth.ts` and using a top-level static import.

### 14.2 Field Name Mismatch in Food Checker (Resolved)
`computePersonalizedRating` read `todayTotals.potassium_mg` but the `daily_logs` table stores `total_potassium_mg`. The projected-total check always received `undefined` (treated as 0), so Red ratings were never triggered by running totals. Fixed by aligning all field name references.

### 14.3 Zod Import Path
Use `import { z } from "zod"` — not `"zod/v4"`. esbuild cannot resolve the subpath export with the current workspace setup.

### 14.4 Log Entry Deletion Prevents Negative Totals
Uses `GREATEST(0, COALESCE(total, 0) - COALESCE(food_amount, 0))` to prevent daily nutrient totals from going negative when a food entry is deleted.

### 14.5 Restaurant AI Timeout
Restaurant checks use a 10-second timeout. On timeout or AI failure, a clear 500 error is returned with a user-friendly message — no silent fallback to mock data.

### 14.6 Serving Label Backfill on Fetch
When returning logged foods via `GET /api/logs/daily`, the server looks up each food name in the local database to resolve a `serving_label` if one was not stored at log time. This ensures older entries display a readable serving label.

### 14.7 Meal Generation Per Meal Type
Meals are generated sequentially by meal type (not in one bulk prompt). This improves AI quality per meal and allows partial success — if one meal type fails, the others are still returned rather than the entire plan failing.

### 14.8 Logging Convention
Never use `console.log` in server code. Use `req.log` in route handlers (Pino request logger) and the singleton `logger` for non-request code.

---

## 15. Future Roadmap

| Feature | Status |
|---|---|
| Smarter serving size parsing — fractions/mixed numbers (e.g. "1/2 cup" → 0.5) | Proposed |
| Unit tests for serving label scaler | Proposed |
| AI food suggestions matching CKD stage and restrictions | Proposed |
| Integration tests with CI validation step | In Progress |
| Serving size label shown in food nutrient lookup preview | Pending |
| Scale saved serving label when logging multiple servings | Pending |
| Clear recent foods list | Pending |
| Quick summary on re-checking a recent food | Pending |
| Portion details when re-checking a food from the log | Pending |
| Running nutrient tally visible on the log screen | Pending |
| Full OpenAPI spec coverage for preferences endpoints | Pending |
| Response validation for meal swap and regenerate endpoints | Pending |
| Wire integration tests into CI as an automatic validation step | Pending |
| Extend integration test coverage to meals, labs, and preferences | Pending |
