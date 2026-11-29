# Workout Tracker Pro — UX, Accessibility & Motion Guidelines

**Aesthetic Direction:** Light-mode Liquid Glass palette (`#f8fafc` base surfaces, high-contrast ink hierarchy, tactile spring feedback, and restrained blur reserved for floating chrome rather than dense scrolling lists).

---

## 1. Visual Design System & Token Consolidation (`src/index.css`, `src/product.css`, `src/product/dataExperiences.css`)

- **Light-Mode Token Source of Truth:** Consolidated `:root` CSS variables around the active light-mode palette (`#f8fafc`), aligning documentation and runtime tokens cleanly.
- **Typography Readability Floor:**
  - Fixed compressed display headings (`line-height: 1.05`).
  - Raised micro-text across labels and metadata to `>= 11px` (`10px` reserved strictly for compact pill badges).
- **Mobile Touch & Input Ergonomics:**
  - Enforced `>= 40px` minimum interactive touch targets on action buttons, set tags, and navigation items.
  - Applied mobile `16px` input font-size rule to prevent unintended iOS Safari viewport zoom on focus.
- **Responsive Breakpoints (`320px`+):** Fixed Dock wrapping/clipping at `320px` width and refined `.nutrition-summary` into a balanced 2-row layout on narrow viewports.
- **Animation Definition Parity:** Defined previously missing `@keyframes messageArrival` and `product-rise` keyframes referenced by chat and experience views.

---

## 2. Accessibility (WCAG & Screen Reader Parity)

- **Focus-Trapped Dialogs (`src/product/Sheet.jsx`, `ConfirmSheet.jsx`):** All modal/bottom sheets trap keyboard focus inside the dialog, label/describe dialog content (`aria-describedby`), focus `Cancel` on `danger` confirmations, restore focus on dismiss, and support Escape dismissal.
- **Single Landmark & Accessible Semantics (`AppShell.jsx`, `Dock.jsx`, `Counter.jsx`, `ProfileExperience.jsx`):**
  - Replaced nested `<main>` landmarks across all child web experience views so `AppShell` owns the single semantic `<main>`, and restored visible `:focus-visible` outlines.
  - Updated `Dock.jsx` navigation links to include `(workout in progress)` status in the link label (`aria-hidden` status dot).
  - Added `sr-only` accessible text in React Bits `Counter.jsx`.
  - Implemented explicit ARIA `role="switch"` / `aria-checked` states for settings toggles in `ProfileExperience.jsx`, plus password visibility eye toggles in `LoginExperience.jsx` and `mobile/app/sign-in.tsx`.
- **Visible Feedback & Error Boundaries:**
  - Fixed `HoldButton` single-tap accidental trigger bug in `WorkoutExperience.jsx`.
  - Fixed `[object Object]` error stringification and raw UTC date confusion in `ImportExperience.jsx` and `mobile/app/settings.tsx`.
  - Added `NutritionExperience.jsx` save confirmation notices and explicit backdating / edit / delete affordances.
  - Added route-level `<ErrorBoundary>` (`src/App.jsx`) and mobile `RootErrorBoundary` (`mobile/app/_layout.tsx`).

---

## 3. Reduced Motion Policy (`prefers-reduced-motion`)

- **Web Motion Components (`src/product/Counter.jsx`, `AnimatedList.jsx`, `GlassSurface.jsx`):** Subscribe to Framer Motion `useReducedMotion()`, bypassing kinetic spring translations/scales when the user prefers reduced motion.
- **Mobile Skeletons (`mobile/components/MetricSkeleton.tsx`):** Query native `AccessibilityInfo.isReduceMotionEnabled` and render static placeholders when reduced motion is enabled.
- **Usage Rule:** Motion must reinforce spatial hierarchy (sheet entry, PR celebration feedback, active workout indicator) and must never block immediate data entry between sets.
