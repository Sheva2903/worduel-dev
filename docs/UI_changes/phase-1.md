# UI Changes — Phase 1

- **Phase:** `1.1`
- **Last updated:** `2026-12-10`
- **Scope:** UI/UX minimalism polish, tactile interactions, free-cursor tile editing, fixed keyboard layout, offline word definitions, and SDK 58 native build compatibility fix.

> **Versioning convention:** Minor follow-up adjustments to this UI pass are appended as `Phase 1.1` (with updated date) inside this file. Major feature or structural redesigns start a new `phase-2.md` file in `docs/UI_changes/`.

## Summary of Changes

1. **Brightened Warm-Paper Color Palette (~15–20% lighter)**
   - Refined surface, border, keyboard, and tile colors in `apps/mobile/theme.ts` (`bg: #F5F2EB`, `white: #FCFBF8`, `soft: #EBE6DC`, `accent: #3B7157`, `green: #3F7C5F`, `yellow: #A87B2E`, `gray: #7D8882`, `keyBg: #E6E1D7`) and aligned hardcoded tones in `apps/mobile/styles.ts`.
   - Kept `ink` (`#27302A`) dark to preserve crisp readability and calm minimalism without harsh contrast.

2. **Home Navigation Hover/Press & Transition Delay**
   - Updated `AnimatedNavButton` in `apps/mobile/App.tsx` for *Continue/Play solo*, *Play with a friend*, and *Your puzzle journal*.
   - Replaced the left-to-right wipe with a uniform full-button green color fade (`180ms`) on hover or press, followed by a `600ms` pause before screen transition (with double-tap locking and clean state reset on return).

3. **Single-Line `ENTER` Key & Native Haptic Feedback**
   - Adjusted `keyWide` proportions (`flex: 1.65`, `maxWidth: 66`, reduced row gap) and added `numberOfLines={1}` + `adjustsFontSizeToFit` on `Key` text in `apps/mobile/components.tsx` so `ENTER` never wraps on narrow mobile viewports.
   - Added `expo-haptics` (`apps/mobile/haptics.ts`) with `Platform.OS !== 'web'` guards for key taps (`Light`), valid submissions (`Medium`), wins (`Success`), and invalid/blocked actions (`Warning`).

4. **Cleaner Tiles, Typing Zoom-Down & Sequential Flip**
   - Removed the corner status glyphs (`✓`, `~`, `×`) from visual tiles in `apps/mobile/components.tsx` while keeping full `accessibilityLabel` descriptions for screen readers.
   - Changed letter entry animation to zoom down from `1.16 → 1` (`130ms`) with a bold `2.2px` ink border on filled tiles.
   - Added a staggered `rotateX` flip reveal (`95ms` delay per column) when submitting a guess.

5. **Fixed Keyboard Position & "View letter feedback" Popup (All 3 Modes)**
   - Moved `GuessFeedback` above `Keypad` inside a fixed-height `keypadUtilityBar` across **Solo**, **Practice Duel (`match`)**, and **Live Duel (`liveDuel`)**, keeping the keyboard stationary from 0 guesses onward.
   - Converted `GuessFeedback` into a centered `Modal` popup with a subtly dimmed backdrop (plus web backdrop blur) and a Close button.

6. **Free-Cursor Editing Across All 5 Tiles**
   - Added slot-based draft helpers in `apps/mobile/draft.ts` and updated `isSoloGame` validation in `apps/mobile/storage.ts` (`/^[A-Z ]{0,5}$/`) to persist sparse drafts safely.
   - Players can tap any tile directly on the active row or use the two `‹` / `›` buttons positioned above `I, O, P` on the keyboard (and `ArrowLeft`/`ArrowRight` on desktop web).
   - Active tile displays a blinking cursor indicator (vertical bar when empty, bottom underline when filled) and supports in-place replacement or deletion.

7. **Green Completed Words in Journal**
   - Updated `journalAnswer` in `apps/mobile/styles.ts` and `apps/mobile/App.tsx` to render completed answer words in `C.green` for both wins and losses, visually separating them from mode and date metadata.

8. **Offline Word Definitions (2,315 Answer Words)**
   - Added `packages/shared/src/definitions.json` covering 100% (`2,315 / 2,315`) of `answers.json` (including `demoAnswer`) and exported `getWordDefinition` from `packages/shared/src/dictionary.ts`.
   - Displayed full concise definitions under the answer word on the **Result** and **Journal Entry** screens, and a 1-line truncated preview beneath each green word in the **Journal** list.

## Files Touched

- `packages/shared/src/definitions.json`, `packages/shared/src/dictionary.ts`
- `apps/mobile/package.json`, `apps/mobile/theme.ts`, `apps/mobile/styles.ts`, `apps/mobile/haptics.ts`, `apps/mobile/draft.ts`
- `apps/mobile/components.tsx`, `apps/mobile/App.tsx`, `apps/mobile/LiveDuel.tsx`, `apps/mobile/storage.ts`
- `apps/mobile/game.test.mjs`, `apps/mobile/storage.test.mjs`
- `docs/UI_changes/phase-1.md`

---

## Phase 1.1 (`2026-12-10`) — Android APK Startup & SafeAreaView Fix

- **Issue:** Release Android APK crashed immediately on launch with `Error: Cannot find native module 'ExpoSQLite'` caused by a native ABI mismatch (`NoSuchMethodError` on `SharedObjectRegistry.register` between `expo-modules-core@58.0.28` / `expo@58.0.21` and `expo-sqlite@58.0.17`). Additionally, iOS Expo Go emitted a deprecation warning for `SafeAreaView` from `react-native`.
- **Fix:**
  - Aligned Expo SDK 58 packages via `npx expo install --fix` (`expo@~58.1.2`, `expo-modules-core@58.2.1`, `expo-sqlite@~58.0.18`, `expo-secure-store@~58.0.4`, `expo-status-bar@~58.0.6`, `react-native@0.88.2`) and registered `expo-secure-store`, `expo-sqlite`, and `expo-status-bar` in `apps/mobile/app.json` (`plugins`).
  - Installed `react-native-safe-area-context@~5.11.1` and migrated `App.tsx` to use `SafeAreaProvider` and `SafeAreaView` from `react-native-safe-area-context`.
