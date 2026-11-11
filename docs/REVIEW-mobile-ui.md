# Independent review: mobile-first UI (`mobile-ui`)

Date: 2026-11-12. Reviewer: Claude Code (Orca worker, task `task_72bd2592a020`). Scope: commits `db0d2e3..b70c8e8` on `mobile-ui`. No application code was changed by this review.

Method: re-ran all seven checks, then drove the app with Playwright (Chromium) in **Pixel 7 emulation with touch** (`devices['Pixel 7']`, CDP `Input.dispatchTouchEvent` for real touch sequences) and at **1440×900**, using the real 19,274,665-byte `Passivki.epub` (2,061 sections). Real-book screenshots stayed in a scratch folder outside the repository. Music import was exercised in the browser against real OPFS with generated ZIPs and file sets.

Emulation is not a phone. Every touch finding below should be confirmed once on the physical Pixel-class device, but the Blocker is deterministic in emulation and has a clear code-level cause.

## Summary

| Severity | Count |
| -------- | ----- |
| Blocker  | 1     |
| Major    | 4     |
| Minor    | 9     |
| Nit      | 9     |

**UX verdict:** the visual and structural redesign is good and close to the spec: a calm library, a full-bleed reader, a well-built TOC, live appearance changes, correct themes and Back handling for sheets. **But the core phone interaction, turning pages by touch, is not reliable yet.** Do not merge until B1 is fixed and confirmed on the device.

## Blocker

### B1. Touch page turns are unreliable: Foliate's own touch pager undoes or swallows the app's turns

- **Where:** `src/reader/gestures.ts:14-23` (snap suppression only when `surface.nodeType === 9`), `src/ui/Reading.tsx:154` (host binding: `bindReadingGestures(node, node)`), `src/reader/gestures.ts:49` (swipes inside the EPUB are left to Foliate), `tests/mobile.spec.ts:67-97` (swipe test uses synthetic `PointerEvent`s only).
- **Failure scenario 1 (deterministic):** open any EPUB on Pixel 7 and tap near the right edge, e.g. x = 392 of 412 (inside the 24 px page margin, the default; up to 48 px with "Поля" = 48). The first tap turns the page. Every later tap there dispatches `reading-gesture: next` (instrumented), yet the page does not move. After the first turn the margin strip is outside the iframe, so the tap is handled by the host binding. That binding does not stop Foliate's paginator `touchend` → `snap(0,0)`, and the 300 ms snap animation scrolls back to the current page. Measured: 0 of 6 repeated taps at x = 392 turned the page. Taps at x = 352 (inside the text column) turned it every time.
- **Failure scenario 2 (emulated swipe):** a real touch swipe (CDP touchStart → 10 touchMove at 16 ms → touchEnd, 200 px) turned forward in 1 of 3 attempts and backward in 0 of 2. A short 80 px swipe was even reported as a `chrome` tap. Swipes inside the EPUB are passed to Foliate's pager, whose velocity snap is fragile. The e2e test never sends touch events, so it never reaches this code path, which explains why it passes.
- **Impact:** on Android Chrome, users tap the right edge or swipe. Both fail intermittently, and the reader seems "stuck" exactly where ReadEra-style readers are most used.
- **Fix:** make one owner for touch paging.
  - Either intercept `touchstart/touchmove/touchend` in capture phase on both the iframe document **and** the `foliate-view`/renderer host, call `preventDefault` + `stopImmediatePropagation`, and call `next()`/`prev()` yourself for taps and for horizontal swipes ≥ 48 px. You can optionally drag the page visually while the finger moves.
  - Or remove the app's tap→`next` for the region Foliate handles, and leave Foliate in sole control there.
  - Add an e2e test that uses CDP touch (`Input.dispatchTouchEvent`) for: 5 consecutive taps at `width - 10`, 5 consecutive taps inside the text column, 3 forward + 3 backward swipes, with `animated` both on and off.

## Major

### M1. Cold start into the last book: Android Back closes the app instead of returning to the library

- **Where:** `src/App.tsx:34-38`.
- **Scenario:** the user reads, closes the tab or PWA, and opens it again. `lastBook` restores the reader with `history.replaceState({ reader })` on the **only** history entry. Back finds no library entry beneath, so Android leaves the app. This is the most common way people reopen a reader on a phone. (Back from a reader reached via the library works: verified.)
- **Fix:** on restore, `replaceState({}, '')` and then `pushState({ reader: last }, '')`, so Back goes to the library first.

