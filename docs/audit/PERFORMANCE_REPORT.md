# Workout Tracker Pro — Performance Report

**Scope:** Bundle splitting, client caching & DB query batching, GPU/compositor rendering cost on web & mobile, network cancellation, and measurable build outputs.

---

## 1. Web Bundle Splitting (`vite.config.js` & Route Chunking)

Removed dead `@hugeicons/*` and `Stepper.jsx`/`.css`, moved `PromptBar.jsx` to `lucide-react`, and configured Vite `manualChunks` separating stable vendor libraries from lazy route chunks:
- `vendor-react` (`219.33 kB` / gzip `70.24 kB`)
- `vendor-supabase` (`186.44 kB` / gzip `48.46 kB`)
- `vendor-motion` (`130.67 kB` / gzip `42.76 kB`)
- `vendor-icons` (`23.46 kB` / gzip `8.60 kB`)
- Main application entry chunk: `31.22 kB` / gzip `11.82 kB` (`dist/index.html` `1.61 kB` / gzip `0.69 kB`).
- Full web production build (`vite v8.4.0`) completes in `1.86s` (`2177` modules transformed).

*(Note: Individual chunk hashes and byte sizes are verified in the release report build output.)*

---

## 2. Data Fetching, Caching & Query Elimination

### Web (`src/product/trainingData.js`, `src/product/useExerciseCatalog.js`)
- **Catalog & Per-User 60s Session Cache:** `trainingData.js` and `useExerciseCatalog.js` deduplicate and cache catalog metadata and per-user workout sessions for `60s`, invalidated explicitly via the `'wtp:sessions-changed'` custom event when workouts are saved, edited, imported, or deleted.
- **Abort Handling & Bounded AI Waits:**
  - `NutritionExperience.jsx` cancels in-flight image/meal analysis cleanly on unmount using `AbortController` and `AbortSignal.any`.
  - `src/product/useChatThread.js` enforces a `45s` client timeout while `api/ai-chat.js` enforces a `22s` shared server deadline across retry attempts so hung upstream NIM/OpenAI calls fail predictably without stalling UI state.
  - `ProfileExperience.jsx` skips unnecessary network fetches when opened in settings-only mode.

### Mobile (`mobile/lib/db.ts`, `mobile/lib/supabase.ts`, `mobile/lib/api.ts`)
- **N+1 Query Elimination (`getPreviousPerformance`):** Replaced per-exercise SQL queries with a 2-query batched lookup in `mobile/lib/db.ts`.
- **Serialized SQLite Writes (`withWriteLock`):** Eliminates concurrent write lock contention / `SQLITE_BUSY` hazards during simultaneous outbox sync and active-set saves.
- **Parallel SecureStore Reads:** `mobile/lib/supabase.ts` reads chunked JWT payloads concurrently via `Promise.all` instead of sequential `await` loops.
- **Request Cancellation:** `mobile/lib/api.ts` accepts `AbortSignal` (wiring `PlanChat.tsx` "Stop" cancellation) and preserves error `{ cause }`.

---

## 3. Rendering & Compositor Improvements

- **Removed Expensive Repeating Glass Blur:** Removed per-card `backdrop-filter` from repeating list rows in `src/product.css`, preserving glass surfaces only on fixed/floating overlays (Dock, modals, sheets) to reduce scroll frame drops on mobile Safari and Android WebView.
- **Scroll Lookup Without Linear Ref Scans:** Updated `HistoryExperience.jsx` to look up target sessions by ID directly, resolving React ref lint issues and simplifying render paths.
- **Database Index Addition (`supabase/proposed/20261127000000_schema_and_metrics_hardening.sql`):** Added `session_exercises_exercise_id_idx` to eliminate sequential scans on exercise-history joins and analytics lookups.

---

## 4. Mobile Metro / Hermes Export Size

Verified via `npx expo export --platform android`:
- Bundled `3373` modules in `86325ms`
- Hermes bytecode bundle (`_expo/static/js/android/entry-7d641db64f5bd7bd0621531e2815d0e6.hbc`): `6.1MB` across `32` bundled assets.
