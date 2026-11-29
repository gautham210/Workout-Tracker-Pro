# Workout Tracker Pro — Production Release Checklist

**Status Gate:** Promotion to `main` / production is **BLOCKED** until **100%** of items in [`STAGING_DEPLOYMENT_CHECKLIST.md`](STAGING_DEPLOYMENT_CHECKLIST.md) and every item below are verified and signed off.

---

## 1. Staging Sign-Off Prerequisites
- [ ] PR from `codex/competitive-data-ownership` reviewed; CI green (`lint`, `typecheck:mobile`, `npm test`, `vite build`, `npm ci --prefix mobile`, root `npm audit --omit=dev`).
- [ ] [`STAGING_DEPLOYMENT_CHECKLIST.md`](STAGING_DEPLOYMENT_CHECKLIST.md) 100% completed with recorded evidence for staging RLS, API endpoints, live browser QA, and physical iOS/Android offline/kill-recovery tests.
- [ ] Security disposition signed off for the 16 transitive advisories in `mobile/package-lock.json` (`Expo SDK 57`), or resolved via a dedicated Expo SDK upgrade PR before app store submission.

## 2. Production Database Backup & Preflight (`egefeiuyktelihsbbzyt`)
- [ ] Take an explicit logical/point-in-time backup of production Supabase before applying any migration.
- [ ] Run read-only preflight queries checking for any legacy rows violating the 4 constraints validated by `supabase/proposed/20261127000000_schema_and_metrics_hardening.sql` (fix dirty rows before validating constraints).
- [ ] Stage and promote verified pending/proposed SQL (`20260923000000_least_privilege_hardening.sql`, `20261022000000_insert_only_workout_import.sql`, `20261127000000_schema_and_metrics_hardening.sql`) cleanly through the Supabase CLI migration ledger during a maintenance window.

## 3. Production Feature Flag & Env Rollout (Vercel)
- [ ] Verify production Vercel env vars (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `NVIDIA_API_KEY`, `OPENAI_API_KEY`, `ALLOWED_ORIGINS`, `FOOD_SCAN_DIAGNOSTICS=false`).
- [ ] Deploy with `VITE_ENABLE_CSV_IMPORT=false` initially unless production `import_workout_graph` smoke test passes cleanly first, then enable intentionally per [`CSV_IMPORT_ROLLOUT_RUNBOOK.md`](CSV_IMPORT_ROLLOUT_RUNBOOK.md).

## 4. Post-Deploy Production Verification & Rollback Readiness
- [ ] Verify `/api/ai-chat`, `/api/parse-workout`, and `/api/parse-food` return expected status codes, `Cache-Control: no-store`, and rate-limit headers.
- [ ] Monitor Vercel runtime logs and Supabase Postgres logs for 30 minutes post-deploy for `401`, `429`, `5xx`, or constraint errors.
- [ ] Documented rollback triggers and steps tested (Vercel instant deployment rollback + migration rollback plan if database changes regress).
