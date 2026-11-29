# Feature inventory

Status describes evidence, not production certification. Existing routes are preserved.

| Feature | Web implementation / route | Native implementation | Evidence / status |
|---|---|---|---|
| Auth | AuthContext, /login | AuthContext, SecureStore | API tests; live UNVERIFIED |
| Home | HomeExperience / | tabs/index | Real training data; runtime UNVERIFIED |
| Logger | WorkoutExperience /workout | active workout, SQLite db.ts | Draft/graph tests; PARTIAL verification |
| Library | LibraryExperience /library | exercise catalog | Catalog tests; WORKING at unit level |
| History | HistoryExperience /history | tabs/history | Pending/history UI tests; PARTIAL |
| Analytics | ProgressExperience /progress | analyticsHooks | Analytics tests; PARTIAL |
| Body metrics | BodyMetricsExperience /bodyweight | metrics screens | Calculator tests; live persistence UNVERIFIED |
| Nutrition | NutritionExperience /nutrition | tabs/nutrition | Scan tests; live provider UNVERIFIED |
| Nutritionist | NutritionistExperience /nutritionist | nutrition/chat | Authenticated AI; live UNVERIFIED |
| Coach | CoachExperience /ai-coach | coach | Handoff/matching tests; PARTIAL |
| Insights | InsightsExperience /insights | insights | Data-derived presentation; live UNVERIFIED |
| Text import | ImportExperience /import | settings import | Preview tests; PARTIAL |
| Athlete | AthleteSpaceExperience /community | profile | Private statistics; runtime UNVERIFIED |
| Settings | ProfileExperience /settings, /profile | settings.tsx | Preferences/signout; runtime UNVERIFIED |
| Offline queue | pendingSync.js | db.ts, sync.ts | In-flight edit race BROKEN at baseline |
| Complete CSV export | Settings data export panel; authenticated paginated CSV ZIP + manifest | No first-class native export | Web unit/UI and one authenticated non-production download verified; native MISSING |
| Strong/Hevy CSV import | Settings preview, mapping and confirmation behind `VITE_ENABLE_CSV_IMPORT`; safe commit waits for insert-only RPC | No native CSV import | Parser/UI/isolated PostgreSQL verified; default production gate is off because remote RPC is unapplied and live commit NOT VERIFIED/BLOCKED |

Server contracts: authenticated ai-chat, parse-workout, parse-food; canonical SQL
and later migrations define workout graph RPC, ownership policies, quotas, athlete
metrics and food entries. Web and native share these contracts. Never apply a
migration to production during this task.

Exercise assets: shared catalog/scene mappings plus bundled movement images.
Coverage and redistribution provenance require a separate verified asset inventory;
the existence of an image is not proof of a commercial license.
