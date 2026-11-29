# Post-Overhaul Independent Engineering Verification Report

**Repository:** `Workout Tracker Pro` (`c:\dev\Workout Tracker Pro`)
**Branch:** `codex/competitive-data-ownership`
**HEAD Commit:** `7b624803d86e237c7383f32f35c9f79e1c5ab0e9`
**Verification Outcome:** **READY FOR ISOLATED STAGING — Not ready for unattended production**

> [!IMPORTANT]
> Remote Supabase migrations were not applied and remote production configuration (`egefeiuyktelihsbbzyt`) was untouched. Every claim in this report distinguishes directly verified local execution from checks that remain unverified against live staging/production environments. See [`FINAL_ENGINEERING_FIXES.md`](FINAL_ENGINEERING_FIXES.md) for the subsequent engineering pass repairs.

---

## 1. Files Reviewed & Workspace Inventory

### Git Diff Summary
- **Tracked diff (`git diff --stat`):** `93 files changed, 9736 insertions(+), 3180 deletions(-)` (`91` modified `M`, `2` deleted `D`: `src/product/react-bits/Stepper.css` (`159` lines deleted) and `src/product/react-bits/Stepper.jsx` (`253` lines deleted)).
- **Untracked files (`35` paths `??`):** `22` pre-existing user CSV portability files preserved intact + `13` overhaul/verification additions (`docs/audit/*`, `docs/release/FINAL_RELEASE_READINESS.md`, `src/product/Sheet.jsx`, `src/product/useDictation.js`, `supabase/proposed/20261127000000_schema_and_metrics_hardening.sql`, and 3 new test files).
- **Canonical migrations (`supabase/migrations/`):** **0 modified files** across all 10 canonical migrations.

### Tracked Changes Breakdown (`93` entries)

| Area | Count | Files & Reason for Change |
| :--- | :--- | :--- |
| Root, Build & Tooling | 5 M | `.env.example` (added `VITE_ENABLE_CSV_IMPORT=false`), `eslint.config.js` (promoted 7 mobile lint rules to errors), `index.html` (removed inline `onload` CSP workaround and updated light `#f8fafc` theme-color), `package.json` & `package-lock.json` (removed `@hugeicons/*`, added `fflate` and `@electric-sql/pglite`), `vite.config.js` (added `manualChunks` splitting `vendor-react`, `vendor-supabase`, `vendor-motion`, `vendor-icons`). |
| Serverless API | 6 M | `api/_athlete-context.js`, `api/_auth.js`, `api/_validation.js`, `api/ai-chat.js`, `api/parse-food.js`, `api/parse-workout.js` (auth/rate-limit/validation hardening, prompt injection boundaries, shared provider constants, decimal-comma regex and deadline fixes). |
| Shared Logic | 1 M | `shared/exerciseCatalog.js` (canonical exercise catalog alignment and matching). |
| Documentation (Tracked) | 4 M | `README.md`, `docs/product/FEATURE_INVENTORY.md`, `docs/product/IMPLEMENTATION_ROADMAP.md`, `docs/product/REGRESSION_BASELINE.md` (existing user CSV portability documentation preserved; `README.md` updated). |
| Supabase Migrations (Pending) | 1 M | `supabase/pending/20260923000000_least_privilege_hardening.sql` (explicit `anon` revokes, keeping `profiles` unforced). |
| Web App Core, Experiences & Styles | 35 M, 2 D | `src/App.jsx`, `src/components/NetworkToast.jsx`, `src/context/AuthContext.jsx`, `src/index.css`, `src/lib/api.js`, `src/lib/supabase.js`, `src/product.css`, `src/product/{AppShell.jsx,AthleteSpaceExperience.jsx,BodyMetricsExperience.jsx,CoachExperience.jsx,ConfirmSheet.jsx,ExerciseVisual.jsx,HistoryExperience.jsx,HomeExperience.jsx,ImportExperience.jsx,InsightsExperience.jsx,LibraryExperience.jsx,LoginExperience.jsx,NutritionExperience.jsx,NutritionistExperience.jsx,ProfileExperience.jsx,ProgressExperience.jsx,WorkoutExperience.jsx,analytics.js,analyticsData.js,dataExperiences.css,pendingSync.js,trainingData.js,useChatThread.js,useExerciseCatalog.js,workoutDraft.js,workoutSync.js}`, `src/product/react-bits/{AnimatedList.css,AnimatedList.jsx,Counter.jsx,Dock.css,Dock.jsx,GlassSurface.css,GlassSurface.jsx,PromptBar.jsx}`; deleted unused `src/product/react-bits/{Stepper.css,Stepper.jsx}`. |
| Mobile App (`mobile/`) | 27 M | `mobile/app.json`, `mobile/package-lock.json`, `mobile/app/{_layout.tsx,active-workout.tsx,body-metrics.tsx,settings.tsx}`, `mobile/app/(auth)/sign-in.tsx`, `mobile/app/(tabs)/{history.tsx,nutrition.tsx,workout.tsx}`, `mobile/app/session/[id].tsx`, `mobile/components/{ExerciseCatalogBrowser.tsx,ExerciseVisual.tsx,MealReviewSheet.tsx,MetricSkeleton.tsx,PlanChat.tsx,SetRow.tsx,WorkoutTimer.tsx}`, `mobile/lib/{AuthContext.tsx,analyticsHooks.ts,api.ts,db.ts,metrics.ts,supabase.ts,sync.ts,workouts.ts}`. |
| Existing Tracked Tests | 6 M | `tests/exercise-catalog.test.js`, `tests/historyPending.test.jsx`, `tests/migrations-repeatable.test.js`, `tests/mobile-sync-version.test.js`, `tests/rls-cross-user.test.js`, `tests/sql/rls-cross-user.sql`. |

