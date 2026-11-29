# Workout Tracker Pro — Final Engineering Fix Pass Report

**Branch:** `codex/competitive-data-ownership`  
**Base HEAD:** `7b624803d86e237c7383f32f35c9f79e1c5ab0e9`  
**Classification:** **READY FOR ISOLATED STAGING** *(Not yet approved for unattended production deployment)*

---

## 1. Repository Forensics & Hygiene
- Preserved all 22 pre-existing CSV portability files (`shared/dataExport.*`, `shared/workoutCsvImport.*`, `src/product/DataExportPanel.jsx`, `DataImportPanel.jsx`, `exportData.js`, `importWorkouts.js`, `supabase/proposed/20261022000000_insert_only_workout_import.sql`, CSV tests, fixtures, and `docs/product/*`).
- Kept all 10 canonical migrations in `supabase/migrations/` completely untouched.
- Removed accidental stale temp artifact outside repo (`c:\dev\fp-before.json`) and removed the stray `"workout-helper-pro": "file:.."` self-dependency from `mobile/package.json` so `npm ci --prefix mobile` matches `mobile/package-lock.json` (`added 582 packages`, exit `0`).

---

## 2. Code Defects Identified & Repaired

### Web Authentication, Cross-Account Isolation & Data Consistency
- **`src/product/useChatThread.js`:** Aborting in-flight requests cleanly on `storageKey` switch and `reset()` (`userStopped = true`, `abort()`, nulling controller) so aborted User A chat requests never overwrite User B's `retryText`.
- **`src/App.jsx` & `src/product/AppShell.jsx`:** Keyed `<AppShell key={user?.id || 'anon'} />` and `<ErrorBoundary key={`${userId || 'anon'}:${location.pathname}`}>` across account switches; updated Dock `liveDot` accessibility so `NavLink` announces `${label} (workout in progress)` and dot carries `aria-hidden="true"`.
- **`src/lib/api.js` & `src/product/NutritionExperience.jsx`:** Added `getFreshAccessToken()` (`refreshSession()` within 10s of expiry) and a single `401` refresh-and-retry path inside `authenticatedApiPost` and `requestFoodScan`.
- **`src/context/AuthContext.jsx` & `src/product/ProfileExperience.jsx`:** Preserved active workout drafts only on transient session drops (`keepDraft: event !== 'SIGNED_OUT'`), while extending logout confirmation to cover drafts with `sessionExercises.length`, unsaved profile targets (`dirty`), new rest-day input, or queued offline workouts (clarifying queued workouts remain preserved locally).
- **`src/lib/athleteMetrics.js`:** Capped daily hydration recommendation to `Math.min(15000, Math.round(weightKg * 35))` to satisfy `nutrition_targets_water_ml_check`.

### Web Workout Logging, Sync, AI Parsing & CSV Portability
- **`src/product/workoutDraft.js` & `src/product/WorkoutExperience.jsx`:** Added `isValidCompletedSetInput` (`0..1000` kg, integer `1..500` reps), preserved Coach/Repeat exercise notes fallback (`item.notes || item.planNotes || null`), prevented `focusSplit` from clobbering active exercises, moved PR baseline comparisons to `fetchAllSessions`, wired `HoldButton` `onTap` + `<ConfirmSheet>` confirmation fallback, and added `role="progressbar"` attributes.
- **`src/product/workoutSync.js`, `HistoryExperience.jsx`, `HomeExperience.jsx`, `ProgressExperience.jsx`:** Broadcast `'wtp:sessions-changed'` on sync completion/queue flush; sorted rendered and repeated exercise sets by `set_number`; ensured delete fallback hits Supabase `workout_sessions` even if local UI state still flags `session.pending`.
- **`src/product/NutritionExperience.jsx`, `ImportExperience.jsx`, `CoachExperience.jsx`:** Rejected stringified non-numeric macros (e.g. `"30g"`), normalized scanner macros via `capAnalysis`, formatted ambiguous objects safely instead of rendering `[object Object]`, passed catalog `exercises` names to `/api/parse-workout`, and guarded `Array.isArray(proposal?.exercises)`.
- **`shared/workoutCsvImport.js` & `src/product/importWorkouts.js`:** Added Strong 6.2 Imperial unit headers (`Weight (lbs)`, `Distance (miles)`), Hevy empty bodyweight handling (`0 kg`), truncated note warnings, and `'wtp:sessions-changed'` cache invalidation without breaking Node ESM unit imports.

