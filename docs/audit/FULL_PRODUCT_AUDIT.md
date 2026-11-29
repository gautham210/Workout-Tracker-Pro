# Workout Tracker Pro — Full Product Audit

**Branch:** `codex/competitive-data-ownership`  
**Base HEAD:** `7b624803d86e237c7383f32f35c9f79e1c5ab0e9`  
**Audit Status:** Engineering overhaul complete locally across Web (`src/`), API (`api/`), Shared (`shared/`), Mobile (`mobile/`), Database proposals (`supabase/`), and Tests (`tests/`).

---

## 1. Executive Summary

Workout Tracker Pro spans a React 19 + Vite 8 web application, an Expo / React Native mobile application backed by `expo-sqlite`, Vercel serverless AI/parsing routes (`api/`), shared domain modules (`shared/`), and a Supabase PostgreSQL backend protected by Row Level Security (RLS).

Prior to this overhaul, pre-existing work on `codex/competitive-data-ownership` added CSV data portability (`shared/dataExport.js`, `shared/workoutCsvImport.js`, `src/product/DataExportPanel.jsx`, `src/product/DataImportPanel.jsx`, `src/product/exportData.js`, `src/product/importWorkouts.js`, and `supabase/proposed/20261022000000_insert_only_workout_import.sql`) gated behind `VITE_ENABLE_CSV_IMPORT === 'true'`. Across the rest of the repository, the audit uncovered high-severity authentication edge cases, missing cross-platform parity between web and mobile workout editing/syncing, SQL/RLS least-privilege gaps, fragile AI prompt/parsing paths, micro-typography and responsive layout defects in light-mode Liquid Glass styles, and 7 ESLint warnings in mobile hooks.

All in-scope code, migration proposals, styles, and regression tests have been implemented and verified locally. Live external/production probes remain `NOT VERIFIED` where no isolated remote environment or physical mobile device was available (see Section 5).

---

## 2. Architecture & Module Map

- **Web Client (`src/`)**
  - Entry & Routing: `src/App.jsx` with lazy-loaded route components, `<ErrorBoundary>`, and `<AppShell>` navigation (`src/product/AppShell.jsx`, `src/product/Dock.jsx`).
  - Auth & Offline Sync: `src/lib/supabase.js`, `src/lib/api.js`, `src/context/AuthContext.jsx`, `src/product/pendingSync.js`, `src/product/NetworkToast.jsx`.
  - Training & Analytics: `src/product/trainingData.js`, `src/product/analytics.js`, `src/product/analyticsData.js`, `src/product/useExerciseCatalog.js`, `src/product/useChatThread.js`, `src/product/useDictation.js`.
  - Feature Experiences: `WorkoutExperience.jsx`, `LoginExperience.jsx`, `HistoryExperience.jsx`, `LibraryExperience.jsx`, `CoachExperience.jsx`, `NutritionistExperience.jsx`, `ImportExperience.jsx`, `NutritionExperience.jsx`, `BodyMetricsExperience.jsx`, `ProgressExperience.jsx`, `InsightsExperience.jsx`, `AthleteSpaceExperience.jsx`, `ProfileExperience.jsx`, `DataExportPanel.jsx`, `DataImportPanel.jsx`.
- **Shared Core (`shared/`)**
  - `shared/exerciseCatalog.js` (+ `.d.ts`)
  - `shared/exerciseScenes.js` (+ `.d.ts`)
  - `shared/dataExport.js`
  - `shared/workoutCsvImport.js` (+ `.d.ts`)
- **Serverless APIs (`api/`)**
  - `api/_auth.js` (`SERVER_AUTH_OPTIONS`), `api/_validation.js`, `api/_athlete-context.js`
  - `api/ai-chat.js`, `api/parse-workout.js`, `api/parse-food.js`