### Untracked Files Breakdown (`35` paths)
- **Preserved pre-existing CSV portability files (`22`):** `docs/product/CSV_PORTABILITY_IMPLEMENTATION.md`, `docs/release/{CSV_IMPORT_ROLLOUT_RUNBOOK.md,RELEASE_NOTES_2026-10-23.md,RELEASE_REPORT_2026-10-23.md}`, `shared/{dataExport.d.ts,dataExport.js,workoutCsvImport.d.ts,workoutCsvImport.js}`, `src/product/{DataExportPanel.jsx,DataImportPanel.jsx,dataImport.css,exportData.js,importWorkouts.js}`, `supabase/proposed/20261022000000_insert_only_workout_import.sql`, `tests/{data-export.test.js,dataExportPanel.test.jsx,dataImportPanel.test.jsx,import-postgres.test.js,importAthleteContext.test.jsx,workout-csv-import.test.js}`, `tests/fixtures/import/{hevy-synthetic.csv,strong-synthetic.csv}`.
- **New overhaul & verification files (`13`):** `docs/audit/{FULL_PRODUCT_AUDIT.md,IMPLEMENTATION_PLAN.md,PERFORMANCE_REPORT.md,REFACTORING_REPORT.md,SECURITY_AUDIT.md,UX_AND_MOTION_GUIDELINES.md}`, `docs/release/FINAL_RELEASE_READINESS.md`, `src/product/{Sheet.jsx,useDictation.js}`, `supabase/proposed/20261127000000_schema_and_metrics_hardening.sql`, `tests/{api-security-and-parsing.test.js,migrations-and-rls-pglite.test.js,web-workout-flows.test.jsx}`.

---

## 2. Defects Discovered & Fixed During Independent Review

The independent review uncovered real regressions, race conditions, data-loss bugs, SQL edge cases, and documentation inaccuracies left behind by the initial overhaul pass. Each was repaired and verified with regression tests:

1. **Workout parser comma-list corruption & missing shared timeout (`api/parse-workout.js`)**
   - **Defect:** The decimal-comma regex `/(\d),(\d)/g` turned comma-separated weight/rep lists (e.g. `"60,65,70"`) into `"60.65 70"`. Provider calls also duplicated model/URL config and lacked a shared multi-attempt deadline.
   - **Fix:** Narrowed normalization to unit-lookahead `/(\d+),(\d+)(?=\s*(?:kgs?|lbs?|[xX×*])(?:\b|\d))/gi`, imported shared `NVIDIA_BASE_URL` and `NVIDIA_TEXT_MODEL` from `./ai-chat.js`, and enforced a shared `deadline` capped at `min(22_000, PROVIDER_TIMEOUT_MS * 2)`.
   - **Verified:** Covered by `tests/api-security-and-parsing.test.js` (`npm run test:logic` + `npm run lint`).