### Serverless API, Validation & Config Hardening
- **`api/parse-workout.js` & `api/ai-chat.js`:** Fixed OpenAI SDK v6 argument ordering (`completions.create(body, { signal, timeout })` so `signal`/`timeout` never leak into JSON request body), normalized natural fallback dates (`"March 3"` -> `YYYY-03-03`), and guarded `parsed.ambiguous.filter`.
- **`api/_validation.js`:** Rejected `null`/`undefined`/`''`/`boolean` inputs inside `range()` and `confidenceLabel()`.
- **`api/parse-food.js`:** Added OpenAI `gpt-4o-mini` fallback within the shared 15s budget when NVIDIA fails with non-abort upstream errors and `OPENAI_API_KEY` is configured.
- **`vercel.json`:** Updated `Permissions-Policy` `microphone=()` to `microphone=(self)` to allow same-origin Coach dictation while blocking third-party frames.
- **`tests/rls-cross-user.test.js`:** Expanded `.supabase.co` disposable host guard regex in test #3 to match `supabase\.co(?::\d+)?(?:\/|$)`.

### Mobile Offline-First Sync, SQLite & UX
- **`mobile/lib/db.ts`, `mobile/lib/sync.ts`, `mobile/lib/AuthContext.tsx`, `mobile/components/MetricSignOut.tsx`:** Enabled SQLite `WAL` mode, `busy_timeout = 5000`, and `foreign_keys = ON`; tracked `activeSyncUserId` inside serialized `withWriteLock` across pulls; inserted missing catalog placeholder exercises during pulls so FK constraints never abort remote history hydration; included `delete_workout` in `getUnsyncedCount`; skipped tombstones for unsent `attempts === 0` local workouts; added `waitForSyncIdle()` + user-scoped hydration key cleanup before `clearLocalDb` on sign-out (bounded remote `signOut()` with 6s fallback); ordered outbox FIFO (`rowid ASC`).
- **`mobile/lib/supabase.ts` & `mobile/lib/api.ts`:** Added 25s fetch timeout wrapper on Supabase mobile client and `AbortError`/`TimeoutError` offline classification.
- **`mobile/lib/workouts.ts`, `mobile/app/_layout.tsx`, `active-workout.tsx`, `session/[id].tsx`, `settings.tsx`, `body-metrics.tsx`, `components/*`:** Enforced DB bounds (`<= 500` reps, `<= 1000` kg, `<= 50` exercises, `<= 100` sets), preserved `rpe`/`rir` in `createSessionFromPlan`, keyed `<Stack key={userId ?? 'anon'}>`, guarded `repeatWorkout` with resumable check, scoped hydration alert storage keys per user, fixed iOS/Android `KeyboardAvoidingView` behavior, fixed `SetRow` hitbox overlap and text contrast, and respected `AccessibilityInfo.isReduceMotionEnabled()`.

### Web UI Landmarks & Responsive Accessibility
- Replaced nested `<main>` landmarks with `<div className="experience ...">` across all 10 child views (`AppShell` owns the single `<main>`).
- Updated `Sheet.jsx`, `ConfirmSheet.jsx` (`aria-describedby` + `autoFocus` on Cancel when `danger`), `src/product.css` (`:focus-visible`, touch targets, narrow `<400px` flex wrapping), and `PromptBar.css`.

---

## 3. Verification Summary
- **`npm run lint`:** Exit `0` (`0` errors, `0` warnings).
- **`npm run typecheck:mobile`:** Exit `0`.
- **`npm run test:logic`:** `173` passed, `0` failed, `1` skipped (`tests/rls-cross-user.test.js` live remote RLS probe skipped because `SUPABASE_DB_URL` is unset).
- **`npm run test:ui`:** `10` files passed, `56` tests passed, `0` failed.
- **`npm test`:** `229` passed, `0` failed, `1` skipped.
- **`npm run build`:** Exit `0` (`vite v8.4.0`, `2177` modules in `1.86s`).
- **`npx expo export --platform android`:** Exit `0` (`3373` modules, `6.1MB` `.hbc`, `32` assets).
- **Audits:** Root `npm audit` & `npm audit --omit=dev`: `0` vulnerabilities. Mobile `npm audit` & `npm audit --omit=dev`: `16` transitive vulnerabilities (`8` moderate, `7` high, `1` critical) documented for an isolated Expo SDK upgrade pass; `mobile/package-lock.json` kept intact so `npm ci --prefix mobile` succeeds cleanly.
- **Unverified Live Environments:** Live Browser QA (`NOT VERIFIED` due to Chrome DevTools `DevToolsActivePort` ENOENT), Physical Mobile Device/Emulator QA (`NOT VERIFIED`), Live Remote Supabase RLS & Vercel Preview AI endpoints (`NOT VERIFIED`).
