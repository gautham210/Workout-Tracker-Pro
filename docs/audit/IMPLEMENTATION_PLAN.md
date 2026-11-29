# Workout Tracker Pro — Execution & Rollout Plan

**Scope:** Local engineering fixes completed on `codex/competitive-data-ownership`; this document records the completed engineering phases and the operator-controlled deployment sequence required to apply staged database changes safely.

---

## 1. Completed Engineering Phases (Local Workspace)

1. **Dependencies, CSP & Build Configuration**
   - Removed unused `Stepper.jsx` / `Stepper.css` and `@hugeicons/*`, migrated `src/product/react-bits/PromptBar.jsx` to `lucide-react`.
   - Removed CSP-blocked `onload` script in `index.html`.
   - Configured Vite `manualChunks` (`vendor-react`, `vendor-supabase`, `vendor-motion`, `vendor-icons`) in `vite.config.js`.
2. **Serverless APIs, Shared Catalog & CSV Portability**
   - Hardened `api/ai-chat.js`, `api/_validation.js`, `api/_auth.js`, `api/_athlete-context.js`, `api/parse-workout.js`, and `api/parse-food.js`.
   - Hardened `shared/exerciseCatalog.js` and `shared/workoutCsvImport.js` (+ `.d.ts` definitions).
3. **Database Proposals & Local PostgreSQL Verification**
   - Updated `supabase/pending/20260923000000_least_privilege_hardening.sql`.
   - Authored `supabase/proposed/20261127000000_schema_and_metrics_hardening.sql`.
   - Preserved `supabase/proposed/20261022000000_insert_only_workout_import.sql`.
   - Built idempotency & RLS verification in `tests/migrations-and-rls-pglite.test.js` using `PGlite`.
4. **Web Core, Feature Experiences & CSS/Motion System**
   - Hardened `AuthContext.jsx`, `supabase.js`, `api.js`, `pendingSync.js`, data hooks, `Sheet.jsx`/`ConfirmSheet.jsx`, and all 13 feature experiences.
   - Consolidated CSS tokens, typography scale, touch targets, `useReducedMotion` respect, and mobile viewport layouts in `src/index.css`, `src/product.css`, and `src/product/dataExperiences.css`.
5. **Mobile Parity & Strict ESLint Enforcement**
   - Implemented SQLite write locking (`withWriteLock`), atomic chunked `SecureStore` writes, guarded `pullRemoteSessions(userId)`, batched `getPreviousPerformance`, `clearLocalDb` on every sign-out, metadata-preserving set/session editing, and `RootErrorBoundary`.
   - Promoted all 7 mobile ESLint rules to `'error'` in `eslint.config.js`.
6. **Automated Regression Coverage**
   - Added `tests/api-security-and-parsing.test.js`, `tests/web-workout-flows.test.jsx`, and expanded tests in `tests/exercise-catalog.test.js`, `tests/workout-csv-import.test.js`, and `tests/mobile-sync-version.test.js`.

---

## 2. Operator Rollout Plan (Not Auto-Executed)

Per safety policy, no remote DB, secret, branch merge, or deployment mutation was executed automatically. Operators should execute the following steps in order against an isolated staging environment first:

| Step | Action | Verification Gate |
|---|---|---|
| 1 | Apply `supabase/pending/20260923000000_least_privilege_hardening.sql` to staging DB. | Run `tests/rls-cross-user.test.js` with staging test user tokens. |
| 2 | Apply `supabase/proposed/20261127000000_schema_and_metrics_hardening.sql` to staging DB. | Confirm 4 `NOT VALID` constraints validate cleanly and `save_athlete_metrics` clears stale `profiles.age`. |
| 3 | Apply `supabase/proposed/20261022000000_insert_only_workout_import.sql` to staging DB before enabling CSV import UI. | Verify duplicate-prevention / insert-only RPC behavior with sample Strong CSV files. |
| 4 | Deploy web + Vercel serverless routes to preview/staging with `VITE_ENABLE_CSV_IMPORT=true` only after Step 3 passes. | Smoke test `/api/ai-chat`, `/api/parse-workout`, `/api/parse-food` and full CSV import/export flow in staging browser. |
| 5 | Run EAS / development client build for mobile (`mobile/`) and execute offline-create -> kill -> restart -> reconnect test on physical iOS/Android hardware. | Confirm local draft recovery, outbox drain without duplicates, and post-sign-out clean slate. |