2. **Destructive "Repeat Session" draft overwrite & full-page reload (`src/product/HistoryExperience.jsx`)**
   - **Defect:** `repeatSession` called `clearDraft`, applied the repeated workout, and forced `window.location.assign('/workout')`, silently wiping any active/logged workout draft and breaking SPA state.
   - **Fix:** Switched `repeatSession` to `useDraftHandoff()` (`request(...)` + rendered `{dialog}`), prompting before discarding an existing draft and navigating smoothly.
   - **Verified:** Covered by `tests/historyPending.test.jsx` (`8/8` passed) and `npm run build`.

3. **Auth sign-out cache/draft handling gaps (`src/context/AuthContext.jsx`, `src/lib/api.js`, `src/product/ProfileExperience.jsx`)**
   - **Defect:** Involuntary `SIGNED_OUT` token drops could threaten active drafts; `invalidateSessionCache(previousId || undefined)` was missing on sign-out; `wtp_coach_v1_${userId}` and `wtp_nutritionist_v1_${userId}` were absent from `clearUserLocalCaches`; `ProfileExperience.jsx` checked completed sets rather than active running workouts on logout.
   - **Fix:** Added `invalidateSessionCache(previousId || undefined)` in `applySignedOut`, retained active drafts across involuntary `SIGNED_OUT` (`applySignedOut({ keepDraft: true })`) while preserving draft clearing on deliberate logout, added both AI chat cache keys to `clearUserLocalCaches`, and switched `requestLogout` to `draftNeedsConfirm(user.id)`.
   - **Verified:** Covered by real-import tests in `tests/web-workout-flows.test.jsx` (`vi.importActual('../src/lib/api')`).

4. **Train dock active-workout indicator staleness & double-submit races (`src/product/workoutDraft.js`, `src/product/AppShell.jsx`, `src/product/WorkoutExperience.jsx`, `src/product/NutritionExperience.jsx`)**
   - **Defect:** `AppShell.jsx` missed same-tab draft transitions because `storage` events only fire across tabs. Rapid double-clicks on finish/save could trigger duplicate saves/UUIDs, and `recentSessions` wasn't refreshed after online `finishWorkout`.
   - **Fix:** Dispatched `'wtp:draft-changed'` from `writeDraft`/`clearDraft` when mutating `globalThis.localStorage` and subscribed in `AppShell.jsx`; added synchronous `useRef` guards (`finishingRef` in `WorkoutExperience.jsx`, `savingRef` in `NutritionExperience.jsx`); refreshed `recentSessions` on online completion.
   - **Verified:** Covered by `tests/web-workout-flows.test.jsx` and `npm run build`.

5. **Mobile SQLite locking gaps, zero-rep `22023` outbox poisoning & deleted workout resurrection (`mobile/lib/db.ts`, `mobile/lib/sync.ts`, `mobile/lib/workouts.ts`, `mobile/app/active-workout.tsx`, `mobile/app/session/[id].tsx`, `mobile/app/settings.tsx`)**
   - **Defect A (Locking):** Several write transactions (`initDb`, `createSessionFromPlan`, `discardSession`, `doFlush`/`onAddSet`/`onRemoveSet`/`removeExercise`/`onAddExercise`/`commitFinish`, `confirmImport`, `runOnce` updates) were outside SQLite write serialization.
   - **Defect B (Zero-rep poisoning):** Sets marked completed with `reps < 1` or invalid values poisoned the outbox permanently with Postgres SQLSTATE `22023`.
   - **Defect C (Zombie deleted workouts):** `pullRemoteSessions` could resurrect locally deleted workouts when remote still held them before deletion synced.
   - **Fix:** Serialized all SQLite writes with non-reentrant `withWriteLock` (keeping `queueCompletedWorkout` lock-free to prevent deadlocks when called inside `withWriteLock`); cleared `completed` on `reps < 1`/invalid and filtered with `isValidCompletedSet` in `summary`, `onFinish`, and `commitFinish`; updated `deleteFinishedSession` to enqueue `delete:<id>` (`operation = 'delete_workout'`), made `pullRemoteSessions` skip `/^(?:workout|delete):/` pending IDs, filtered `getUnsyncedCount` to `operation = 'sync_workout_graph'`, wired `runOnce` in `mobile/lib/sync.ts` to execute `supabase.from('workout_sessions').delete()`, triggered `deleteFinishedSession` + `processOutbox` in `mobile/app/session/[id].tsx`, and cleaned up object formatting (`ambiguous`) in `mobile/app/settings.tsx`.
   - **Verified:** `npm run lint`, `npm run typecheck:mobile`, `tests/mobile-sync-version.test.js`, and `npx expo export --platform android`.

