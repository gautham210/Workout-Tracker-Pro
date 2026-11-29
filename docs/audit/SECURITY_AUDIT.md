# Workout Tracker Pro — Security Audit

**Scope:** Authentication, session storage, Row Level Security (RLS), Vercel serverless validation/prompt hardening, CSP/bundle hygiene, and CSV/account isolation across Web, Mobile, and PostgreSQL.

---

## 1. Authentication & Session Isolation

### Web (`src/lib/supabase.js`, `src/context/AuthContext.jsx`, `src/product/pendingSync.js`)
- **Resolved P0 Auth Bypass Risk:** Non-network `getSession()` errors no longer fail open; broken session state clears authenticated access cleanly.
- **URL Session Detection & Password Recovery:** Configured URL session detection and `PASSWORD_RECOVERY` auth event handling so recovery links route properly (`LoginExperience.jsx`).
- **Cache Clearing & Draft Safety:** `clearUserLocalCaches` accepts `{ keepDraft }` so sign-out or account switches purge previous-user cached training/nutrition records cleanly while `ProfileExperience.jsx` prompts when an unsaved active workout draft exists before logout.
- **Outbox Auth Expiry Handling:** `src/product/pendingSync.js` implements `isAuthFailure` early stop and timeout recognition so expired credentials pause sync rather than discarding queued workout operations.

### Mobile (`mobile/lib/supabase.ts`, `mobile/lib/AuthContext.tsx`, `mobile/lib/sync.ts`, `mobile/lib/db.ts`)
- **Atomic Chunked `SecureStore` Storage:** Replaced non-atomic chunk writes in `mobile/lib/supabase.ts` with atomic chunked writes and parallel `Promise.all` reads to avoid torn JWT sessions.
- **Mandatory Local Wipe on Sign-Out:** `mobile/lib/AuthContext.tsx` triggers `clearLocalDb` across every sign-out path to prevent cross-account data exposure on shared devices.
- **Account-Scoped Remote Pulls & Token Refresh:** `pullRemoteSessions(userId)` validates user identity; `mobile/lib/sync.ts` refreshes expired sessions or `PGRST301` errors via `refreshSession()` while keeping rows `'pending'` rather than dropping local workouts.
- **AI Thread Account Reset:** `mobile/components/PlanChat.tsx` resets conversation state on account switches.

---

## 2. Database Privileges & Row Level Security (`supabase/`)

1. **Anon Least-Privilege Hardening (`supabase/pending/20260923000000_least_privilege_hardening.sql`)**
   - Added explicit `REVOKE ALL ON TABLE ... FROM anon` statements across all 10 schema tables covered by that script (`profiles`, `exercises`, `workout_sessions`, `session_exercises`, `sets`, `bodyweight_logs`, `athlete_preferences`, `body_metrics_logs`, `nutrition_targets`, `food_entries`). (`public.api_rate_limits` already revokes `ALL` from `public`, `anon`, and `authenticated` in `supabase/migrations/20260921010000_distributed_api_rate_limits.sql`.)
   - Kept `FORCE ROW LEVEL SECURITY` off on `public.profiles` so `handle_new_user()` signup triggers continue to work.
2. **Schema & RPC Hardening (`supabase/proposed/20261127000000_schema_and_metrics_hardening.sql`)**
   - Validates 4 `NOT VALID` constraints and tightens `save_athlete_metrics` so `birth_year` updates clear stale `profiles.age` and empty payloads do not insert all-null `body_metrics_logs` rows.
3. **CSV Import RPC (`supabase/proposed/20261022000000_insert_only_workout_import.sql`)**
   - Preserved proposed insert-only import RPC; UI entry point (`DataImportPanel.jsx`) remains fail-closed behind `VITE_ENABLE_CSV_IMPORT === 'true'`.
4. **Embedded PostgreSQL (`PGlite`) Verification (`tests/migrations-and-rls-pglite.test.js`, `tests/sql/rls-cross-user.sql`)**
   - Executed all 10 canonical migrations twice (idempotency) plus pending and both proposed SQL files in real embedded PostgreSQL (`PGlite`), verifying cross-user RLS isolation locally.
   - **Limitation (`NOT VERIFIED`):** Live remote Supabase REST/RLS check (`tests/rls-cross-user.test.js`) was skipped because no isolated disposable remote Supabase environment was configured.

---

## 3. Serverless API, Prompt-Injection & Input Validation (`api/`, `shared/`)

- **Content-Type Before Quota (`api/parse-workout.js`):** Checked `isJsonRequest` (returning HTTP `415`) before calling `consumeRequestQuota` so malformed unauthenticated/invalid-type requests cannot burn user rate-limit quota.
- **Delimited User Input & Escaping:**
  - `api/ai-chat.js`: `asDelimitedData` now escapes angle brackets (`\u003c`, `\u003e`) to neutralize closing-tag prompt injection.
  - `api/parse-workout.js`: wraps user workout text in `<workout_log>` delimiters.
- **Control Character & Calendar Date Validation (`api/_validation.js`):** Added calendar date validation (`validIsoDate`) and applied `cleanLine` (`stripControlChars`) across `validateFoodAnalysis` fields.
- **CSV / Spreadsheets / Unicode Sanitization (`shared/workoutCsvImport.js`):** Strips bidi override and control characters and caps set notes at 500 characters; combined with `shared/dataExport.js` formula neutralization rules.
- **Auth Options Consistency (`api/_auth.js`):** Added shared `SERVER_AUTH_OPTIONS`.
- **Timeout, SDK Arguments & Provider Fallback (`api/parse-food.js`, `api/ai-chat.js`, `api/parse-workout.js`):** Passed OpenAI SDK v6 `{ signal, timeout }` in the second options argument rather than the JSON request body, added `api/parse-food.js` OpenAI `gpt-4o-mini` fallback on upstream NVIDIA failure within the shared timeout budget, updated `vercel.json` `Permissions-Policy` to `microphone=(self)`, and enforced a 22s shared deadline in `api/ai-chat.js`.

---

## 4. CSP & Dependency Supply Chain

- **CSP Cleanup (`index.html`):** Removed the CSP-blocked inline `onload` attribute on stylesheet loading.
- **Dead Code & Package Cleanup:** Removed unused `@hugeicons/*` packages and dead `Stepper` files.
- **Audit Status:** Root `npm audit` and `npm audit --omit=dev` report `0` vulnerabilities. Inside `mobile/`, `npm audit` / `npm audit --omit=dev` report `16` transitive vulnerabilities (`8 moderate`, `7 high`, `1 critical`: `decode-uri-component`, `glob`, `minimatch`, `node-forge`, `shell-quote`, `source-map-js`, `uuid`, `zod`), where `mobile/package-lock.json` is kept intact for `npm ci --prefix mobile` reproducibility until a dedicated Expo SDK upgrade pass.