### M2. Every successful music import leaves the previous library in OPFS forever

- **Where:** `src/ui/importMusic.ts:114-142`.
- **Scenario:** measured with real OPFS: 4 successful imports (ZIP, nested ZIP, multi-file, ZIP again) left **4** `music-import-*` directories. Only the newest is referenced. A real music library is hundreds of MB, so two or three re-imports on a phone exhaust the quota. After that, every import fails with the generic "Не удалось записать музыку". HANDOFF lists this as follow-up, but it is user-visible data loss of storage, not a nicety.
- **Fix:** after the settings transaction commits, remove the previous `musicRoot` directory if `musicImported` was true. Add a startup sweep that deletes `music-import-*` directories other than the active one; this also cleans up after crashes mid-import.

### M3. ZIP import holds up to ~3 GiB in memory: OOM tab crash on phones

- **Where:** `src/ui/importMusic.ts:16` (`arrayBuffer()` of up to 1 GiB), `:19-39` (`unzip` materialises every entry), `:47` (`new Blob([new Uint8Array(bytes)])` copies each entry again).
- **Scenario:** a 600 MB library ZIP on a Pixel-class Chrome tab. The compressed buffer, the decompressed entries and the Blob copies coexist, and the renderer is killed ("Aw, Snap!") with no error UI. A half-written import directory stays behind (see M2). This is a code-level finding; no 1 GiB fixture was run.
- **Fix:** stream. Read `file.stream()` into fflate's streaming `Unzip`. Validate `library.json`/`ambient.json` first (two passes, or require them as the first entries), then write each referenced entry straight into its OPFS `createWritable()`. At minimum, drop the extra copy (`new Blob([bytes])`), and lower the phone cap until streaming exists.

### M4. In-book search blocks the main thread for seconds per keystroke on a long book

- **Where:** `src/ui/Reading.tsx:65-80`.
- **Scenario:** Pixel 7 emulation with 4× CPU throttle and the real book. Typing a query with no match produced longest tasks of **2,593 ms** ("фыв") and **2,081 ms** ("фывап"). `useDeferredValue` cannot interrupt a synchronous `useMemo` scan of every paragraph with `toLocaleLowerCase` per paragraph. The sheet freezes while typing.
- **Fix:** debounce (~250 ms), scan in chunks with cancellation (`scheduler.yield`/`setTimeout` per ~50 chapters) or in a worker, and pre-lowercase chapter text once per open.

## Minor

1. **The slider seeks on every input event while dragging.** `src/ui/Reading.tsx:272-279`. One 80 px finger drag caused 24 relocations, and each is a section load plus a position save plus a scene update. On a phone this is janky, and the reader lands wherever the finger paused. Fix: show the target chapter title and % while dragging, then commit on `pointerup`/`change`.
2. **Bottom sheets do not close when the dimmed area is tapped.** `src/ui/Sheet.tsx:40-45` closes only when `clientX` is left of the dialog, which suits the desktop right drawer. A tap above the phone sheet does nothing (verified: the dialog stays open). Fix: close when the click is outside the dialog rect on any side.
3. **In-app ← leaves a duplicate history entry.** `src/App.tsx:74-80` uses `replaceState({})`, so the stack becomes `[library, library]`. The next Back on the library visibly does nothing, and the user needs a second Back to leave. Fix: `history.back()` when the current entry is the reader entry the app pushed.
4. **Turns from taps and swipes skip the app's turn animation.** `src/ui/Reading.tsx:145-151` calls the adapter directly; only buttons and keys use `action()`. TXT books therefore get no transition on touch. `prefers-reduced-motion` is also read only when `style()` runs (`src/reader/ReaderView.ts`, `toggleAttribute('animated', …)`), not live.
5. **Desktop keyboard paging stops after clicking an edge arrow.** Focus moves to `.edge-next`, and `pageKey` ignores events from buttons (`src/reader/keyboard.ts:13`). Verified at 1440: clicking the right edge turned the page, but ArrowRight then did nothing. Fix: `tabIndex={-1}` with `onMouseDown={e => e.preventDefault()}` on edge controls, or refocus the host after `action()`.
6. **Completion is never automatic.** `src/ui/Library.tsx:170-177` caps progress at 99 % unless the book is marked manually. The real book on its last section (reader shows 100 %) appears as "99% прочитано", and "Прочитано" stays empty. Fix: mark complete when the last section is reached (or fraction ≥ 0.995), and show 100 %.
7. **Music import reports success even when activation failed.** `src/ui/MusicImport.tsx:15-18`: `music.connect(true)` swallows errors and sets a status, but `setDone(true)` still shows "Библиотека сохранена на устройстве." Fix: have `connect` return a boolean, or rethrow.
8. **10 px UI text on the phone.** `src/ui/mobile.css:294, 576, 600, 817` (status line and several captions). The contrast passes, but 10 px is hard to read at arm's length. Recommend ≥ 12 px for the status line.
9. **Library app bar differs from the spec.** It has a settings icon where the spec's menu should be. The sort button toggles between two orders without showing which one is active (`src/ui/Library.tsx:117-123`). Fix: use a small sort menu with a visible checked state.

