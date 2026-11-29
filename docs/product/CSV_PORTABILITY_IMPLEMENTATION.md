# CSV portability implementation — 2026-10-22

## Scope and safety boundary

The web Settings experience now exports private account data and previews workout
history imports locally. Imported CSV bytes are not sent to AI services. The browser
does not use the existing update-capable `sync_workout_graph` RPC for imports.

An insert-only `import_workout_graph(jsonb)` wrapper is deliberately proposed at
`supabase/proposed/20261022000000_insert_only_workout_import.sql`, not in the
production migration directory. It reserves a deterministic workout ID, returns
`skipped` for the same owner's existing ID, rejects another owner's ID, and invokes
the graph validation in the same transaction. Any validation error rolls back the
reservation and graph. It must be separately reviewed, run against an isolated
Supabase environment, deployed through the normal migration process, and then
tested with two real authenticated users before live import is enabled. No remote
database has been changed for this work.

The Settings import panel is fail-closed by default. `VITE_ENABLE_CSV_IMPORT` must
be explicitly set to `true` in a target build only after the RPC has been applied
to that non-production environment and the isolated rollout checklist has passed;
otherwise users see a clear unavailable message and no import writes are attempted.

## Supported source layouts

The parser has synthetic fixtures labelled as such; no real customer export was
provided. It recognizes these narrow English layouts:

| Source | Required shape | Units/date treatment |
|---|---|---|
| Strong legacy | `Date`, `Workout Name`, `Exercise Name`, `Set Order`, `Weight`, `Reps` | User explicitly selects kg/lb and set treatment; strict `YYYY-MM-DD HH:mm[:ss]` only. |
| Strong 6.2 export | semicolon fields including `Workout #`, `Duration (sec)`, `Weight (kg)` | kg is explicit; `Rest Timer` metadata is reported and skipped. |
| Hevy | `title`, `start_time`, `end_time`, `exercise_title`, `set_index`, `set_type`, unit-labelled weight and `reps` | kg/lb header drives conversion; strict English month-name or ISO local date accepted. |

The Strong row model and fields were checked against the [Strong CSV format
reference](https://github.com/smyrick/sugarwod-to-hevy/blob/main/docs/STRONG_FORMAT.md).
Hevy field names, set types, unit suffixes and date variants were cross-checked
against [documented, tested import layouts](https://kinoku.app/import-format) and
Hevy's [Strong import/export help](https://help.hevyapp.com/hc/en-us/articles/38001424401943-How-to-Import-Strong-App-CSV-Files-and-Export-Your-Data-in-Hevy).
This is evidence for a controlled subset, not a claim that every historical export
version or localization is supported.

Unexpected columns, ambiguous dates, unsupported locale dates, distance/timed
sets, unresolved exercises, missing nonzero-required fields, bad numerics and
over-limit files fail closed. A bad row blocks its *whole workout*, rather than
silently creating partial history. Strong lacks source unit and set type, so both
require an explicit user choice. Fractional RPE and source set/superset metadata
are preserved as notes when they cannot map exactly. PRs, RIR, duration, rest and
personal records are never fabricated.

## Limits and mappings

- Local RFC 4180 reader: UTF-8, BOM allowed, quoted commas/newlines/quotes; 5 MB,
  20,000 rows, 60 columns, 8,000 characters/cell, 1,000 workouts and 200 distinct
  exercise names.
- Exact catalogue matches are suggested only when unique. Every uncertain exercise
  requires the user to choose an existing read-only catalogue entry.
- A workout maps to an authenticated completed workout graph; exercise and set IDs
  are deterministic, account-scoped SHA-256 UUIDs. Same-source retries therefore
  request the same ID. The server, not the browser duplicate check, is the authority
  that returns `imported` or `skipped`.
- Existing manual workouts are not heuristically called duplicates. Users must choose
  whether an import could represent an already manually logged session; the product
  never overwrites it.
- Imports run one atomic workout graph at a time. Cancel stops new graphs; an
  in-flight graph either commits wholly or rolls back. A lost acknowledgement is
  explicitly reported as uncertain and can be retried safely after the RPC rollout.

The existing WTP ZIP is intentionally not accepted as a competitor CSV. Export
records pending browser-local workouts separately so they are not misrepresented as
remote history.

## Verification evidence

- `npm test`: 152 passed logic tests; 1 live RLS probe skipped; 42 UI tests passed.
- `tests/import-postgres.test.js`: embedded PostgreSQL executes canonical schema
  slices, current graph RPC, and the proposed wrapper. It verifies:
  - insert-only retry: identical IDs return `skipped` without calling sync RPC.
  - concurrency: simultaneous identical import requests serialize cleanly at the
    row reservation gate (one returns `imported`, one returns `skipped`).
  - atomic rollback: graph validation errors (e.g. invalid reps) roll back the
    reserved session record completely.
  - owner derivation: authenticated user context is derived exclusively from
    `auth.uid()`, cross-owner IDs are rejected, anon/unauthenticated calls fail.
  - UUID compatibility: case-insensitive UUID string matching (`!~*`) accepts
    canonical UUID representations.
  - session, history, analytics and export field compatibility.
- `tests/workout-csv-import.test.js`: parser/units/date/limits/duplicate/UI-boundary
  behavior including malformed and Unicode fixtures.
- `tests/data-export.test.js` and `tests/dataExportPanel.test.jsx`: archive integrity,
  pagination, ownership, escaping, local pending data, cancellation and retry.
- Authenticated browser export was performed with a non-production account; archive
  metadata and relationships checked without printing personal records.
- Full suite verification: `npm run test:logic` (152 passed, 1 skipped), `npm run test:ui`
  (42 passed), `npm run build` (passed), `npm run typecheck:mobile` (passed),
  `npm run lint` (0 errors, 20 existing mobile warnings).

## Unverified / manual rollout checklist & blockers

1. Obtain and retain representative real Strong and Hevy files for each supported
   app/version/language before expanding compatibility claims.
2. Review the proposed security-definer function, apply it only to an isolated
   Supabase environment, then run two-user REST/RLS and concurrent import tests.
   **Current status: BLOCKED.** No isolated Supabase project or local Docker daemon is
   available in this environment. Live PostgREST exposure and live two-user RLS
   verification cannot be executed locally without risking production databases.
   Keep `VITE_ENABLE_CSV_IMPORT=false` until this gate is closed.
3. Verify `import_workout_graph` appears in PostgREST, then perform a non-production
   browser import and confirm history, Progress analytics and authenticated Coach
   context show the completed imported graph.
4. Verify native/offline import separately; this phase does not bypass SQLite or its
   outbox and does not add a mobile importer.
5. Run a final dependency audit when registry connectivity is available; the current
   environment did not complete a fresh audit request.
