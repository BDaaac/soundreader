# Mobile reader v2

## Review and phone-reference revision

The current design supersedes the original chrome and Settings layout below. Four user-provided phone references were inspected and applied: text-only reading with thin chapter progress, a slate top toolbar/book metadata/brightness row and bottom seek panel, a compact anchored dark appearance popover, and library cards with first-page thumbnails. General Settings is a root list leading to autosaving subpages. Persistent speech controls are the sole exception to hidden reading chrome while narration is active.

See [REMEDIATION_UI_V2.md](REMEDIATION_UI_V2.md) for the complete review disposition and per-screen matches/differences. Settings no longer needs a global Save, speech continues between chapters, selection floats by its range with four saved colours, and bookmark state checks the visible text range after reflow. Reference screenshots containing book text remain local and uncommitted.

## Intent and visual direction

Android Chrome is the primary surface. All seven local ReadEra references were inspected: the useful patterns are book-first list rows, a persistent bookmark target, native selection, a unified book panel and a separation between reading and configuration. References remain untracked in `.local/readera-ref/`.

Keep SoundReader's indigo identity: Day canvas #f8f9fc, ink #202839, Night canvas #192131, Night ink #e5e9f2, Sepia #f3e8d3, Black #000000. Reuse existing accent and surface tokens. Golos Text is the UI face; PT Serif, Literata and Golos remain reading options. Text is left aligned by default, with optional justification and Russian hyphenation. Lists use quiet dividers and compact metadata; controls have at least 44px touch targets. Book covers carry the visual emphasis.

## Feature parity (implementation checklist)

| Reference pattern             | SoundReader implementation                                                                                         | Status                                      |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| Library list + quick actions  | Default list; favourite, planned, completed, collections, details                                                  | Done                                        |
| Navigation drawer             | Reading, all, favourites, planned, completed, authors, series where available, collections, formats, trash; counts | Done                                        |
| Collections and trash         | IndexedDB collections, reversible deletion, explicit empty action                                                  | Done                                        |
| Book details                  | Metadata, size, progress, time, annotation counts                                                                  | Done                                        |
| Selection popup               | Native handles; copy, quote, note, Web Share/copy fallback                                                         | Done                                        |
| Persistent highlighted quotes | Chapter text offsets and EPUB CFI, Dexie records, reapply on load                                                  | Done                                        |
| Bookmark ribbon               | Current position toggle, jump/delete in book panel                                                                 | Done                                        |
| Book panel tabs               | Contents (existing virtualization), bookmarks, quotes and notes                                                    | Done                                        |
| Reader settings               | Page/scroll, weight, size, leading, margins, font, justification, themes, wake lock                                | Done                                        |
| Reading navigation            | Preserve existing center/edge/swipe and Back behavior                                                              | Verified by existing touch/Back regressions |
| Settings split                | Reading/appearance, analysis, music, storage on full-screen page                                                   | Done                                        |
| Scene sheet                   | Current scene and playback only, settings link, mini-player                                                        | Done                                        |
| In-book search                | Existing chapter search                                                                                            | Existing; exact match highlighting optional |

## Navigation

Library → drawer → filtered library / collections / trash.
Library → book details → reader.
Reader → book panel (contents / bookmarks / quotes) → anchored location.
Reader → appearance; reader → scene/playback → settings.
Library → settings. Android Back closes a panel before leaving the reader.

## Phone wireframes

```text
LIBRARY                     DRAWER
☰  Все книги       ⌕ ⋮       SoundReader
Книг: 8       sort / grid    Читаю сейчас        2
┌cover┐ Название             Все книги           8
│     │ Автор               Избранное           3
└─────┘ EPUB · 240 КБ        Буду читать         2
        ━━━━━─── 64%        Прочитано           1
        ☆  ◷  ✓  +  ⋮       Авторы / Серии
────────────────────────    Коллекции / Форматы
                 + книга    Корзина             1

READER                      BOOK PANEL
                       ♧    ← Название книги
  Текст книги…              Содержание Закладки Цитаты
  [выделенный текст]        «Сохранённый фрагмент…»
  Копировать Цитата         Моя заметка          ⋮
  Заметка Поделиться        ─────────────────────
  …                         Переход по нажатию
      1 из 4 · 12%     ☰

SETTINGS                    SCENE / MUSIC
← Настройки                 Настроение / место
Чтение / Внешний вид        Напряжение ━━━━━
Анализ сцен (Gemini)        Карта главы ▁▃▅▂
  ключ, модель, согласие    Окружение
  статус, импорт, повтор   ▶  следующий  замок
  лимиты и использование  Музыка / фон ━━━━━
Музыка                     Настройки музыки и анализа
  библиотека, переходы
Хранилище
```

## Verification plan

Use only generated fixture books for committed screenshots. Capture every new state in Day/Night at Pixel 7 and desktop 1440, store in `docs/screens/v2/`; compare local contact sheets with the seven references. Run migration/data model tests and real CDP touch interaction scenarios, then all seven project checks. Record actual results and differences here after implementation; this checklist is not a completion claim.

## Daily reading addendum