6. **Invalid calendar date acceptance in mobile metrics (`mobile/lib/metrics.ts`)**
   - **Defect:** Regex/string checks allowed impossible dates such as `2026-02-31`.
   - **Fix:** Added `isValidIsoDate` calendar round-trip validation inside `validateMetricsForm`.
   - **Verified:** Covered by `npm run typecheck:mobile` and logic tests.

7. **Stale `profiles.age` on direct `birth_year` updates (`supabase/proposed/20261127000000_schema_and_metrics_hardening.sql`)**
   - **Defect:** `save_athlete_metrics` cleared stale `profiles.age` for `birth_date` updates but not direct `birth_year` updates.
   - **Fix:** Added `elsif nullif(p_payload ->> 'birth_year', '') is not null` branch clearing stale `profiles.age`.
   - **Verified:** Covered by `tests/migrations-and-rls-pglite.test.js` under `@electric-sql/pglite`.

8. **Audit & readiness doc misstatements (`docs/audit/SECURITY_AUDIT.md`, `docs/release/FINAL_RELEASE_READINESS.md`)**
   - **Defect:** `SECURITY_AUDIT.md` mislisted `api_rate_limits` instead of `exercises` in `supabase/pending/20260923000000_least_privilege_hardening.sql` (whereas `api_rate_limits` was already revoked in `20260921010000_distributed_api_rate_limits.sql`), and `FINAL_RELEASE_READINESS.md` needed exact mobile `npm audit` disclosure (`6 vulnerabilities (3 moderate, 3 high)`).
   - **Fix:** Corrected both documents to match exact migration SQL and `npm audit` output.

---

## 3. Database & Migration Status

### Migration Inventory & Ordering
1. **Canonical (`supabase/migrations/`, untouched — 10 files):**
   - `03_rls_and_schema_hardening.sql`
   - `04_seed_exercises.sql`
   - `20260920000000_canonical_schema_and_sync.sql`
   - `20260921000000_harden_function_grants_and_rls.sql`
   - `20260921010000_distributed_api_rate_limits.sql`
   - `20260921020000_fix_sync_graph_uuid_children.sql`
   - `20260921030000_cascade_auth_account_cleanup.sql`
   - `20260921040000_athlete_context_nutrition_and_exercise_metadata.sql`
   - `20260921050000_repair_athlete_context_permissions.sql`
   - `20260922000000_catalog_slugs_and_metrics_integrity.sql`
2. **Pending (`supabase/pending/`, modified 1 file — unapplied remotely):**
   - `20260923000000_least_privilege_hardening.sql` (explicit `anon` revokes, keeps `profiles` unforced).
3. **Proposed (`supabase/proposed/`, untracked — unapplied remotely):**
   - `20261022000000_insert_only_workout_import.sql` (preserved pre-existing CSV portability proposal).
   - `20261127000000_schema_and_metrics_hardening.sql` (new schema/metrics hardening proposal including `save_athlete_metrics` `birth_year` fix).

### Rollback & Data Safety Considerations
- No remote migrations were executed.
- Before applying `20260923000000_least_privilege_hardening.sql`, `20261022000000_insert_only_workout_import.sql`, or `20261127000000_schema_and_metrics_hardening.sql` to staging/production, operators must confirm preflight compatibility against existing production rows (especially where `NOT VALID` constraints could otherwise leave legacy dirty rows unvalidated until `VALIDATE CONSTRAINT` runs, and rollback scripts/backups must be staged via the Supabase CLI ledger).