## Nit

1. Theme swatches are announced as "Аа День", "Аа Сепия"… (`src/ui/ReadingSettings.tsx:65`). Mark the sample `aria-hidden`.
2. The static `theme-color` `#334d68` (`index.html:13`) flashes before preferences load. Set it from a localStorage mirror inline, or default to the Day colour.
3. Only weight 400 of each reading font is shipped (`src/reader/fonts.ts`), so EPUB headings, bold and italic are synthesized.
4. ZIP entries with a `./` prefix are rejected as "недопустимые пути" (`src/ui/importMusic.ts:6-11`). Consider normalising a leading `./`.
5. Cancelling the desktop folder picker shows "Не удалось открыть библиотеку…" (`src/music/controller.ts` `connect` catch). Ignore `AbortError`.
6. The TOC shows the section index next to the title: "1441 · Глава 1436…" (`src/ui/Contents.tsx:269`). The double numbering is confusing on this book.
7. `.reader-host { touch-action: pan-y }` (`src/ui/mobile.css:485`) disables pinch-zoom on the host, which contradicts DESIGN_MOBILE ("pinch zoom не запрещаем"). The iframe is unaffected.
8. `CAPTURE_UI=1` output is not deterministic: 18 of 204 PNGs changed on a rerun with no code change (restored afterwards). This is harmless, because the captures are not assertions.
9. `Contents` re-filters all 2,061 titles on every scroll render (`src/ui/Contents.tsx:213`). Memoize on `[chapters, query]`.

## What genuinely feels like a good phone reader

- Opening the book is fast and quiet: real 19 MB EPUB imported and first page rendered in **9.9 s** (desktop CPU, emulated Pixel viewport), the same order as the 17.8 s in HANDOFF. No console errors.
- An immersive page with only a thin status line ("Глава · 2 / 23 · 0%"). A centre tap reveals compact top and bottom chrome with 44 px targets; no target under 44 px was found in the library or the chrome; in the Аа sheet only the 22 px wake-lock checkbox, which sits inside a full-width label.
- The TOC is excellent on 2,061 entries. It opens in ~270 ms with 24 DOM rows, scrolls to and highlights the current chapter, and jumps to the very last chapter in ~70 ms. Long Russian titles clamp to two lines without overflow.
- The Аа sheet applies live: size, line height, margins, Literata and justify reach the EPUB iframe at once and **persist across reload**. The reading position is restored exactly after reload.
- Themes are correct end to end. Text, background and `theme-color` change for Day / Sepia / Night / Black. Measured contrast: body ≥ 10:1, secondary/status 5.7–10.4:1, controls 10.6–15.9:1 (all ≥ WCAG AA).
- Android Back closes the top sheet first, then leaves the reader. Settings is full-screen on the phone and closes with Back. Landscape (839×412) shows no horizontal overflow and taps work.
- Library: calm grid with typographic fallback covers, progress, list/grid toggle, FAB, kebab/long-press menu with delete confirmation, and a good empty state. Copy is Russian throughout; no ReadEra name, logo or palette.

## What does not feel right yet

- Page turning by touch (B1): the single most important interaction is unreliable at the screen edge and with swipes.
- Reopening the app straight into the book and pressing Back exits the app (M1).
- Seeking with the slider jumps on every pixel (Minor 1). The dimmed backdrop does not dismiss sheets (Minor 2).
- Search freezes the sheet on long books (M4).
- "Прочитано" never fills by itself (Minor 6).

## Verified OK

