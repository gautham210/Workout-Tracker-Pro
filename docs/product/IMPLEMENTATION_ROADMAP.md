# Safe implementation stages

1. P0: preserve baseline; fix stale queue acknowledgements and corrupt-queue overwrite;
   add delayed-response regression tests. No schema changes.
   **Implemented and regression-tested** for web and native queue engines. Native
   account-switch scheduling also fixed. Full Android lifecycle remains unverified.
2. P1: implement authenticated, paginated CSV export with manifest, explicit safe
   fields, local unsynced coverage, spreadsheet escaping and round-trip tests on
   web/native. No AI dependency or subscription gate.
3. P1: obtain real Strong/Hevy export samples; detect only proven headers; preview,
   deterministic deduplication, confirmation and graph-level atomic imports.
4. P2: validate previous performance, warmups/rest/plate calculations and accessible
   exercise media fallbacks. Audit image rights before adding assets.
5. P3: strengthen existing Coach-to-builder handoff and explainable progression,
   preserving server quotas and explicit user confirmation.
6. P4: targeted analytics/accessibility improvements, no replacement UI architecture.
7. P5: full checks and preview QA. Production changes excluded.

Completed stages must carry actual command results. Work not implemented remains
open; a roadmap is not a completion claim. Live tests require an isolated authorized
environment. Do not use production users or production migrations for convenience.
