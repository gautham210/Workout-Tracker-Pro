# Regression baseline — 2026-10-22

Starting checkout: clean `verification/p0-gates`, `a06a4e8`. Work isolated on
`codex/competitive-data-ownership`. README identifies main as production; local
master differs. Remote deployment configuration has NOT BEEN VERIFIED or changed.

Before implementation: logic tests 128 passed, one live RLS test skipped.
UI baseline: 24 passed; two suites failed to import because Vitest temporary
client files were missing (ENOENT). Rerun required before blaming application code.
Lint: zero errors, 20 existing warnings, primarily native React hooks.
Mobile TypeScript and web production build passed at baseline.

Live RLS, Android restart recovery, deployed AI and production parity remain
NOT VERIFIED. No production credentials, schemas or deployment settings changed.

## Priority risks found in executable code

- Web pendingSync acknowledges by workout ID, potentially deleting a newer edit
  queued during an in-flight request. Failed stale requests also overwrite retry metadata.
- Native sync acknowledges by ID/user only, potentially marking newer payloads synced.
- Corrupt web queue reads as empty; enqueue can overwrite the recoverable raw value.
- A successful remote response is not sufficient if local queue cleanup fails.

Regression tests must exercise delayed responses and replacement queue entries,
not merely assert source strings. Competitor import requires verified sample schemas.

## P0 checkpoint

Implemented version-aware acknowledgements on web/native; stale failures cannot
poison new payloads. Web retry triggers share one in-flight run per storage/user.
Native account changes drain the correct owner's queue and no longer revive the
previous owner's status. Corrupt web queue writes fail without overwriting raw data.

Verification: `npm test` outside the sandbox: 136 logic passed, one live RLS test
skipped; 34 UI passed. `npm run lint`: zero errors, same 20 existing warnings.
`npm run typecheck:mobile` and `npm run build`: passed. New native tests execute
the actual sync module with real in-memory SQLite and a controlled network transport.
This does not substitute for Android process-kill/restart testing.

The sandbox UI ENOENT failures disappeared when the same test command ran outside
the sandbox. No test assertions, CI settings, or test selection were weakened.

Root `npm audit --omit=dev`: zero advisories. Native baseline: 27 advisory-affected
packages (6 moderate, 20 high, 1 critical, including transitive effects). The critical
shell-quote finding is in development tooling, not proof of remotely exploitable
application code. Targeted compatible updates are being reviewed separately.

Remaining scope: multi-tab web coordination is not covered by the in-process lock;
large data export/import, complete runtime feature QA and native process recovery
remain open. No live AI/RLS/production readiness claim is made.

## CSV portability checkpoint — 2026-10-22

Web Settings now exposes an authenticated export and a Strong/Hevy CSV import
preview. A real browser export from a non-production signed-in account downloaded
an archive whose manifest counts, headers, units, dates, ownership consistency and
session/exercise/set references were independently checked without reporting its
private records. Browser import submission was intentionally not performed.

`npm test` outside the sandbox passed **152 logic tests**, skipped **one explicitly
live/disposable-RLS-only probe**, and passed **42 UI tests**. The import tests cover
RFC 4180 quoting/Unicode, limits, malformed values, explicit dates/timezones,
Strong/Hevy unit variants, incomplete workouts, mappings, preview/confirmation,
cancellation, account change, retry identities, no-update fallback and UI recovery.
An embedded PostgreSQL test executes the actual canonical workout graph SQL plus
the proposed insert-only wrapper to prove atomic rollback, owner separation,
idempotent skip behavior, concurrency serialization (twin import requests serialize
cleanly to one `imported` and one `skipped`), case-insensitive UUID string format
compatibility (`!~*`), history/analytics visibility and export compatibility.

The same checkpoint also passed `npm run build` and `npm run typecheck:mobile`.
`npm run lint` completed with zero errors and the pre-existing 20 mobile warnings;
no lint rule or assertion was disabled for this phase. A fresh root production audit
had previously reported zero advisories; a later retry could not reach the npm audit
endpoint from this environment, so that earlier result is not a fresh audit proof.

This is not remote RLS or live import proof. `import_workout_graph` is under
`supabase/proposed/`, outside migration history, and has not been pushed or applied.
Live browser import, Android import/offline integration, production parity and
cross-user REST/RLS verification remain NOT VERIFIED and BLOCKED because no isolated
Supabase project or local Docker daemon is available in this environment.
