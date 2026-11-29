# Safe implementation stages

1. P0: preserve baseline; fix stale queue acknowledgements and corrupt-queue overwrite;
   add delayed-response regression tests. No schema changes.
   **Implemented and regression-tested** for web and native queue engines. Native
   account-switch scheduling also fixed. Full Android lifecycle remains unverified.
2. P1: implement authenticated, paginated CSV export with manifest, explicit safe
   fields, local unsynced coverage, spreadsheet escaping and round-trip tests on
   web/native. **Implemented on web and browser-QA verified for one authenticated
   non-production account.** Native export remains out of scope.
3. P1: support a deliberately narrow Strong/Hevy CSV import subset: local parsing,
   explicit timezone/unit/set-type choices, catalogue mapping, invalid-workout
   blocking, preview, confirmation and deterministic identities. **Implemented and
   isolated-PostgreSQL tested.** The required insert-only RPC is proposed only and
   has not been applied to any remote database; live import is correctly blocked
   until a separately reviewed rollout.
4. P2: validate previous performance, warmups/rest/plate calculations and accessible
   exercise media fallbacks. Audit image rights before adding assets.
5. P3: strengthen existing Coach-to-builder handoff and explainable progression,
   preserving server quotas and explicit user confirmation.
6. P4: targeted analytics/accessibility improvements, no replacement UI architecture.
7. P5: full checks and preview QA. Production changes excluded.

See [CSV portability implementation](CSV_PORTABILITY_IMPLEMENTATION.md) for source
schemas, mapping rules, limits, test evidence and rollout requirements. Completed stages must carry actual command results. Work not implemented remains
open; a roadmap is not a completion claim. Live tests require an isolated authorized
environment. Do not use production users or production migrations for convenience.