- **Mobile Client (`mobile/`)**
  - Storage & Sync: `mobile/lib/supabase.ts`, `mobile/lib/db.ts` (`withWriteLock`, `pullRemoteSessions`, `deleteFinishedSession`, batched `getPreviousPerformance`), `mobile/lib/sync.ts`, `mobile/lib/workouts.ts`, `mobile/lib/AuthContext.tsx`, `mobile/lib/metrics.ts`, `mobile/lib/api.ts`, `mobile/lib/analyticsHooks.ts`.
  - Screens & UI: `mobile/app/_layout.tsx` (`RootErrorBoundary`), `sign-in.tsx`, `workout.tsx`, `active-workout.tsx`, `session/[id].tsx`, `settings.tsx`, `history.tsx`, `nutrition.tsx`, `body-metrics.tsx`, and components (`PlanChat.tsx`, `ExerciseCatalogBrowser.tsx`, `ExerciseVisual.tsx`, `MealReviewSheet.tsx`, `MetricSkeleton.tsx`, `WorkoutTimer.tsx`, `SetRow.tsx`).
- **Database (`supabase/`)**
  - `supabase/migrations/` (10 canonical migrations)
  - `supabase/pending/20260923000000_least_privilege_hardening.sql`
  - `supabase/proposed/20261022000000_insert_only_workout_import.sql`
  - `supabase/proposed/20261127000000_schema_and_metrics_hardening.sql`

---

## 3. Feature Inventory & Audit Findings

| Area | Audited Findings | Resolution Implemented |
|---|---|---|
| **Authentication & Session Safety** | Non-network `getSession` errors could bypass auth checks; URL session detection / `PASSWORD_RECOVERY` handling needed tightening; logout could leave stale caches or drop active drafts; mobile `SecureStore` chunked writes were non-atomic and sign-out did not clear SQLite DB consistently. | Fixed `src/lib/supabase.js`, `src/context/AuthContext.jsx` (`keepDraft` on `clearUserLocalCaches`), `LoginExperience.jsx`, `ProfileExperience.jsx` (active-draft logout confirmation); implemented atomic chunked `SecureStore` writes and `Promise.all` reads in `mobile/lib/supabase.ts`, and `clearLocalDb` on every sign-out in `mobile/lib/AuthContext.tsx`. |
| **Offline-First Workout Tracking & Sync** | Corrupt/partial local queue reads could halt sync; auth expiry treated as permanent error or lost retry state; web `HoldButton` had tap bugs; mobile missing `notes`/`title`/`split` persistence, session Repeat/Delete, and unfinished draft prompt; `pullRemoteSessions` lacked account scoping guard and write serialization. | Hardened `src/product/pendingSync.js` (`readQueueTolerant`, `isAuthFailure` early stop, timeout network error detection); upgraded `WorkoutExperience.jsx`, `HistoryExperience.jsx`; added `withWriteLock`, guarded `pullRemoteSessions(userId)`, `deleteFinishedSession`, and session metadata preservation across `mobile/lib/db.ts`, `sync.ts`, `active-workout.tsx`, `SetRow.tsx`, `workout.tsx`, `session/[id].tsx`. |
| **Exercise Catalog & Visual Mapping** | ASCII-only normalization broke accented exercise names; `findCatalogExercise` conflated variations without `VARIATION_MODIFIERS` guards; `inferMovementPattern` misclassified curls/flyes/extensions when combined with `incline`/`overhead`; missing `visual_key` validation. | Added Unicode-aware `normalizeExerciseName`, `VARIATION_MODIFIERS` guard, corrected `inferMovementPattern` precedence, validated `visual_key` against `MOVEMENT_PATTERNS` in `shared/exerciseCatalog.js`; aligned mobile alias search in `ExerciseCatalogBrowser.tsx`. |
| **AI Coach, Natural-Language & Food Parsing** | `asDelimitedData` missed angle-bracket escaping; AI retries lacked a shared budget and attempt 2 could overwrite usable attempt 1 prose; `parse-workout.js` consumed quota before checking 415 `Content-Type`, misparsed `"Box 1"`/`"TRX 12"`, decimal commas, and `lbs->kg`; `parse-food.js` timeout regex and control-char cleaning gaps. | Fixed `api/ai-chat.js` (`\u003c`/`\u003e` escaping, 22s shared deadline, prose preservation), `api/parse-workout.js` (415 before quota, `<workout_log>` wrapping, `0.45359237` conversion, regex fixes), `api/parse-food.js`, `api/_validation.js` (`validIsoDate`, `cleanLine`/`stripControlChars`), `api/_athlete-context.js`, `src/product/useChatThread.js` (45s timeout), `mobile/components/PlanChat.tsx` (account-change reset, starters, Stop). |
| **CSV Export & Import Portability** | `\r`-only CSV line endings failed; Strong `Set Order` (`W`/`D`/`F`) collided when working sets restarted at `1`; bidi/control chars unstripped; set notes uncapped; `ImportExperience.jsx` showed `[object Object]` and used UTC dates. | Preserved pre-existing CSV feature flag (`VITE_ENABLE_CSV_IMPORT`), fixed `\r`-only handling, `WeakMap` `orderTrack` for Strong set orders, bidi/control stripping, 500-char set note cap in `shared/workoutCsvImport.js`; fixed `[object Object]`, local dates, inline edits, and `<Sheet>` in `ImportExperience.jsx` + `mobile/app/settings.tsx`. |
| **Database Schema & RLS** | `anon` role retained table privileges across 10 tables; `FORCE ROW LEVEL SECURITY` on `public.profiles` could interfere unnecessarily; `session_exercises(exercise_id)` lacked index; 4 constraints remained `NOT VALID`; `save_athlete_metrics` left stale `profiles.age` on `birth_year` updates and inserted all-null `body_metrics_logs`. | Updated `supabase/pending/20260923000000_least_privilege_hardening.sql` (`REVOKE ALL ON TABLE ... FROM anon` on all 10 tables); created `supabase/proposed/20261127000000_schema_and_metrics_hardening.sql`. Preserved `supabase/proposed/20261022000000_insert_only_workout_import.sql`. |
| **UI, A11y, Motion & Dependencies** | Dead `Stepper.jsx`/`.css` and `@hugeicons/*`; CSP-blocked `onload` script in `index.html`; unchunked bundle; missing `@keyframes messageArrival`/`product-rise`; heading `line-height`, sub-11px micro-text, <40px targets, repeating `backdrop-filter`, mobile <16px inputs, non-focus-trapped sheets, 7 ESLint warnings in mobile. | Removed dead dependencies and inline CSP script; added `manualChunks` in `vite.config.js`; accessible focus-trapped `Sheet.jsx`; `useReducedMotion` + `AccessibilityInfo.isReduceMotionEnabled`; consolidated `:root` CSS tokens and responsive layouts; fixed all ESLint warnings and promoted 7 mobile ESLint rules to `'error'`. |