- **Checks:** all seven pass (table below).
- **Music import, browser + real OPFS:**
  - Rejected with the previous library left active and no new directory: `../x.opus`, `/x.opus`, `C:/x.opus`, a missing `library.json`, a missing `ambient.json`, missing audio, empty audio, malformed JSON, a non-ZIP file and duplicate basenames.
  - Accepted: a valid ZIP, a nested ZIP with a `__MACOSX` entry, and a multi-file set (basename mapping).
  - Manifest traversal (`"path": "../one.wav"`) is rejected by the schema (unit test).
  - The size cap is checked before the ZIP is read.
  - The desktop folder-picker button is still rendered when `showDirectoryPicker` exists; `pick()` resets `musicImported`.
- **Regressions:**
  - The analysis queue e2e passes (R3 failed-section retry after reload).
  - The music engine and controller unit tests pass; `music.spec` passes, as does `music-import.spec` for both the ZIP and the files path (playback, lock, mini-player, reload).
  - The scene sheet opens on the real book with the neutral profile.
  - `ScenePanel` stays mounted while the sheet is hidden.
  - The analyzer prompt/schema changes in the diff come from the earlier live-validation commits, not this UI work.
- **Code hygiene:**
  - Gesture, popstate, wake-lock and visibility listeners are removed on unmount.
  - Sheet history uses a single entry with a deferred `history.back()`, which survives menu → settings replacement.
  - The wake lock is released on dispose and re-acquired on `visibilitychange`.

## Check results (rerun by reviewer)

| Check                              | Result                                                   |
| ---------------------------------- | -------------------------------------------------------- |
| `npm run lint`                     | Pass                                                     |
| `npm run typecheck`                | Pass                                                     |
| `npm run test`                     | Pass: 98 tests, 13 files                                 |
| `npm run build`                    | Pass; existing 531 kB main-chunk advisory, 52 precache   |
| `npm run test:e2e`                 | Pass: 15 passed, 12 skipped (screenshot matrices gated)  |
| `CAPTURE_UI=1 npx playwright test` | Pass: 27 passed (regenerated PNGs restored, not changed) |
| `npm run test:e2e:prod`            | Pass: 1 passed                                           |
| `npm run format:check`             | Pass                                                     |

The default `test:e2e` passes, but it does not cover touch paging (see B1).

## Skills

- `find-skills` (`.agents/skills/find-skills/SKILL.md`) was read to locate review skills. No new skill was installed: the locally installed `web-design-guidelines` already covers UI review.
- `web-design-guidelines` was used as the rubric for touch targets, Back/dismiss behaviour, reduced motion, overscroll, safe areas and accessible names. It shaped Minor 2, Minor 5, Nit 1 and Nit 7.
- **Real impact:** modest. The skills framed the checklist; they did not find the important problems. All Blocker and Major findings came from driving the real 2,061-section book with real touch sequences, instrumenting gesture events and measuring OPFS state and long tasks.

## Re-review (2026-11-12, after `e9b1c10`, `540c4ed`, `1c52162`)

Same method as the first review: real `Passivki.epub` (19 MB, 2,061 sections) in Playwright Pixel 7 emulation, with real touch through CDP `Input.dispatchTouchEvent`, a fresh dev server, and real OPFS. Scripts and screenshots stayed in a scratch folder outside the repository. The physical-device caveat from the first review still applies.

**Verdict: merge-ready.** The Blocker and all four Majors are fixed and verified independently. No new Blocker or Major was found. Before relying on it daily, do one smoke test on the physical Pixel: paging, Back, and one real music ZIP. That test is a confirmation step, not a merge gate.

### Checks (rerun)

| Check                   | Result                                                         |
| ----------------------- | -------------------------------------------------------------- |
| `npm run lint`          | Pass                                                           |
| `npm run typecheck`     | Pass                                                           |
| `npm run test`          | Pass: 102 tests, 13 files                                      |
| `npm run build`         | Pass (existing chunk-size advisory)                            |
| `npm run test:e2e`      | Pass: 22 passed, 12 skipped (`CAPTURE_UI` screenshot matrices) |
| `npm run test:e2e:prod` | Pass: 1 passed                                                 |
| `npm run format:check`  | Pass                                                           |

### Finding status

- **B1 — fixed.** Real book, CDP touch:
  - 20/20 consecutive taps at x = W−10 went forward.
  - 20/20 taps at x = 10 went back, returning exactly to the starting page.
  - 5/5 taps at x = W−30, y = 30 %, and 5/5 inside the text column.
  - Swipes: 5/5 forward 200 px, 5/5 back 200 px, 3/3 fast 80 px, 3/3 slow 160 px.
  - A vertical swipe does not turn the page. A centre tap shows the chrome and a second one hides it.
  - `gestures.ts` now owns touch in capture phase on both the EPUB document and the host, so Foliate's snap no longer races the turn.