| Requested addition       | Implementation                                                                                                        | Status / web boundary                                                                                                                                                                                                                                                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EPUB, FB2, TXT           | Existing worker parsing and Foliate/TXT renderers, selection tested in all three                                      | Done                                                                                                                                                                                                                                                                                                                                      |
| FB2.ZIP                  | Bounded FB2 extraction in parser worker; Foliate archive renderer                                                     | Done; generated archive browser test                                                                                                                                                                                                                                                                                                      |
| MOBI / AZW3              | Foliate section metadata/text extraction, same sanitized renderer                                                     | Implemented; DRM unsupported, no representative MOBI/AZW3 fixture in this dispatch                                                                                                                                                                                                                                                        |
| CBZ                      | Foliate fixed-layout comic renderer; page navigation, bookmarks                                                       | Done; generated two-image CBZ test; image-only pages cannot provide quotes or speech                                                                                                                                                                                                                                                      |
| PDF                      | Local generated A4 probe with vendored Foliate PDF.js                                                                 | Deferred: fits 14pt A4 text to about 9px on a 412px viewport; no reflow. Adapter returns `{src,onZoom}` rather than HTML URL, requires separate sanitization/zoom integration; upstream text-layer selection explicitly notes Firefox-only behavior. PDF is rejected with an actionable format message; not claimed impossible on the web |
| Android installed PWA    | Manifest description, scope, file handlers, multipart share target, service-worker file handoff, launchQueue consumer | Implemented; production test verifies POST → temporary cache → import → cleanup. Actual Telegram/file-manager availability depends on Android/browser and installed PWA; no physical-device claim                                                                                                                                         |
| Read aloud               | Russian device voices, speed, sentence highlights, pause/resume/stop, 80% music ducking with restoration              | Implemented; mocked speech integration and audio ducking tests. Stops at chapter end; voice availability/offline behavior depend on installed system voices                                                                                                                                                                               |
| Backup / restore         | Versioned JSON, schema validation, atomic merge, metadata/text/positions/annotations/collections/analyses/settings    | Done. Key excluded unless explicitly selected; restoring disables cloud analysis and consent. Source books/music excluded and must be copied separately; re-import reconnects the same book without dropping annotations                                                                                                                  |
| Statistics               | Visible active reading time, sessions, page-position changes in About                                                 | Done. Time recorded in 15-second increments while visible, stops after two minutes without reading gestures. Session = opening/reloading reader; page count is an estimate, affected by reflow                                                                                                                                            |
| Dictionary / translation | External selection links                                                                                              | Optional, not implemented                                                                                                                                                                                                                                                                                                                 |
| Account/sync integration | Reserved full-screen Settings section                                                                                 | Placeholder only; separate cloud branch owns AccountSettings and sync                                                                                                                                                                                                                                                                     |

## Storage and interaction details

Dexie v2 adds `collections` and `annotations` and optional book flags/statistics. The migration preserves every v1 table and initializes book defaults. Tests migrate a real v1 IndexedDB fixture with books, positions, analyses and settings. Trash keeps all book data until an explicit permanent-delete confirmation; purge removes annotations, membership and orphan analysis cache entries while retaining shared analyses. Existing books get their file size backfilled on opening; unopened old records show an honest unknown-size label.

Quotes store chapter text offsets plus Foliate CFI for EPUB/FB2 navigation. CSS Highlight ranges do not mutate book DOM or shift CFIs. Listeners for unloaded Foliate documents are released. Android native selection remains enabled; a 600ms word-selection fallback handles Chromium surfaces without a native long-press selection event. Tests send CDP touchStart/touchEnd, not programmatic Selection calls. Copy and share stay under direct user activation; browsers without Web Share copy to the clipboard.

Reading settings apply live and persist. Scroll uses Foliate's scrolled flow or TXT vertical overflow. Size/leading/margins have steppers, weight has a slider, zero margins are allowed; three fonts, four themes, justification, Russian hyphenation and wake lock remain available. Browser support determines actual hyphenation dictionaries and native selection handles.

## Visual comparison and intentional differences

All seven references were inspected before implementation. The final 100 screenshots cover 25 states × Day/Night × Pixel 7/desktop 1440; the exact list is in [screens/v2/README.md](screens/v2/README.md). Four overview contact sheets and a 7-column reference comparison are local in `.local/v2-*-contact.png` and `.local/v2-reference-comparison.png`; reference artwork is never committed.

Matches: cover-left rows with metadata/progress/actions; left navigation drawer with counts; bookmark ribbon; selected text actions; saved text highlight; contents/bookmarks/quotes in one panel; notes under quotes; focused reading controls; isolated app settings. Differences: SoundReader indigo/slate palette and Lucide icons; restrained dividers instead of heavy filled rows; bottom selection toolbar keeps actions reachable; desktop uses a right book panel; existing center-tap chrome is retained instead of a permanently visible floating menu. Native Android selection handles are browser-managed and absent from headless captures.

Visual review corrected: spacing stepper wrapping, full-screen drawer changed to a left drawer, collection labels running together, desktop settings slider sizing, and selection close action taking an extra row. Screenshots are inspected evidence, not deterministic golden-image assertions. Optional exact-match in-book search highlighting remains absent; chapter search and its cancellation/virtualization regressions are retained.

## Verification limits

No physical Android device, Telegram handoff, actual Russian system-voice playback, or representative MOBI/AZW3 file was available. The prior real 19MB EPUB measurement is historical, not repeated or relabelled as a v2 measurement. The 2,061-chapter generated-book tests retain bounded contents rendering and responsive search. Existing Foliate ResizeObserver diagnostics and the production bundle-size advisory remain visible rather than suppressed. Screen reader and full WCAG certification are not claimed.
