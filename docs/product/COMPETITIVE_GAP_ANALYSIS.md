# Competitive gap analysis — 2026-10-22

Published features are not hands-on reliability verification. Liftoff here means
Liftoff Ranked Gym Workouts, not similarly named Lifto or Obsidian plugins.

Primary sources:

- [Strong](https://www.strong.app/): logging, CSV export, timers, RPE, charts,
  measurements, warm-up calculator and health integration.
- [Strong plate calculator](https://help.strongapp.io/article/169-plate-calculator): PRO feature.
- [Hevy import/export](https://help.hevyapp.com/hc/en-us/articles/38001424401943-How-to-Import-Strong-App-CSV-Files-and-Export-Your-Data-in-Hevy): workout/measurement exports and Strong import.
- [Hevy import limitations](https://www.hevyapp.com/import/strong/): routines and superset relationships do not transfer.
- [Fitbod offline](https://help.fitbod.me/hc/en-us/articles/360006572594-Can-I-use-Fitbod-without-an-internet-connection): local workout generation, cached media and later synchronization; some features need connectivity.
- [Fitbod FAQ](https://fitbod.me/faqs/): recommendations based on history/equipment/goals (vendor claims, not clinical recovery validation).
- [JEFIT FAQ](https://www.jefit.com/support/faq): programming and personalized training capabilities.
- [JEFIT publisher listing](https://apps.apple.com/am/app/jefit-gym-workout-planner/id449810000): catalog demonstrations, plans, tracking, social and watch integrations (publisher claims).
- [Liftoff](https://info.liftoffrank.com/ai-workout-tracker): ranked logging, streaks and AI/analytics offerings (vendor claims).

| Category | WTP assessment | Priority / rationale |
|---|---|---|
| Logging | Implemented, needs usability verification | P0 preserve logger |
| Routines/programming | Partial; profile splits and builder | P2 no speculative rewrite |
| Previous performance/history | Implemented, needs polish | P2 |
| Rest/set types | Rest/warmup present; not all competitor types | P2 |
| RPE/RIR | Implemented, validation tests | Preserve |
| Warmup/plates | Calculator gap worth investigating | P2 |
| PR/e1RM | Implemented, domain tests | Preserve/test edge cases |
| Volume/consistency/muscles | Implemented; runtime unverified | P4 |
| Measurements/photos | Metrics implemented; photos not established | Photos deferred for privacy/storage |
| Demonstration media | Limited coverage/provenance unverified | License audit before expansion |
| Adaptive recommendations | Partial deterministic/AI paths | P3 verify evidence/handoff |
| Recovery guidance | No measured recovery | Do not invent percentages |
| Actionable Coach | Existing structured handoff | P3 improve rather than replace |
| Import/export | CSV gap; text import exists | P1 data ownership |
| Offline/transparency | Implemented but race identified | P0 durability before new features |
| Backup/recovery | Local persistence; export gap | P1; restore not verified |
| Accessibility | Existing mobile-oriented UI | Interaction audit pending |
| Privacy/account | Auth/RLS code and tests | Live isolation NOT VERIFIED |
| Native functionality | Expo SQLite/SecureStore | Android runtime NOT VERIFIED |
| Nutrition | Existing scanner/log/targets/conversation | Preserve; provider tests not live proof |

Differentiation should be reliable offline logging, portable data and actionable
coaching, not copied social rankings. Exact competitor CSV headers were not
established by these help pages; require authentic samples before claiming support.
This is an initial evidence map, not an exhaustive hands-on competitor review.