---

## 4. Verification Summary

Locally verified tools & suites:
- Embedded PostgreSQL (`PGlite`) replay of all 10 canonical migrations twice (`idempotency`), plus `supabase/pending/20260923000000_least_privilege_hardening.sql`, `supabase/proposed/20261022000000_insert_only_workout_import.sql`, `supabase/proposed/20261127000000_schema_and_metrics_hardening.sql`, and cross-user RLS isolation SQL (`tests/migrations-and-rls-pglite.test.js`, `tests/sql/rls-cross-user.sql`, `tests/migrations-repeatable.test.js`).
- Unit, integration, and Vitest UI regression suites (`npm test`), ESLint (`npm run lint`), mobile TypeScript check (`npm run typecheck:mobile`), Vite production bundle (`npm run build`), Expo Android Metro bundle (`npx expo export --platform android`), and production dependency audit (`npm audit --omit=dev --audit-level=low`).

---

## 5. Explicitly NOT VERIFIED Scope

The following items are **NOT VERIFIED** in this local audit and remain gating prerequisites before remote production rollout:
1. **Live Remote Supabase RLS Probe:** `tests/rls-cross-user.test.js` remote probe skipped because no isolated disposable remote Supabase credentials were supplied (production DB writes are prohibited).
2. **Live Vercel AI Endpoints:** `/api/ai-chat`, `/api/parse-workout`, and `/api/parse-food` were not called against live NVIDIA NIM / OpenAI keys or deployed Vercel runtime; covered via unit/handler tests and mocks.
3. **Physical Mobile Device E2E & Process-Kill Restart:** Native iOS/Android runtime, background OS process termination, and native SQLite persistence across OS restarts were not run on physical/emulator devices (verified via `tsc --noEmit`, ESLint, `node:sqlite` sync tests, and Android Hermes/Metro export).
4. **Live Browser Rendering & CSV Import Submission (`VITE_ENABLE_CSV_IMPORT=true`):** Post-edit headless/interactive browser clicks and remote RPC import execution were not run against a live Supabase instance; staging verification is required after applying proposed migrations.
