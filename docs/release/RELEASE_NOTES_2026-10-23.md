# Workout Tracker Pro release notes — 2026-10-23

## Included

- Authenticated web data export as a ZIP containing versioned CSV files and a
  manifest. Export uses keyset pagination, explicit ownership checks, UTF-8/BOM
  RFC 4180 output, spreadsheet-formula escaping, local pending-workout coverage,
  and cancellation/error handling.
- A deliberately narrow Strong legacy, Strong 6.2, and Hevy strength-CSV parser
  with strict dates, explicit source UTC offset, unit and unspecified-set choices,
  catalogue mapping, whole-workout blocking for invalid rows, deterministic
  account-scoped graph IDs, preview, duplicate review, and retry-safe results.
- An insert-only import RPC proposal under `supabase/proposed/`. It reserves the
  parent ID before calling the canonical graph validator and never falls back to
  the update-capable sync RPC.
- A fail-closed production UI gate. CSV import is unavailable unless
  `VITE_ENABLE_CSV_IMPORT=true`; the default is `false` until the proposed RPC has
  passed isolated two-user verification and an authorized rollout.
- Additional regression coverage for malformed import graphs, atomic rollback,
  duplicate concurrency, export integrity, UI confirmation, cancellation, and
  account switching.

## Not enabled by this release

- The proposed `import_workout_graph(jsonb)` RPC has not been applied to any
  remote database.
- Native CSV import/export is not implemented.
- No production deployment, remote migration, secret change, data import, merge,
  push, or mobile binary publication was performed.

## Operator action before enabling CSV import

1. Apply the proposed SQL only to an explicitly disposable Supabase environment
   after completing the preflight in `CSV_IMPORT_ROLLOUT_RUNBOOK.md`.
2. Run the two-user authenticated PostgREST/RPC, RLS, concurrency, rollback,
   history, analytics, export, and Coach-context checks.
3. Build the web app with `VITE_ENABLE_CSV_IMPORT=true` only for that verified
   environment, then repeat the browser smoke tests.
4. Keep the flag `false` for any environment where the RPC is absent or live
   verification is incomplete.