### PGlite vs. Real Supabase Verification Gaps
- Embedded PGlite tests (`@electric-sql/pglite`) verify local PostgreSQL syntax, RPC execution, constraints, and row-level SQL logic, **but cannot verify**:
  - PostgREST HTTP API routing, schema cache exposure, and JWT claim propagation;
  - Supabase GoTrue auth/signup/email triggers under production config;
  - Real concurrent load and dirty legacy production data (`NOT VALID` constraint behavior on pre-existing rows);
  - Live `supabase db push` migration ledger state.
- **`tests/rls-cross-user.test.js` observation:** The live DB probe skips when `SUPABASE_DB_URL` is unset (`looksDisposable` blocks `.supabase.co` targets unless `ALLOW_REMOTE_DISPOSABLE_RLS=1`). In test #3 of that suite, the URL regex `/localhost|127\.0\.0\.1|\/pg\/(meta|postgres|utils)|supabase\.co$/i` would also reject a direct `postgresql://...supabase.co:5432/postgres` URI ending in `/postgres` (minor test harness quirk).

---

## 4. Independent Verification & Test Quality Assessment

All automated verification commands below were re-executed **after the final engineering fix pass** (`npm run lint`, `npm run typecheck:mobile`, `npm run test:logic`, `npm run test:ui`, `npm test`, `npm run build`, Expo export, and audits — all exited `0`).

| Check | Command / Scope | Observed Result |
| :--- | :--- | :--- |
| Lint | `npm run lint` (`eslint .`) | **Pass** — exit `0` (`0` errors, `0` warnings). |
| Mobile Typecheck | `npm run typecheck:mobile` (`tsc -p mobile/tsconfig.json --noEmit`) | **Pass** — exit `0`. |
| Node Logic Suite | `npm run test:logic` (`node --test tests/**/*.test.js`) | **174 total: 173 passed, 0 failed, 1 skipped** (`8629.6083ms`). Skipped: live Supabase RLS probe in `tests/rls-cross-user.test.js` (`SUPABASE_DB_URL` unset). |
| Vitest UI Suite | `npm run test:ui` (`vitest run`) | **10 files passed (10), 56 tests passed (56), 0 failed** (`25.66s`). |
| Combined Suite | `npm test` | **229 passed, 0 failed, 1 skipped** (`230` total). |
| Web Production Build | `npm run build` (`vite v8.4.0`) | **Pass** — `2177` modules transformed in `1.86s` (`dist/index.html 1.61 kB`, `index-DWAfVBlU.css 82.42 kB`, `index-uRl6dxg9.js 31.22 kB`, `vendor-react 219.33 kB`, `vendor-supabase 186.44 kB`, `vendor-motion 130.67 kB`, `vendor-icons 23.46 kB`). |
| Mobile Bundle Export | `npx expo export --platform android` | **Pass** — `3373` modules bundled in `86325ms` (`_expo/static/js/android/entry-7d641db64f5bd7bd0621531e2815d0e6.hbc` `6.1MB`, `32` assets, `metadata.json` `2.2KB`; temp output deleted). |

### Test Quality Caveats
- `tests/cross-account-isolation.test.js` still retains an inline copy of `clearUserLocalCaches` rather than importing production code directly; this gap is supplemented by real module coverage via `vi.importActual('../src/lib/api')` in `tests/web-workout-flows.test.jsx`.
- Vitest UI runs pass (`56/56`) with non-failing React `act(...)` stderr warnings in async component tests (`HoldButton`, `ImportExperience`, `HistoryExperience`, `DataExportPanel`).
- The live two-user PostgreSQL/Supabase RLS verification (`tests/rls-cross-user.test.js`) was **skipped**, so production RLS enforcement remains **UNVERIFIED** against a live Supabase instance.

---

## 5. Dependency Audits (Production vs. Full)

