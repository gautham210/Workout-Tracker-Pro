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