- **M1 — fixed.**
  - A fresh tab in the same profile restores the last book with state `{reader}` on top of a library entry, and Back goes to the library.
  - A reload keeps the same history length, and Back still goes to the library.
- **M2 — fixed.** Real OPFS:
  - Three successful imports leave one `music-import-*` directory.
  - A traversal ZIP is rejected and keeps that directory.
  - A planted orphan directory is removed by the startup sweep, and the active library still resolves.
  - Two concurrent imports both succeed and leave one directory (Web Lock).
- **M3 — fixed at app level.** I generated a 608 MiB stored ZIP (4 × 150 MiB audio) and imported it in Chromium.
  - Renderer peak private memory was **184 MB**, with a 54 MB JS heap. Before the fix the renderer held the whole archive plus copies.
  - The inspection pass alone peaked at 133 MB in the renderer.
  - All 638 MB were stored, in one directory.
  - See the residual risk below about the browser process.
- **M4 — fixed.** 4× CPU throttle, real book.
  - No-match queries: longest task **86 ms** ("фыв") and 0 ms ("фывап"), against 2,593 / 2,081 ms before.
  - The first cold scan takes 6.8 s end to end, but the UI stays responsive and shows "Ищем…".
  - Typing "чжэнь" at 120 ms per key: longest task 134 ms, 18 results.
- **Minor 1 — fixed.** During a real touch drag on the slider the position does not change, and the caption shows the target chapter and %. On release the reader navigates there. A single tap on the track also navigates.
- **Minor 2 — fixed.** A tap above the Аа bottom sheet closes it.
- **Minor 3 — fixed.** In-app ← (after opening and closing the TOC) goes to the library with `history.go`, and no duplicate entry is created.
- **Minors 4–9 and the cheap Nits — fixed or accepted as described in HANDOFF.** I spot-checked these by code reading:
  - the shared animation path;
  - edge buttons with `tabIndex=-1` and mousedown prevented;
  - auto-completion;
  - `connect()` returning a boolean;
  - the sort and app menus;
  - TOC numbering removed and the TOC filter memoized;
  - 700-weight and italic font faces.

### Residual risk (not a merge blocker)

- **The browser process grows during large OPFS writes.**
  - During the 608 MiB import, Chromium's _browser_ process (not the renderer) peaked at about 1.0 GB private memory.
  - Selecting the file without importing: 20 MB. Unzip with no writes: 28 MB.
  - A plain OPFS copy of the same file with 64 KiB `createWritable().write()` calls, with no app code involved: 1.57 GB.
  - So this comes from Chromium's writable-stream implementation, not from the app. It was measured on Windows headless Chromium and may differ on Android. Check it on the Pixel with a realistic library ZIP.
  - If it shows up there, try writing larger Blob slices per call, or closing and reopening writables every N MB.

### New findings from the fixes

Minor:

1. **Large music imports are slow and show no progress.** The 608 MiB archive took **137 s** on a desktop CPU, because it is decompressed twice in 16 KiB slices (`src/ui/importMusic.ts:144-151`, two calls at `:258`/`:265`). On a phone that can be several minutes behind a static "Импортируем библиотеку…". Fix: show bytes processed / total, and use larger slices (for example 256 KiB) for pass 1, which only counts audio bytes.

Nit:

1. `touchend` `preventDefault()` during an in-progress scroll logs the Chrome intervention "Ignored attempt to cancel a touchend event with cancelable=false…" (`src/reader/gestures.ts:69`). Check `e.cancelable` first.
2. The slider preview % is section-based: "Глава 1152 … 56%". After release the reader shows the fraction-based "48%" (`src/ui/Reading.tsx`, progress caption). The jump in numbers looks odd; show the chapter only, or use the same fraction estimate.
3. Auto-completion at `fraction ≥ 0.995` (`src/ui/Reading.tsx`, relocate callback) can mark this 2,061-section book "Прочитано" several short chapters before the end. Prefer the last-section/last-page rule alone.
4. The sort choices put a literal "✓ " in their accessible name next to `aria-pressed`. Make it `aria-hidden`. The library overflow menu currently holds a single item ("Настройки").

**Regressions:** none found. The analysis queue, scene sheet, music engine and controller, and both music-import e2e paths pass. Desktop keyboard paging after an edge click is covered by the new e2e. The only console error is the intervention warning above.