| Target | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| Root (Production) | `npm audit --omit=dev` | **0 vulnerabilities** | Clean after removing `@hugeicons/*`. |
| Root (Full) | `npm audit` | **0 vulnerabilities** | Clean across all dev + runtime packages. |
| Mobile (Production) | `npm audit --omit=dev` (in `mobile/`) | **16 vulnerabilities (8 moderate, 7 high, 1 critical)** | Transitive Expo SDK 57 / tooling packages (`decode-uri-component`, `glob`, `minimatch`, `node-forge`, `shell-quote`, `source-map-js`, `uuid`, `zod`); `mobile/package-lock.json` kept intact so `npm ci --prefix mobile` and native fingerprint stay unbroken until a dedicated Expo SDK upgrade pass. |
| Mobile (Full) | `npm audit` (in `mobile/`) | **16 vulnerabilities (8 moderate, 7 high, 1 critical)** | Same transitive set; fixing `decode-uri-component`/`query-string` requires breaking `expo-router@58.x`. |

---

## 6. Actual UI & Runtime Inspection Results

### Web Live Browser Inspection — **NOT VERIFIED**
- A local Vite dev server was started (`npx vite --port 5173 --strictPort`) and the browser inspection subagent attempted connection.
- Inspection failed at infrastructure level because Chrome DevTools MCP could not connect (`DevToolsActivePort` ENOENT at `C:\Users\achuk\AppData\Local\Google\Chrome\User Data\DevToolsActivePort`).
- The temporary Vite dev server daemon was cleanly terminated afterward.
- **Result:** Live desktop and mobile-viewport visual rendering, overflow, animations, accessibility focus order, loading/empty states, and interactive latency remain **unverified in a live browser**; current web UI confidence rests on `eslint`, `vite build`, and jsdom `vitest` suites.

### Mobile Device / Emulator Inspection — **NOT VERIFIED**
- No physical Android/iOS device or emulator was connected or executed during this review.
- Mobile confidence rests solely on `eslint`, `tsc -p mobile/tsconfig.json --noEmit`, `tests/mobile-sync-version.test.js`, and `npx expo export --platform android`.

---

## 7. Remaining Release Blockers (Before Unattended Production)

The following items remain **UNVERIFIED** and block direct promotion to production without staged sign-off:

1. **Remote Database & RLS Proof:** Apply `supabase/pending/20260923000000_least_privilege_hardening.sql` and proposed migrations (`20261022000000_insert_only_workout_import.sql`, `20261127000000_schema_and_metrics_hardening.sql`) to an isolated staging Supabase project and execute `tests/rls-cross-user.test.js` + `tests/import-postgres.test.js` + PostgREST/GoTrue integration checks against real Supabase.
2. **Live AI Serverless Endpoint Smoke Tests:** Verify `api/ai-chat.js`, `api/parse-food.js`, and `api/parse-workout.js` end-to-end against deployed staging secrets, rate-limit tables, and NVIDIA NIM upstream timeouts.
3. **Live Browser UI & Responsive QA:** Inspect desktop and mobile web viewports in a working Chrome/Playwright session to verify layout, overflow, dark/light consistency, motion behavior, empty/loading states, and interactive responsiveness.
4. **Physical Device / Emulator Mobile QA:** Validate SQLite `withWriteLock` concurrency, offline workout completion/deletion sync (`delete:<id>` tombstone flow), OS kill recovery, SecureStore session persistence, and keyboard/timer UX on real iOS/Android builds.
5. **Mobile Transitive Advisories Decision:** Document risk acceptance for isolated staging and schedule an Expo SDK upgrade pass for the 16 transitive advisories in `mobile/` (`decode-uri-component`, `glob`, `minimatch`, `node-forge`, `shell-quote`, `source-map-js`, `uuid`, `zod`).

---

## 8. Final Recommendation

- **Status:** **READY FOR ISOLATED STAGING — Not ready for unattended production.**
- **Rationale:** Every verified local engineering gate passes (`0` lint errors/warnings, `tsc --noEmit` exit `0`, `229` tests passing + `1` skipped live probe, clean root `npm audit`, green `vite build`, green Android Metro export), and the subsequent fixes documented in [`FINAL_ENGINEERING_FIXES.md`](FINAL_ENGINEERING_FIXES.md) are verified. Production promotion must wait until [`STAGING_DEPLOYMENT_CHECKLIST.md`](../release/STAGING_DEPLOYMENT_CHECKLIST.md) and [`PRODUCTION_RELEASE_CHECKLIST.md`](../release/PRODUCTION_RELEASE_CHECKLIST.md) are completed and signed off.
