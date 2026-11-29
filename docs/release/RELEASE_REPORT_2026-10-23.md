# Release report — 2026-10-23

## Decision

**NO-GO for a fully enabled production release.** The web artifact is locally
buildable and the safe export/preview implementation is verified, but the CSV
commit path remains intentionally disabled by default. The proposed insert-only
RPC has not been applied or verified through a real isolated Supabase/PostgREST
environment, and the linked Supabase project could not be positively classified
as disposable. No production change was made.

## Checkout and preservation

- Branch: `codex/competitive-data-ownership`
- Starting/observed HEAD: `7b624803d86e237c7383f32f35c9f79e1c5ab0e9`
- Working tree: pre-existing tracked modifications and untracked portability work
  were preserved; no reset, clean, force-checkout, commit, push, merge, migration,
  deployment, secret change, or remote data write was performed.
- The linked Supabase CLI project is `workout-helper-pro`, but the repository does
  not establish that it is a disposable test environment. The organization list
  showed no separate Workout Tracker staging project.

## Implementation reviewed

- `shared/dataExport.js`, `src/product/exportData.js`, and
  `src/product/DataExportPanel.jsx`: paginated authenticated export, explicit
  projection, local pending/draft separation, formula escaping, archive creation,
  cancellation, and no partial download on failure.
- `shared/workoutCsvImport.js`, `src/product/importWorkouts.js`, and
  `src/product/DataImportPanel.jsx`: narrow Strong/Hevy parsing, limits, explicit
  timezone/unit/set choices, mappings, preview, confirmation, atomic-per-graph
  RPC calls, duplicate/retry summaries, and account-change cancellation.
- `supabase/proposed/20261022000000_insert_only_workout_import.sql`: reviewed
  against `20260922000000_catalog_slugs_and_metrics_integrity.sql` and the RLS /
  grant migrations. Added dependency preflight and non-short-circuit JSON shape
  validation. The file remains under `supabase/proposed/`.
- `VITE_ENABLE_CSV_IMPORT` now defaults to `false`. The UI explains why import is
  unavailable instead of inviting users into a known-unusable commit path.

## Checks actually run

| Check | Result |
|---|---|
| `npm run test:logic` | 152 passed, 1 skipped, 0 failed; the skip is the live disposable-RLS probe because no `SUPABASE_DB_URL` was configured. |
| `npm run test:ui` | 43 passed, 0 failed. |
| `npm test` | Passed: 152 logic tests, 1 honest live-RLS skip, and 43 UI tests. |
| `npm run lint` | 0 errors, 20 existing mobile warnings. |
| `npm run build` | Passed; Vite production bundle generated. |
| `npm run typecheck:mobile` | Passed with exit 0. |
| `npx expo export --platform android` from `mobile/` | Passed; Android Hermes bundle exported successfully. This is bundle verification, not device verification. |
| `npm audit --omit=dev --audit-level=low` from root | 0 vulnerabilities. |
| Same audit from `mobile/` | 10 transitive Expo/tooling vulnerabilities: 6 moderate and 4 high; offered fixes require breaking Expo downgrades/upgrades. Not silently changed. |
| `supabase projects list` | Ran read-only; no separate Workout Tracker disposable project was listed. |
| `supabase migration list --linked` | Ran read-only; linked remote is up to date through `20260922000000`. |
| `supabase db push --linked --dry-run` | Reported remote database up to date; no migration was applied. |
| `docker info` | Blocked: Docker is not installed / available on PATH. |
| `gh auth status`, `gh run list --limit 5` | Authenticated GitHub read-only inspection succeeded; only prior CI runs were listed, no run was triggered for this uncommitted tree. |
| Secret scan | Gitleaks is not installed locally; no gitleaks run is claimed. Existing source hygiene tests passed, but the CI gitleaks action remains the authoritative scan when CI runs. |

## Evidence classification

### Verified locally

- CSV RFC 4180 quoting, Unicode, embedded newlines, formula-safe export,
  null/empty/zero distinctions, limits, malformed input, strict dates, units,
  mappings, deterministic IDs, preview/confirmation, cancellation, account
  switching, retry behavior, and no update-RPC fallback.
- Embedded PGlite execution of the repository's canonical graph SQL plus the
  proposed wrapper: atomic rollback, owner derivation from `auth.uid()`,
  same-owner duplicate skip, concurrent duplicate serialization, child
  ownership, history/analytics/export compatibility, and anonymous denial in the
  simulated role boundary.
- Web production build, root tests, UI tests, lint, and mobile TypeScript.

### Not verified / blocked

- Real two-user authenticated Supabase/PostgREST import and RLS behavior.
- Applying or rolling back the proposed RPC anywhere.
- Authenticated browser import commit against a real backend.
- Login/logout, account switching, full web runtime regression, live AI provider
  behavior, native device/emulator lifecycle, and EAS store builds.
- Fresh native dependency remediation without a breaking Expo toolchain change.
- CI for this uncommitted worktree; the listed GitHub runs are historical.

## Security and privacy findings

- No credentials, service-role keys, access tokens, cookies, or private workout
  rows were printed or added to release artifacts.
- Import is local until explicit confirmation and never falls back to the
  update-capable `sync_workout_graph` RPC.
- The wrapper derives ownership only from `auth.uid()`, pins its search path,
  grants execute to `authenticated`, and rejects malformed graphs before calling
  the canonical validator.
- Root production dependency audit is clean. Mobile audit findings remain an
  explicit release limitation because safe fixes are not compatible upgrades.
- The 20 mobile lint warnings are pre-existing and remain visible; no rule or
  assertion was disabled.

## Required next actions

1. Obtain an explicitly disposable Supabase target or start Docker-backed local
   Supabase.
2. Apply and test the proposed RPC using `CSV_IMPORT_ROLLOUT_RUNBOOK.md`.
3. Keep `VITE_ENABLE_CSV_IMPORT=false` until every live gate passes.
4. If production deployment is desired after the gates pass, obtain explicit
   authorization for the exact Vercel project, environment, migration target,
   and rollback window; then run the post-deployment smoke tests.

## Rollback posture

The safe rollback is feature disablement (`VITE_ENABLE_CSV_IMPORT=false`) and a
forward fix. Dropping the function does not undo imported user data and is not a
data rollback plan. See `CSV_IMPORT_ROLLOUT_RUNBOOK.md` for monitoring and recovery.
