# Workout Tracker Pro — Isolated Staging Deployment Checklist

**Target Branch:** `codex/competitive-data-ownership`  
**Gate Requirement:** Complete every item below in an **isolated staging Supabase + Vercel Preview + Preview EAS environment** before requesting production release sign-off. **Never run these steps against production Supabase (`egefeiuyktelihsbbzyt`).**

---

## 1. Environment Isolation Verification
- [ ] Confirm `SUPABASE_DB_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_SUPABASE_URL`, and `EXPO_PUBLIC_SUPABASE_ANON_KEY` point strictly to the **Staging Supabase** project (never `egefeiuyktelihsbbzyt`).
- [ ] Keep `VITE_ENABLE_CSV_IMPORT=false` on the initial staging deployment until step 2.4 passes.
- [ ] Verify preview Vercel env vars include `NVIDIA_API_KEY`, optional `OPENAI_API_KEY`, and `ALLOWED_ORIGINS` matching the preview URL.

## 2. Database Migration & Live RLS Verification
Apply SQL files to the isolated staging database in strict order:
- [ ] `supabase/migrations/` (all 10 canonical migrations in timestamp order)
- [ ] `supabase/pending/20260923000000_least_privilege_hardening.sql`
- [ ] `supabase/proposed/20261022000000_insert_only_workout_import.sql`
- [ ] `supabase/proposed/20261127000000_schema_and_metrics_hardening.sql`

Then run database verification against staging:
- [ ] Verify constraint validation queries confirm all 4 constraints validated without failing legacy test rows.
- [ ] Run two-user live RLS verification (`tests/rls-cross-user.test.js`) against staging (`ALLOW_REMOTE_DISPOSABLE_RLS=1` only on isolated staging DB, never production).
- [ ] Run `tests/import-postgres.test.js` against staging to verify `import_workout_graph` insert-only semantics and cross-user isolation.
- [ ] Flip `VITE_ENABLE_CSV_IMPORT=true` on staging preview **only after** `import_workout_graph` verification passes.

## 3. Vercel Preview API & Web Smoke Tests
- [ ] Confirm `POST /api/ai-chat` returns `401` unauthenticated, succeeds authenticated, grounds catalog exercises, and enforces `429 Retry-After` quota limits.
- [ ] Confirm `POST /api/parse-workout` rejects non-JSON (`415`), invokes NVIDIA NIM cleanly (verify timeouts/abort signals work), and falls back cleanly on upstream failure.
- [ ] Confirm `POST /api/parse-food` validates image MIME/magic bytes, invokes NVIDIA Vision (and OpenAI fallback when simulated error occurs), and never returns raw `[object Object]`.
- [ ] Verify `Permissions-Policy: microphone=(self)` permits same-origin Coach dictation without errors.

## 4. Live Browser QA (Desktop `1280x800` & Mobile `390x844`)
- [ ] Verify zero console/page errors and `documentElement.scrollWidth <= window.innerWidth` across Auth, Home, Workout, History, Library, Progress, Nutrition, Body Metrics, Coach, Nutritionist, Import, and Profile.
- [ ] Verify keyboard Tab order, visible `:focus-visible` outlines, single `<main>` landmark, `<ConfirmSheet>` danger Cancel focus, and `HoldButton` finish confirmation.
- [ ] Verify CSV export download + CSV import preview/commit/duplicate-skip with `VITE_ENABLE_CSV_IMPORT=true`.
- [ ] Switch between two test accounts in the same browser and verify zero leftover drafts, cached workouts, or AI chats.

## 5. Mobile Preview Build & Device QA (`eas build --profile preview`)
- [ ] Build preview binary (`cd mobile && eas build --profile preview --platform android` / `ios`) pointing to staging URLs.
- [ ] Test offline workout creation -> complete workout -> kill OS process before sync -> reopen -> confirm local persistence + automatic cloud flush on reconnect.
- [ ] Test offline session deletion (`delete:<id>` tombstone) -> reconnect -> verify deleted workout does not resurrect on pull.
- [ ] Test sign-out while offline with unsynced workouts -> confirm warning prompt and zero cross-account residue after signing into a second user.
