# SoundReader handoff

## Reader comfort: volume-key paging, 9–40 px font range, book typography (2026-11-13)

- **Volume-button paging (`src/reader/keyboard.ts`, `src/ui/Reading.tsx`, `src/reader/ReaderView.ts`, `src/ui/ReadingSettings.tsx`, [VOLUME_KEYS.md](VOLUME_KEYS.md)):**
  - Added reading settings **«Листать кнопками громкости»** (`volumeKeys`, default `true`) and **«Инвертировать»** (`invertVolumeKeys`, default `false`).
  - `pageKey` (shared by the host `window` and same-origin EPUB/FB2 iframes) maps `AudioVolumeDown` / `VolumeDown` → `next` and `AudioVolumeUp` / `VolumeUp` → `prev` (swapped when `invertVolumeKeys` is on).
  - `preventDefault()` is called only while the reader screen is open, `volumeKeys` is enabled, no modal sheet/dialog (`dialog[open]`) or interactive input has focus, and read-aloud (`ReadAloud` / `.speech-bar`) is not active (when read-aloud is active, volume buttons adjust audio volume as expected).
  - Added `window` listener for `CustomEvent('soundreader:volumekey', { detail })` and `document.documentElement.dataset.volumePaging` / `window.SoundReaderNative?.setVolumePaging(active)` synchronization for the Capacitor Android wrapper documented in [VOLUME_KEYS.md](VOLUME_KEYS.md).
- **Font sizes & margins (`src/ui/ReadingSettings.tsx`, `src/storage/backup.ts`, `src/reader/ReaderView.ts`, `src/reader/TextReader.ts`):**
  - Expanded font-size stepper range from `14–34` px to **`9–40` px** (step `1`, default `20`).
  - Margins stepper supports **`0–48` px** (step `2`, default `16`) and is accessible in both quick settings (`Оформление`) and full settings, with a safe minimum horizontal/vertical gutter so `margin = 0` never clips edge glyphs or overlaps `.quiet-progress`.
  - Added quick line-height preset buttons (`120%`, `135%`, `150%`) alongside the fine stepper (`100%–200%`, step `5%`).
  - Calling `view.renderer.render()` on style updates ensures immediate page-count recomputation at sizes `9`, `12`, and `40`, and `max-inline-size` adapts (`400px` when `spread` is enabled) so 2-column landscape works on phone viewports. Fixed `TextReader` `columnGap` so large margins never bleed adjacent columns.
- **Book typography (`src/reader/typography.ts`, [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md)):**
  - Adapted two-stage `[beforeStyle, afterStyle]` stylesheet injection, FB2 epigraph/poem/stanza rules, and `epub:type` / DPUB-ARIA `doc-noteref` footnote detection from **foliate-js** (`paginator.js`, `reader.js`, `fb2.js`, `footnotes.js` — MIT License, Copyright (c) 2023 John Factotum; notice preserved in [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md) and file header).
  - Informed numeric defaults (without copying code) from **KOReader** (`data/epub.css`, AGPL-3.0) and **Readest** (`style.ts`, AGPL-3.0):
    - `widows: 2; orphans: 2` on paragraphs/lists/blockquotes and `break-inside: avoid; break-after: avoid-column` on headings and scene breaks;
    - Russian hyphenation (`lang` and `xml:lang` resolved from EPUB metadata with Cyrillic text detection and `'ru'` fallback so `hyphens: auto` works in Chrome Android even on mislabelled `'en'` Russian EPUBs) with `hyphenate-limit-chars: 6 3 2` (`-webkit-hyphenate-limit-before: 3`, `-webkit-hyphenate-limit-after: 2`, `hyphenate-limit-lines: 2`);
    - `text-indent: 1.25em` with `text-indent: 0` on the first paragraph after headings (`h1`–`h6`), scene breaks (`p.scene-break`), images (`p.image-block`), blockquotes, and epigraphs;
    - In-place detection of scene-break paragraphs (`***`, `* * *`, `...`, `…`, `— — —`) styled centered with muted tone and `letter-spacing: 0.25em` without adding/removing DOM nodes (preserving 100% paragraph-index parity with OST scene maps, CFIs, and TTS);
    - Preserved publisher heading hierarchy (`h1`–`h6`), inline bold/italic (`strong`, `b`, `em`, `i`), epigraphs/poems, and non-inflating superscripts (`sup, sub { font-size: 0.72em; line-height: 0 }`);
    - `text-rendering: optimizeLegibility`, `font-kerning: normal`, `font-variant-ligatures: common-ligatures contextual`, responsive media (`max-width: 100%`, `object-fit: contain`), and in-place footnote popup sheet («Сноска») on clicking footnote references.
- **Verification:** all seven checks pass (`typecheck`, `lint`, `format:check`, `test`, `build`, `test:e2e`, `test:e2e:prod`) under `E2E.lock` with `--workers=1`. Pixel 7 before/after screenshots on `Passivki.epub` at font sizes `12`, `16`, and `20` were captured and inspected locally in `.local/comfort/` (not committed).

### Как пользоваться новыми настройками чтения и кнопками громкости (для пользователя)

1. **Мелкий и крупный шрифт (9–40 пкс), поля и интервал:**
   - В открытой книге коснитесь центра экрана → нажмите иконку шестерёнки (**«Оформление»**).
   - В блоке **«Размер шрифта»** теперь можно уменьшать шрифт вплоть до **9 пкс** (и увеличивать до **40 пкс**) с шагом 1 пкс. Количество страниц главы пересчитывается сразу.
   - В блоке **«Межстрочный интервал»** появились быстрые кнопки **120%**, **135%**, **150%** (плюс точная подстройка кнопками `−` / `+`).
   - Прокрутите шторку чуть ниже до блока **«Поля»** — можно выставить компактные поля от **0 до 48 пкс** с шагом 2 пкс (даже при `0` остаётся минимальный защитный отступ, чтобы буквы не обрезались у края экрана).
2. **Книжная вёрстка и сноски:**
   - Первый абзац сразу после заголовка главы или разделителя сцен (`***`, `...`) теперь идёт без абзацного отступа, а остальные абзацы — с аккуратной красной строкой (`1.25em`).
   - Разделители сцен (`***`, `...`) выравниваются по центру, сохраняются курсив, полужирный текст, эпиграфы и стихи.
   - Включены правильные русские переносы слов (даже если в метаданных книги ошибочно указан английский язык) и защита от одиночных висячих строк вверху и внизу страницы.
   - Нажатие на сноску (`[1]`, `*`) открывает компактную шторку с текстом примечания внизу экрана, не уводя вас со страницы.
3. **Листание кнопками громкости (`+` / `−`):**
   - В настройках чтения (**«Оформление»** или **Настройки › Чтение**) включён по умолчанию тумблер **«Листать кнопками громкости»** и добавлен переключатель **«Инвертировать»**.
   - По умолчанию: **Громкость −** листает **вперёд**, **Громкость +** — **назад**. При включённой опции «Инвертировать» — наоборот.
   - Когда запущена озвучка вслух (**«Слушать»**) или открыта любая шторка настроек/оглавления, перехват автоматически отключается, чтобы кнопки громкости регулировали громкость речи.
   - **Важная особенность Chrome на Android:** мобильный браузер Chrome (включая установленную из браузера PWA) перехватывает физические боковые качельки громкости телефона на уровне системы Android для изменения громкости медиа и не передаёт их веб-странице. В чистом браузере сразу работают Bluetooth-пульт/кольцо-кликер или внешние кнопки, а для работы физических боковых кнопок самого телефона без системного ползунка громкости подготовлен минимальный рецепт APK-обёртки на Capacitor Android в файле [`docs/VOLUME_KEYS.md`](VOLUME_KEYS.md) (веб-часть уже слушает событие `soundreader:volumekey`).

## OST album playback by scene map (2026-11-13)

The reader now plays the user's own OST album by its explicit scene→track map (`soundreader-ost-map/1`) instead of the analysis matcher; the matcher stays as fallback. Implemented by a Claude worker (Codex had no model access).

- **Import (Settings › Музыка › Альбом книги):** folder picker (`webkitdirectory`) or ZIP/loose files. ZIP reuses the streaming fflate→OPFS path (manifests buffered, audio streamed). Zod validates `library.json` + `chapters.json`; only `library.json`, `chapters.json` and the referenced tracks are copied into `ost-album-<uuid>` in OPFS (setting `ostRoot`, excluded from backups); superseded copies are swept. The summary shows tracks, stingers, chapters, scenes, missing ids and map errors. `approved: false` is treated as a review note: the map is explicit, so such tracks still play (`15_electro_taiko` is used in 41 scenes).
- **Paragraph unit:** the map counts leaf `<p>` text blocks; our reader also counts the chapter `<h2>` heading. Verified on all 2,061 Passivki chapters: chapter 1 = 122 by the map's rule (123 reader blocks). `Position.mapParagraph` is computed in `FoliateReader` from the rendered blocks (`mapParagraphIndex`). Opt-in real-book test: `OST_BOOK=… OST_MAP=… npx vitest run ostBook`.
- **Chapter matching:** map `file` ↔ spine href by unique file name or path suffix (robust to `EPUB/` vs `OEBPS/Text/`); otherwise by `ch` order, but only when the map's `book` equals the book title, so the album never plays over another book.
- **Playback (`src/music/ost.ts`, controller map mode):** scene = `[p, p_end]` containing the paragraph; on change, crossfade with `crossfade_ms`; a stinger plays once over the music (current track dipped to 30%, crossfade after ≤0.9 s), but not after a TOC/jump; same track continues; missing track keeps the current one or falls back to the matcher, never silence or an error. `loop_start/loop_end/intro_skip` go to the existing Web Audio engine. Page flipping is debounced (1.2 s on a scene) so skimming does not churn crossfades. Ambient `null` plays nothing. Each transition is logged as `[ost] transition {…}`.
- **Performance:** only the current track and the next scene's track (or the next chapter's first) are decoded; the engine's 64 MB decoded-buffer cache evicts older ones. The other files stay on disk. Note: a 116 s track decodes to ~44 MB at 48 kHz, so peak decoded audio is ~2 tracks.
- **Reader UI:** the scene/music sheet shows the album player when the map covers the book: cue + "Глава N · сцена i из k", track, pause/play, «Следующий трек» (another loop with the same cue until the scene changes), volume, hold. The top chrome shows "♪ track · cue" and a dot on the note icon while music plays. Read-aloud ducking is unchanged (master gain), and stingers also pass through it.
- **Map data issues found (user's generator):** 14 scenes in 7 chapters (248, 534, 626, 852, 1173, 1774, 1885) have ranges past the chapter's real paragraph count or inverted (e.g. ch 534: 3 paragraphs, scenes `[0-71] [72-215] [216-2]`). They are tolerated: there the first scenes' tracks cover the chapter. They should be regenerated with the `<p>` rule above.
- **Verification:** unit tests cover paragraph unit (fixture XHTML), chapter matching, scene resolution, transition plan, import parsing and controller map mode. Development e2e `tests/ost-album.spec.ts` uses a generated album (3 sine tones + 1 stinger, never user audio) on the 2-chapter fixture EPUB: ZIP then folder import, one OPFS copy, scene 1→2 crossfade 3.5 s with stinger, TOC jump to chapter 2 (1.2 s, no stinger), now-playing line, skip. Real local run (Pixel 7 emulation, `.local/real/`, not committed) with `Passivki.epub` and the full album: import 2.0 s, summary `Треков: 103 · стингеров: 6 · глав: 2061 · сцен: 6131 · нет в альбоме: 0 · ошибок в карте: 14`; transitions `1:0-33 → 09_music_box`, `1:34-103 → a143_flight (3.5 s)`, `1:104-121 → a112_smug_strut (3.5 s)`, `2:0-32 → e01_home (3.5 s)`.
- **Checks:** all seven pass — lint, typecheck, **142 unit tests / 20 files** (+1 opt-in real-book test), build, development e2e **33 passed / 17 optional capture tests skipped** (one worker, shared E2E lock), **2 production e2e**, format check. The coordinator's LAN server was not touched; no merge or push.
- **Not verified:** physical Android device, background/lock-screen audio, `webkitdirectory` support in the user's Chrome version (ZIP is the fallback), stinger audibility on real tracks (stingers are covered by unit and synthetic e2e only).

### Как загрузить альбом на телефон (для пользователя)

1. На ноутбуке сожмите папку `output/passivki/ost-album` в ZIP: правый клик → «Сжать в ZIP-файл». Получится `ost-album.zip`, около 130 МБ. Файлы `player.html` и `report.json` можно не удалять: приложение их пропустит.
2. Перекиньте ZIP на телефон любым способом: USB-кабель в «Загрузки», Google Диск или Telegram «Избранное». Если удобнее, скопируйте всю папку `ost-album` в «Загрузки».
3. На телефоне откройте SoundReader по LAN-адресу (`https://<IP ноутбука>:5443`). Если приложение уже было открыто, обновите страницу.
4. Откройте **Настройки › Музыка › Альбом книги**:
   - если вы скопировали папку, нажмите «Выбрать папку альбома» и выберите `ost-album`;
   - если Chrome не даёт выбрать папку или у вас ZIP, нажмите «Альбом в ZIP или файлами» и выберите `ost-album.zip`.
5. Дождитесь сообщения «Альбом сохранён на устройстве» (на ноутбуке это заняло около 2 секунд, на телефоне дольше). Должна появиться строка: «Треков: 103 · стингеров: 6 · глав: 2061 · сцен: 6131 · нет в альбоме: 0 · ошибок в карте: 14». После этого интернет для музыки не нужен.
6. Откройте «Пассивки» и коснитесь центра страницы. Нажмите иконку ноты, затем «Включить звук». Музыка пойдёт по карте: смена сцены — плавный переход, иногда короткий «стингер». В шторке есть громкость, «Следующий трек» (другой трек того же настроения до следующей сцены) и «Удерживать текущий трек». Название трека и настроение видно под заголовком главы в верхней панели.
7. При чтении вслух музыка автоматически становится тише.
8. Известно: в главах 248, 534, 626, 852, 1173, 1774 и 1885 карта рассчитана на другое число абзацев, поэтому там почти всю главу играет первый трек. Перегенерируйте эти главы, считая абзацами только элементы `<p>` (заголовок главы не считается).

## UI v2 review remediation + phone references (2026-11-12)

Addressed both Blockers and all ten Majors from `REVIEW-ui-v2.md`, and applied the four user-supplied phone layouts. Settings now uses autosaving subpages; speech has a persistent control bar and continues across chapters; reading is chrome-free with a compact gear popover; the library uses stateful cards and first-page previews. Quotes have floating actions and saved colours, bookmarks use visible-range anchors/snippets, and derived ebook text no longer inflates backups.

Implementation commits: `dc52877` (portable backups/anchors), `e11d19e` (review fixes and phone layout), `5ff3e9a` (autosave/speech/reflow regression coverage), `9c56e5d` (compact popover), plus the documentation/evidence commit containing this handoff.

The full fixed/deferred table and four-screen matches/differences are in [REMEDIATION_UI_V2.md](REMEDIATION_UI_V2.md). Deferred work is explicit: completed-books storage migration, a full decorative-colour token rewrite and bundle splitting. Native hardware brightness, orientation support, physical Android selection-menu coexistence and virtual whole-book page counts are described as browser limitations, not represented as verified native features. Backup export and restore share a 100MB bound; TXT text remains included, while other formats need source-file reimport on a new device.

All seven checks pass: lint, typecheck, **117 unit tests / 18 files**, build, **37 development e2e passed / 12 optional old captures skipped**, **2 production offline/share tests**, and format check. Browser suites ran with one worker under the coordinator's shared E2E lock. An earlier resource-starved run timed out; after host recovery, the complete development run passed in 3.3 minutes without increasing timeouts. The touch-target check was corrected to exclude hidden controls.

The [116 refreshed screenshots](screens/v2/README.md) contain generated fixtures only: 28 states at Pixel 7 and desktop 1440 in Day/Night, plus three Sepia phone targets and the running speech bar. Four theme/viewport contact sheets and the four supplied-reference comparison were inspected locally; user-reference images/contact sheets remain ignored in `.local/`. The previous historical entries below describe the superseded UI and earlier counts. The coordinator's LAN server was not stopped or modified. No merge, rebase, push or live Gemini requests.

## UI v2 — latest handoff (2026-11-12)

Implemented the ReadEra-style library and reader patterns while retaining SoundReader identity, and moved Gemini/music configuration into full-screen Settings. Dexie v2 preserves existing books, positions and analyses while adding collections, trash and anchored annotations. Daily-reading additions include format adapters, PWA intake, device speech with sentence highlights/ducking, portable JSON backup and reading statistics. No cloud-owned files were modified; Account/sync is reserved for that branch.

Commits: `936b134`, `5bee9c3`, `3b23a88`, `23963ad`, `ebc1ec2`, plus the documentation/evidence commit containing this handoff. All seven checks pass: lint, typecheck, **116 unit tests / 18 files**, build, **33 development e2e passed / 12 optional old captures skipped**, **2 production e2e**, format check. A final Settings layout correction was rebuilt and verified in all four screenshot journeys. Real CDP touch tests retain B1/M1 paging/Back behavior and cover TXT/EPUB/FB2 selection, saved highlights after reload and bookmarks.

See [REPORT_UI_V2.md](REPORT_UI_V2.md) for delivery details, [DESIGN_MOBILE_V2.md](DESIGN_MOBILE_V2.md) for parity/wireframes and [100 generated-fixture screenshots](screens/v2/README.md) for Pixel 7/desktop Day/Night evidence. [SKILLS_REPORT_UI.md](SKILLS_REPORT_UI.md) records the repeated discovery and concrete impact of the one new local Android-design skill.

Known limits: PDF deferred after an unsuitable phone-rendering probe; MOBI/AZW3 adapters lack representative browser fixtures; physical Android share/file integration and Russian device voice require device testing. Backup excludes source ebook/audio files and cover blobs, with explicit UI disclosure; reimport reconnects matching books. Speech stops at chapter end and statistics are estimates. Optional dictionary and exact-match whole-book search highlighting are absent. Existing Foliate ResizeObserver diagnostics and build advisories remain. No merge, rebase, push or live analysis spending occurred.

## Passivki 200 analysis — latest handoff (2026-11-12)

- `7ef73e8`: Russian editor prompt v7, rolling story/glossary context, Flash-Lite primary/bulk defaults, resumable budgeted Node CLI, validated archive import with automatic analysis disabled, regression and browser coverage.
- `48ddebc`: source-grounded reference filtering after live name corruption, safer three-section default, canonical exported `section_<real section>_scene_<index>` IDs with regression coverage, and 5xx timeout-message cooldown protection.
- All seven checks pass on the implementation: lint, typecheck, **97 unit tests / 15 files**, build, **7/7** development e2e, **1/1** production e2e, format check. Production build retains the existing ~504 kB chunk advisory. Credential scans of tracked files and the built bundle are clean.
- Prompt design, translator evidence, the 30-request trial and the later batch-quality correction are in [PROMPT_DESIGN.md](PROMPT_DESIGN.md). The source translator project was read-only; its settings/key files were not opened.
- Output destination: `C:/Users/Димаш/Desktop/it/pet-project/output/passivki/`. No book source paragraphs or credentials are committed. `output/` is ignored in this worktree.
- `e8ebf7b`: explicit editorial-observation input for targeted re-analysis, recorded in the request ledger and covered by transport/provenance tests.
- **Delivered:** `analysis-001-200.json` (200 sections, 369 scenes), exact-contract `demand.json` (32 allocated tracks), Russian `summary.md`, full `run-log.json`, and detailed `quality-review.json`. All scene IDs are canonical real-section IDs. The archive was independently checked against the parsed EPUB: Zod/enums, exact paragraph coverage, both instrumental markers and recomputed demand all pass. All 12 detected garbled-name cases were re-requested; the final source-word name scan has no candidates (not a proof of semantic identity).
- **Live cost:** 30/30 prompt-trial requests plus 129/150 main/correction requests = **159 total**; main/correction runtime **48.61 minutes**, including cooldowns and review. Main ledger: 101 HTTP 200, 28 HTTP 503, 1,140,420 input / 303,857 output tokens reported on successes. Mean successful request 8.682 s, median 8.255 s; mixed packet sizes, so these are operational rather than controlled benchmark averages.
- **Quality, honestly separated:** fixed-seed 15-section source audit initially accepted **15/29 scenes (51.7%)**; singleton retries improved it to **28/37 (75.7%)**; factual editorial feedback and targeted retries yielded **39/39 acceptable scenes** in the same corrected sample. The last number is human-assisted and in-sample, **not an independent accuracy estimate for the other 185 sections**. Initial provisional section-98 fire objection was withdrawn because the closed enum has only campfire, not a burning-building category. Untouched sections still need semantic review before treating the music tags as authoritative.
- **Recommendation:** use Flash-Lite as requested, but do not claim unattended high-quality tagging from these results. CLI defaults to three sections as a cost compromise; singleton analysis plus human review is the safer quality workflow. No music was sourced/generated, no key rotation, no merge or push.

The historical handoffs below describe earlier model defaults and smaller tests; the current defaults are **gemini-3.5-flash-lite for both primary and bulk**. Saved user settings remain intact. Configured 500 RPD is a user estimate, not a verified provider quota.

## Mobile UI review remediation — latest handoff (2026-11-12)

Read the complete independent review at [REVIEW-mobile-ui.md](REVIEW-mobile-ui.md) and addressed B1, M1–M4 and all nine Minors. Commits: `e9b1c10` (streaming music import and OPFS cleanup), `540c4ed` (touch paging, history, search and interface corrections); the following documentation commit refreshes the fixture screenshots and records verification. No merge or push was performed and no analyzer or batch files were edited.

| Finding | Change and verification                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **B1**  | Capture-phase touch ownership on both EPUB document and reader host prevents Foliate's competing snap; horizontal swipes of at least 48px use the same page action as buttons. `review-mobile.spec.ts` uses CDP `Input.dispatchTouchEvent`: five consecutive outer-edge taps, five text-column taps, three forward and three backward swipes, plus an 80px swipe, with animation enabled and reduced motion. Every turn must change position and reverse swipes must return to the original position. Existing phone tests now use real touch swipes too.                                                                               |
| **M1**  | Cold restore creates a library entry below the reader; ordinary reload reuses its existing entry. Tested by opening a fresh tab in the same browser context, restoring the last book and pressing Back.                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| **M2**  | After successful activation, remove obsolete `music-import-*` directories; startup also sweeps interrupted imports while preserving the active handle. Web Locks serialize import and cleanup across tabs when available. Real OPFS e2e verifies three imports leave exactly one directory, an invalid import preserves it, and reload removes a planted interrupted directory while playback still works.                                                                                                                                                                                                                              |
| **M3**  | Two streaming ZIP passes with fflate: first retain only the two manifests and count audio bytes, validate schemas and references, then stream only referenced files directly to OPFS. Each 16KiB compressed input slice waits for writes before continuing; no whole-archive buffer, whole-audio buffer or audio Blob copy. Limits: 1GiB compressed/decompressed, 10,000 entries and 8MiB per manifest. Unit tests cover backpressure, 4MiB expansion, corrupt input, storage failure/abort and normalized duplicate paths; actual ZIP import/playback is covered by browser e2e. A 600MiB physical-phone memory benchmark was not run. |
| **M4**  | Search debounces 250ms, caches case folding lazily, yields after an 8ms work budget and cancels obsolete scans. A 2,061-chapter generated book under 4× CPU throttling verifies replacement-query results and no observed task of 500ms or longer during search.                                                                                                                                                                                                                                                                                                                                                                        |
| Minor 1 | Slider updates a preview while dragging and navigates on release or keyboard commit. E2e sends several values, checks position remains unchanged, then releases and checks the target chapter.                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Minor 2 | Backdrop dismissal checks all four sides of the dialog; a real phone tap above the appearance sheet closes it.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Minor 3 | In-app home consumes the pushed reader entry (and its modal entry if present) through history navigation; e2e verifies the next Back leaves the library instead of visiting a duplicate.                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Minor 4 | Touch uses the common animation action, including TXT; the existing EPUB renderer listens for live reduced-motion changes. The CDP test toggles the media preference and asserts its animation attribute updates.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Minor 5 | Edge arrows do not steal focus on mouse press; desktop arrow-click followed by ArrowRight is tested.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Minor 6 | Reaching the final page or fraction ≥ 0.995 records completion. E2e checks the completed tab and 100% library progress after navigating to the final short chapter.                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Minor 7 | Music connection returns success/failure; import displays success only after connection succeeds. Controller tests cover failed restoration, successful activation and picker cancellation.                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Minor 8 | Former 10px status/caption text is now at least 12px; refreshed phone screenshots inspected.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Minor 9 | Library app menu replaces the settings shortcut; sort opens explicit choices with a visible check and pressed state. Both sort choices and the updated settings navigation are exercised.                                                                                                                                                                                                                                                                                                                                                                                                                                               |

Cheap Nits **1, 2, 4, 5, 6, 7 and 9** are fixed: decorative Aa hidden from accessibility names; initial theme-color defaults to Day; leading `./` ZIP paths normalize safely; picker AbortError is quiet; duplicate TOC numbering removed; host allows pinch zoom; TOC filtering is memoized. **Nit 3** is substantially addressed with actual local 700-weight fonts for all three families and real normal/bold italics for PT Serif and Literata; Golos Text has no packaged italic face and its italic remains synthesized. **Nit 8** is accepted: screenshots remain manually inspected captures, not deterministic golden assertions; timing-dependent captures are not claimed stable.

### Final verification

All seven checks pass: lint, typecheck, **102 unit tests / 13 files**, production build, development e2e (**34 passed** with `CAPTURE_UI=1`: 22 functional scenarios and 12 screenshot matrices), production/offline e2e (**1 passed**) and format check. The 204 generated-fixture screenshots were refreshed; [the complete screenshot list](screens/README.md) remains the same. Full-size phone reader, chrome, contents and library images were inspected after the typography changes; automated overflow and contrast checks pass.

Remaining verification limits: no physical Android phone or Safari/iOS engine test in this environment, no 600MiB phone memory benchmark, and Golos italic remains synthetic. Search still opens a matching chapter without highlighting the exact paragraph. The existing Foliate ResizeObserver diagnostics during development reflow and the bundle-size build advisory remain; this work does not claim to fix them. The older handoff's retained-OPFS-directory limitation is superseded by M2 above.

## Mobile-first UI — latest UI handoff (2026-11-12)

Implemented the phone-first library and immersive reader, with Russian controls, four themes, local Cyrillic fonts, cover extraction and typographic fallbacks, reading preferences, virtualized contents, scene/music sheets, mini-player, fullscreen settings and Android Back dismissal. Desktop uses a centered reading area and side drawers. The analyzer, batch scripts and analysis prompt/budget documents were not changed.

- Commits: `db0d2e3` (design specification and skill discovery), `f55c173` (mobile implementation), `a64ff8d` (functional and accessibility verification); the following documentation commit contains this handoff and fixture screenshots.
- Design: [screens, navigation, tokens and wireframes](DESIGN_MOBILE.md). Skills: [research, installation and actual impact](SKILLS_REPORT_UI.md). `find-skills` guided discovery; installed `web-design-guidelines` informed focus, touch targets and reduced motion; `frontend-design` informed the restrained book-first layout, typography and theme system.
- Music import: desktop directory picker retained; phones accept ZIP or multiple files into OPFS. Existing music schemas and referenced audio are validated before activating a new library; unsafe paths, absent audio and ambiguous basename mappings fail without replacing the previous library. ZIP is required when flattened file names are ambiguous.
- Reading verification covers center/edge taps, swipe, live font settings, chapter navigation, reload position, scene opening, Android Back, landscape, cover extraction, book deletion, wake-lock lifecycle and OPFS playback after reload. The contents test uses 2,061 chapters with bounded rendered rows.

### Final checks

| Check                                  | Result                                                 |
| -------------------------------------- | ------------------------------------------------------ |
| `npm run lint`                         | Passed                                                 |
| `npm run typecheck`                    | Passed                                                 |
| `npm run test`                         | Passed: 98 tests, 13 files                             |
| `npm run build`                        | Passed; existing bundle-size advisory remains          |
| `npm run test:e2e` with `CAPTURE_UI=1` | Passed: 27 scenarios, including 12 screenshot matrices |
| `npm run test:e2e:prod`                | Passed: 1 production/offline scenario                  |
| `npm run format:check`                 | Passed                                                 |

[All 204 fixture-only screenshots](screens/README.md) cover Pixel 7, iPhone 14 viewport and 1440px desktop, each in Day / Sepia / Night / Black, with 17 states per combination. Screens include empty and populated library, grid/list, book menu/delete confirmation, reader with and without chrome, appearance, contents, search, reader menu, scene, music import/playback, mini-player, analytics and settings. Contact sheets for all 12 combinations and representative full-size images were inspected; low-contrast dark-theme deletion controls and a short-screen FAB overlap were corrected. Automated checks cover horizontal overflow, theme text/accent/danger contrast and appearance-sheet touch targets; this is not a complete WCAG or screen-reader audit.

Local real-book smoke check: the permitted 19,274,665-byte EPUB imported and opened in 17,760 ms in this environment; 2,061 contents entries used 24 rendered rows, with no horizontal overflow. No private book text or screenshots were saved to the repository. This single measurement is not a phone performance benchmark.

### Known limits and follow-up

- iPhone screenshots and interaction tests use Chromium emulation. Windows WebKit fails even an isolated `navigator.storage.getDirectory()` call with `UnknownError`, so Safari/iOS engine compatibility remains unverified; Android Chrome on a physical device also needs a smoke test.
- Screen Wake Lock lifecycle is tested with a mock; actual OS behavior and background audio restrictions require device testing.
- In-book search opens the matching chapter; it does not highlight or jump to the exact matched paragraph.
- Music ZIP import is capped at 1 GiB and subject to browser storage quota. Previously successful imported OPFS directories are retained; storage cleanup is follow-up work.
- Foliate occasionally emits ResizeObserver loop diagnostics during EPUB reflow in development. Rendering and position tests pass; the diagnostic has not been suppressed or claimed fixed.
- The build reports the existing main-bundle size advisory (about 531 kB minified). Further bundle splitting is outside this UI change.

## Strengthened-prompt replay — latest handoff (2026-11-12)

Replayed unchanged prompt version 4 on Passivki displayed sections 5–7 using exactly ten additional live requests. This supersedes the earlier statement that the strengthened prompt had not been replayed.

- **Bulk `gemini-3.5-flash-lite`:** two complete valid packets, at 15.518 s and 14.487 s; each used 14,102 input tokens, with 4,407 / 3,733 output tokens and zero thought tokens. Six of six section results and eleven scenes passed Zod, all enums, both literal instrumental markers, and exact contiguous endpoints 112 / 169 / 110. Two other attempts returned 503.
- **Default `gemini-3.8-flash`:** five 503s and one timeout at the 270-second deadline; zero responses suitable for schema or quality assessment. Its existence was confirmed in the prior task, but a direct scene-quality comparison remains blocked by provider availability.
- **Quality:** bulk tags consistently use eastern_fantasy and broadly plausible battle/crowd labels; cue intensity and scene splitting vary. Section 7 is coarse (one long battle scene), some free-text instruments drift away from Chinese instrumentation, and a few entity names are not literal section-local matches. Structural validity does not establish semantic perfection.
- **Recommendation:** use Flash-Lite for bulk and provisionally for primary analysis on this key while 3.8 Flash is unavailable. No application defaults or saved settings were changed. See [the complete ledger and comparison](ANALYSIS_BUDGET.md#strengthened-prompt-replay-2026-11-12-local-time).
- No code fix was needed. All seven checks pass: lint, typecheck, **91 unit tests / 12 files**, build, **6/6** development e2e, **1/1** production e2e, format check. The temporary probe is removed; local key and production-output scans are clean.
- **Outstanding:** repeat the default-model packet after provider recovery to complete the requested direct quality comparison. The request cap was respected; no validity or token numbers are invented for the default.

## Live validation and music contract follow-up (2026-11-11)

- `651138e`: simplify the live Gemini wire schema while retaining local bounds; explicit paragraph-end and instrumental markers; S5 recovery regression (reset-deletion mutant killed); S6 BOM removed.
- `202d107`: preserve ambient file loudness, apply only user bus gain, advance one-shot BGM/ambient files, and test intro_skip 0 plus matcher selection. MUSIC_CONTRACT was copied verbatim from the music-library worktree.
- Ambient voice normalization is unity (no +6 dB toward the BGM reference); master and ambient gain settings still apply. No-repeat rules can leave BGM silent if no next eligible track exists.
- All seven checks are recorded below; S4 remains the previously accepted optional TXT backlog item.

## Live Gemini validation (2026-11-11)

Used the ignored local key through a throw-away Vite SSR runner reusing the real EPUB parser, GeminiAnalyzer, and local Zod/coverage validation. No key, book prose, or raw provider response was saved. Displayed sections **5–7** (zero-based indices 4–6) contain 113/170/111 paragraphs and 1,607/1,857/1,781 words, respectively, in the 2,061-section EPUB.

**Exactly 10 HTTP requests** were spent, including one model lookup; automatic SDK retries were disabled. The authenticated model lookup returned HTTP 200 and `models/gemini-3.8-flash`, confirming the configured default exists on this key. Its analysis requests were overloaded; default-model analysis quality is therefore not verified. No default model was silently changed.

| Request | Model / operation                                  | Result                                     | Latency      | Input / output / thought tokens |
| ------- | -------------------------------------------------- | ------------------------------------------ | ------------ | ------------------------------- |
| 1       | 3.8 Flash, sections 5–7                            | 503 overload                               | 52.605 s     | Not returned                    |
| 2       | 3.8 Flash, sections 5–7                            | 503 overload                               | 4.464 s      | Not returned                    |
| 3       | 3.8 Flash model lookup                             | 200, model exists                          | Not measured | Not applicable                  |
| 4       | 3.5 Flash-Lite, sections 5–7, original wire schema | 400: too many constraint states            | 1.700 s      | Not returned                    |
| 5       | 3.5 Flash-Lite, simplified wire schema             | 503 overload                               | 4.655 s      | Not returned                    |
| 6       | 3.8 Flash, simplified wire schema                  | 503 overload                               | 1.389 s      | Not returned                    |
| 7       | 3.5 Flash, sections 5–7                            | 200; section 7 valid, 5–6 rejected locally | 49.223 s     | 13,997 / 6,865 / 3,657          |
| 8       | 3.5 Flash, retry only 5–6                          | 503 overload                               | 1.132 s      | Not returned                    |
| 9       | 3.5 Flash-Lite, retry only 5–6                     | 200; both valid                            | 6.678 s      | 9,614 / 2,681 / 0               |
| 10      | 3.5 Flash-Lite, full sections 5–7                  | 200; all rejected locally                  | 10.607 s     | 13,997 / 4,308 / 0              |

The provider accepted the simplified schema on both Flash and Flash-Lite. Numeric enum values remained enforced, including intensity 1–3. Large nested range/length bounds caused the real provider error (review Minor 2); those bounds now stay in strict local Zod validation instead of the wire constraint graph. Prompt version 4 avoids sharing prior prompt caches.

All three target sections eventually produced individually valid analyses across requests 7 and 9. Valid scenes respected closed enums, full paragraph coverage and instrumental-only validation. Six returned names were checked locally against the source (case-insensitive), with all present: Сюй Сяошоу, Су Цяньцянь, Жао Иньинь, Сяо ЦиСю, Цю Вэй, Сцена Выплывающих Облаков. This is a small smoke test, not an accuracy benchmark.

Sanitized scene excerpt from validated section 6; no book prose:

```json
{
  "scene_id": "s1_1",
  "start_paragraph": 42,
  "end_paragraph": 169,
  "cue": "battle",
  "intensity": 2,
  "setting": "eastern_fantasy",
  "ambient": "crowd",
  "entities": [{ "kind": "character", "name": "Сюй Сяошоу", "dominance": 0.8 }]
}
```

**Remaining live limitation:** the final full-packet repetition still failed local validation: missing literal instrumental markers and inclusive end indices equal to paragraph counts (170 and 111). Invalid results were not accepted or cached. The final prompt now explicitly requires the literal English `vocals`/`lyrics` markers and supplies each section's last valid inclusive index; regression tests cover the request instructions and rejection of invalid responses. The ten-request ceiling prevented a live replay of this last prompt change. Reliability of a complete three-section packet and analysis on the default 3.8 Flash remain unverified.

### Final checks for live-validation follow-up

All seven commands pass: lint, typecheck, test (**91 tests / 12 files**), build, test:e2e (**6/6**), test:e2e:prod (**1/1**), format:check. The production output was scanned against the actual local key without printing it: no match. The key remains ignored and untracked; the throw-away runner was deleted. MUSIC_CONTRACT.md is byte-identical to the music-library worktree at handoff.

## Fourth review remediation — latest handoff (2026-11-11)

Commit `7d25d87` fixes S1/S2 and closes the five S3 test gaps. This section supersedes earlier descriptions of timeout and HTTP 400 handling; the authoritative finding table is [Re-review 3 resolution](REVIEW.md#re-review-3-resolution-2026-11-11).

- Provider outages (5xx/network) now use a persisted model-wide exponential cooldown and do not count against section failures. One-hour outage regressions spend at most seven requests, keep sections pending, and recover automatically.
- Timeouts still back off individual sections, skip ahead, and stop after three singleton failures with the existing UI retry.
- Systemic HTTP 400 detection requires identical consecutive rejections of two distinct singleton sections. A packet and its rejected head no longer pause neighbours; earlier rejected sections are restored when configuration changes.
- All five S3 mutations were killed by behavioral regression tests. Unit suite: 83 tests / 12 files; development e2e: 6/6; production offline e2e: 1/1. Lint, typecheck, build and format check also pass.
- S4 remains an explicit optional backlog item: rare-indent hard-wrapped lib.ru TXT without blank lines still merges paragraphs. TXT production code was unchanged in this final round.
- No live Gemini calls were made; API tests use mocks.

## Third review remediation ? latest handoff (2026-11-11)

R1?R4 are fixed. This section supersedes earlier claims about TXT detection, timeout cooldown and systemic HTTP 400 handling. See the complete status matrix in [REVIEW.md](REVIEW.md#re-review-2-resolution-2026-11-11).

| Commit                                       | Scope                                                                                                                                                                        |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `3ccf810`                                    | R1/M7: whole-document and local-block TXT layout inference; wrapped/single-newline/mixed synthetic fixtures; prior N2/M7 cases retained                                      |
| `a05c926`                                    | R2: head singleton guard regression; R3: per-section backoff, three-failure cap, persistent error and UI retry; R4: persisted pause after two identical non-key 400 failures |
| Documentation commit containing this section | Current per-finding statuses, mutation evidence and final verification                                                                                                       |

All seven checks pass: **lint, typecheck, test (77 tests / 12 files), build, test:e2e (6/6), test:e2e:prod (1/1), format:check**. Build precaches 45 entries and produces main JS 488.59 kB uncompressed. Diff whitespace check passes. Mutation checks kill the old TXT rule, removal of the head `retrySingle` guard, queue-wide transport cooldown, removal of the three-failure cap and raising the systematic-400 threshold above two. Source restored before final verification.

TXT detection now computes global block votes/blank ratio and resolves each block using punctuation, indentation/dialogue markers and line-length distribution. Blank lines around scene breaks no longer collapse one-paragraph-per-line prose; regularly wrapped blocks remain joined. The complete text supplies the fallback layout across chapter splits. Ambiguous source text still requires heuristic inference; synthetic fixtures cover the reviewed formats rather than claiming universal reconstruction of authorial intent.

Queue rows have optional `transportFailures` and `failure` fields. Packet transport errors first isolate sections; after **three singleton** failures, a section is blocked until ????????????????? ??????? resets its row. Backoff is per section, while quota/429 cooldown stays per model. The scene panel reads the current job and shows the persistent error even after another section succeeds or the app reloads. A browser regression exercises this UI retry.

`analysisRejections:<model>` stores only a hash of the non-key HTTP 400 message, configuration hash, consecutive count and affected cache keys. **Two consecutive identical** failures pause through `analysisPause:<model>`; a different response or success breaks the streak. Correcting key/model/batch budget changes the configuration fingerprint and permits resumed pending jobs. The application explains possible schema/model incompatibility or an excessive packet budget instead of repeatedly consuming one request per section.

No new live-provider measurement was performed; existing no-key and lazy-text/streaming limitations remain documented below. No private book text or credentials were committed.

---

## Second review remediation ? latest handoff (2026-11-11)

Supersedes the earlier handoff sections below. All requested N1?N7 findings and the remaining M7 issue are fixed; the accepted original Minor 7 lazy-text deferral is unchanged. Full per-finding status and mutation evidence are in [REVIEW.md ? Re-review resolution](REVIEW.md#re-review-resolution-2026-11-11).

| Commit                                       | Findings   | Result                                                                                                                                                                                                                     |
| -------------------------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `5d688b5`                                    | N1, N3, N6 | Model-wide quota gate preserves packet order; per-section validation keeps successes; failed sections retry singly; timeout/lease scale with packet size; content 400 blocks only persistently rejected singleton sections |
| `77ff190`                                    | N2, M7     | Blank-separated hard-wrapped paragraphs preserved; padded single-newline chapters and headings stay distinct                                                                                                               |
| `7040f35`                                    | N4, N5     | Compatible motifs override no-repeat; music browser test requires one decode/start after slow startup and catches reverted B1                                                                                              |
| `bc3777d`                                    | N7         | Multiline dev CSP removal; production CSP retained and asserted                                                                                                                                                            |
| Documentation commit containing this section | Reporting  | Updated resolution matrix, budget behavior and verification record                                                                                                                                                         |

All seven checks rerun after final code changes: **lint PASS, typecheck PASS, test 70/70 (12 files), build PASS, test:e2e 5/5, test:e2e:prod 1/1, format:check PASS**. Build precaches 45 entries; main JS 486.75 kB. `git diff --check` also passes. Local mutation checks killed every relevant mutant: quota due, wrapped-TXT heuristic, single-newline parsing, all-or-nothing validation, fixed timeout, unsplit retries, motif history exclusion, blanket 400 pause, dev CSP regex, and the original B1 browser race (7 decodes versus expected 1). All source restored before final checks.

Queue rows now optionally carry `retrySingle`; `status` can also be `blocked` for a singleton HTTP 400. These additions require no IndexedDB index migration. Enqueue preserves singleton retry mode and blocked state; explicit reanalysis resets them. Request timeout is 90 seconds per section and reload reservation lease is timeout plus 30 seconds. Retry delays start at completion rather than request start. Parseable packet output keeps every valid uniquely numbered section; malformed JSON retries the packet's sections singly. API-key-specific 400 and 401/403/404 still pause configuration and refund the local reservation; other failures retain reservations.

No configured API key exists, so **no live latency measurement** was possible. Mock-based correctness and timeout-policy tests are not model-quality or latency evidence. This is the sole unperformed validation recommendation; the requested code fixes and all automated checks are complete. Existing streaming-loop timing and lazy-text memory limitations remain as documented previously.

---

## Review remediation ? current handoff (2026-11-11)

This section supersedes the earlier implementation checkpoints below. The independent review remains intact in [REVIEW.md](REVIEW.md); its new **Resolution** section contains a per-finding status table for all 26 findings, including the reason for the one partially rejected Minor proposal.

| Commit                                       | Scope                                                                                                                                                                                           |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `f2a4e1e`                                    | B2, M1/M2: forward-only bounded section packets, persistent configuration pause/refund, no final heuristics, reanalysis, local identity/counts, separate bulk model and official quota research |
| `cb8219f`                                    | B1, M3?M6: serialized slow transitions, explicit palettes, setting-safe matching/motifs, streamed long/ambient audio, 64 MiB PCM cache and lookahead preparation                                |
| `b6248a4`                                    | M7/M8: TXT paragraphs/headings/anchor restoration, host and iframe keyboard paging, TOC focus, XHTML standards mode, production CSP and contrast                                                |
| Documentation commit containing this section | Resolution matrix, final verification and remaining limits                                                                                                                                      |

Final checks after the implementation commits:

| Command                 | Result                                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------------------- |
| `npm run lint`          | PASS                                                                                            |
| `npm run typecheck`     | PASS                                                                                            |
| `npm test`              | PASS: **62 tests in 12 files**; all 2 Blockers and 8 Majors have regressions                    |
| `npm run build`         | PASS: 45 PWA precache entries, main JS 485.51 kB uncompressed                                   |
| `npm run test:e2e`      | PASS: **5/5**, including 1.5-second audio decoding, host/iframe keyboard paging and TXT restore |
| `npm run test:e2e:prod` | PASS: **1/1**, imported EPUB reload/navigation offline under production CSP                     |
| `npm run format:check`  | PASS                                                                                            |
| `git diff --check`      | PASS                                                                                            |

Unit count includes new regressions and removal of three tests for deleted, unused chunk/matcher/null-source code. Nothing is skipped. Provider e2e fixtures now return batched section arrays; a separate SDK-boundary unit test verifies missing local fields, numeric-enum wire schema, output budget, section order and client-assigned identities.

**Budget:** [ANALYSIS_BUDGET.md](ANALYSIS_BUDGET.md) records the current official Google links and calculations for 2,061 sections. Defaults remain conservative at 20 requests/day; packets contain up to 8 consecutive upcoming sections within a 100,000 estimated-input-token budget and TPM. A separate bulk-model field offers current Flash-Lite models. Google's public docs now send users to project-specific AI Studio limits, so a highest-RPD free-tier model or a guaranteed 1,000 RPD could not honestly be asserted. Flash-Lite 3.5's free standard-tier availability and 1,048,576/65,536 input/output limits were verified. The user must read their project RPD before increasing the app limit.

**Recovery:** 400/401/403/404 pauses are stored under `analysisPause:<model>` using a configuration hash; key/model/batch-budget changes allow retry, while timers/reloads cannot. Local reservation is refunded for those statuses. Prompt version **ru-music-contract-3** avoids reuse of old poisoned caches; previous data is retained. Reanalysis clears only the selected section's analysis/scenes and requeues it. Correct an invalid configuration first. Consent can be revoked, and Settings no longer persists a DEV environment key as a side effect.

**Remaining limits:** no configured key was present (`.env`, `.env.local` and both key environment variables absent), so no live model quality/schema call was made. No new private-book benchmark or real-music curation assessment is claimed. Streaming segment loops use media timeupdate and are not sample-accurate. Minor 7's full lazy-text storage/renderer migration was rejected for this patch pending retained-heap attribution; changed-row queue writes and reactive palette caching were implemented, but complete chapter text remains resident while reading. Next-scene short-track preparation is probabilistic because final matching remains weighted; cross-chapter audio preparation remains future work.

The earlier sections below are historical evidence from the original handoff, not current behavior claims.

---

Date: 2026-11-11. Branch: `mvp`. Worktree: `C:/Users/Димаш/orca/workspaces/pet-project/mvp`. No merge, rebase or push was performed. The coordinator requested a Claude Code review after this handoff.

## Start here

```sh
git submodule update --init --recursive
npm ci
npx playwright install chromium
npm run dev
```

Node.js 24+ is intended; execution evidence below was collected on Windows, Node 26.13.0, Playwright Chromium 158. Use Chrome/Edge and localhost or HTTPS for the music directory picker. The development server used port 5173; production/offline tests use 4173. The development process may still be running from the implementation session; stop it normally if you need a fresh port.

Import via file picker or drag/drop. Click the SoundReader name to return to the library. Reader has paginated EPUB/FB2/TXT, chapter navigation, font size, three themes, persistent locator and a scene sidebar. Settings holds the Gemini key/model, consent/enable switch, project quota budgets, scheduler and playback parameters.

For music, select a folder matching [MUSIC_CONTRACT.md](MUSIC_CONTRACT.md), analyze at least one chapter, then click «Включить звук». The app creates a per-book palette once; «Аналитика и палитра» can rebuild it, export `demand.json`, pin/ban tracks and bind character/location motifs. The user-approved music expansion is implemented; the original no-music milestone title in history is historical. Python music acquisition/tagging tooling belongs to the separate `music-library` worker and was not duplicated or merged here.

## Milestones and commits

| Milestone                                   | Commit(s)                                                                                  | Evidence at completion                                                                                                                           |
| ------------------------------------------- | ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1: scaffold/tooling                         | `7c23ca1`                                                                                  | `npm run lint`, `npm run typecheck`, `npm test` (1 test), `npm run build`: PASS                                                                  |
| 2: local import/storage/reader              | `159ad0c`                                                                                  | Same four commands: PASS; unit tests 7; `npm run test:e2e`: PASS (EPUB page/chapter navigation and reload); Passivki import and position checked |
| 3: Gemini/cache/queue/scene map             | `ad781d1`                                                                                  | Four commands: PASS; unit tests 16; `npm run test:e2e`: PASS (2 cases including mocked Gemini)                                                   |
| 4: pure scheduling/source/settings          | `9edf28a`                                                                                  | Four commands: PASS; unit tests 32; e2e PASS (2 cases)                                                                                           |
| Approved extension: taxonomy/demand/palette | `7ffd13b`                                                                                  | Closed enums, prompt version bump, exact contract copy, deterministic palette and proportional demand allocation; included in final checks below |
| Reader robustness follow-up                 | `dd0db05`                                                                                  | True TXT columns/character offsets; bulk queue operations; synchronous position journal; generated TXT/FB2 browser checks                        |
| Approved extension: real local audio        | `ee7ea69`                                                                                  | Two Web Audio buses, folder handle persistence, matching, leitmotifs, analytics/export and synthetic-library e2e                                 |
| Offline/installability checks               | `3888ed1`                                                                                  | Production offline EPUB reload/navigation PASS; app icons and CI production test added                                                           |
| 5: documentation                            | Commit containing this file (`docs: document SoundReader architecture and review handoff`) | README, ARCHITECTURE, SKILLS_REPORT, HANDOFF; exact music contract remains unchanged                                                             |

Final code checks, rerun together after the last implementation changes:

| Exact command                 | Result                                                                                             |
| ----------------------------- | -------------------------------------------------------------------------------------------------- |
| `npm run lint`                | PASS                                                                                               |
| `npm run typecheck`           | PASS                                                                                               |
| `npm test`                    | PASS: **48 tests, 7 files**                                                                        |
| `npm run build`               | PASS; 45 precache entries; main JS ~476 kB, lazy Gemini SDK ~390 kB, worker ~394 kB (uncompressed) |
| `npm run test:e2e`            | PASS: **5 browser cases**                                                                          |
| `npm run test:e2e:prod`       | PASS: **1 production/offline case**                                                                |
| `npm run format:check`        | PASS                                                                                               |
| `git diff --check`            | PASS                                                                                               |
| `npm audit --omit=dev --json` | PASS: zero production dependency vulnerabilities at inspection                                     |

Earlier failures were fixed, not skipped: Vite public-module loading, foliate's navigation lock, checkbox removal during consent checking, TXT long-paragraph pagination, and the large-book position-write race. No test is skipped or disabled. CI configuration exists but was not remotely executed because no push was requested.

## Private-book and visual checks

Manually directed local Playwright browser checks used `C:/Users/Димаш/Downloads/Passivki.epub`; these are not committed CI tests. The scripts live only in ignored `.local/`. No book bytes, paragraphs, screenshots of the private book, or extracted text were committed. Only counts and locator coordinates were printed.

- Source EPUB spine: **2061 items**; NCX: **2061 entries**.
- App imported **2061 sections**; **2061 displayed titles matched source NCX labels**.
- Opened section 5, turned a page, then reloaded: **section 5 / paragraph 6 restored**, with **zero page errors** in the final clean run.
- The expanded UI initially exposed a race: thousands of sequential queue operations could delay the IndexedDB position write until after reload. Replaced them with bulk operations and added a tiny synchronous locator journal. The final private-book recheck passed without waiting for a database query to flush writes.
- Desktop 1440×1000 and narrow 390×844 screenshots were inspected using the generated fixture, not the private book. Narrow viewport had no horizontal overflow. Native focus/labels/dialog controls are present; this is not a claim of full screen-reader certification.

Environment checks returned **false** for both `VITE_GEMINI_API_KEY` and `GEMINI_API_KEY`. No prototype settings or other secrets were read. Therefore **no live Gemini analysis of 2–3 private-book chapters was performed**, and there is no real model scene excerpt to paste. The e2e output is explicitly mocked, not presented as AI quality evidence.

The music e2e generates two-second PCM WAV tones and manifests in browser storage, injects the directory-picker boundary with a real browser directory handle, then tests actual AudioContext decoding and both source layers. Verified BGM loop `[0.2,1.8]`, intro offset `0.1`, ambient loop `[0,2]`, rejected-track exclusion, Media Session play/pause, 28-track persisted palette, 32 suggested demand slots, demand export without prose, and a persisted entity binding. It does not exercise the operating system's interactive folder chooser or assess real music curation quality.

## Where to work

| Area                                    | Files                                                      |
| --------------------------------------- | ---------------------------------------------------------- |
| Original-byte and state persistence     | `src/storage/repository.ts`                                |
| Worker/import/text normalization        | `src/import/`, `src/core/text.ts`                          |
| Renderer isolation/security/locators    | `src/reader/ReaderView.ts`, `TextReader.ts`                |
| Provider schema/prompt/queue            | `src/analysis/`                                            |
| Closed library contract and demand      | `src/music/contract.ts`, `demand.ts`                       |
| Palette, affinity, no-repeat, bindings  | `src/music/matcher.ts`                                     |
| Actual playback and source lifecycle    | `src/music/engine.ts`, `controller.ts`, `library.ts`       |
| Pure base and music-specific scheduling | `src/audio/scheduler.ts`, `src/music/transitions.ts`       |
| Scene map, analytics, controls          | `src/ui/ScenePanel.tsx`, `MusicPlayer.tsx`, `Settings.tsx` |
| Public app shell/offline configuration  | `vite.config.ts`, `public/foliate-bootstrap.js`            |

Database settings namespaces include `analysis`, `scheduler`, `playback`, `musicRoot`, `palette:<bookId>`, `played:<bookId>`, `usage:<model>`, `cooldown:<model>` and `analysisStatus`. Position journal keys are `soundreader:position:<bookId>` in localStorage. No schema migration is required for the new settings entries. Scene schema changed, so `PROMPT_VERSION` is now **ru-music-contract-2**; older cached analyses remain stored but are not reused by the new model key.

## Skills and actual impact

See [SKILLS_REPORT.md](SKILLS_REPORT.md) for every search/installation. Existing find-skills and frontend-design were read. Added only `antfu/skills:vitest` and official `google-gemini/gemini-skills:gemini-api-dev` through the Skills CLI; CLI-generated lock hashes are committed. Vitest guidance shaped test/config separation and dependency injection; Gemini guidance directly caused `store:false` and current Interactions SDK use; frontend-design produced the deliberate blue-gray reader/scene-map layout. Other searches had no measurable impact. No helper agents were spawned.

## Known limits and next steps

1. Review the branch and run a real Gemini quality check with the user's own key. Default `gemini-3.8-flash` and structured-output/free-tier availability were verified from official Google pages on 2026-11-11; project-specific numeric quotas must be checked in AI Studio. Default budgets are application choices, not universal Google guarantees.
2. Connect the separate worker's real music library and validate its manifests against the exact shared contract. No real audio catalogue or downloads are included. Libraries smaller than 25 tracks cannot produce a full-size actual palette; the UI reports the available count. Exhausted no-repeat candidates cause silence, not a hidden repeat. Motifs intentionally override recent-history exclusion, but never bans/review/vocal constraints.
3. The current engine decodes whole audio files, keeps up to four cached buffers and starts a transition after decoding. ETA calculations are pure and tested; decoder prefetch/streaming is a future performance improvement. Very long audio can require substantial memory. Current/next-two analysis is eagerly queued, so the chapter ETA trigger is not needed to start those jobs.
4. Desktop Chromium is the supported music-folder target. OPFS also requires a secure origin; browser storage clearing or permission revocation can remove access. No cloud backup/sync or bulk deletion UI is provided.
5. EPUB chapter navigation is by spine section; multiple subchapter anchors inside one spine file are not presented as a separate nested TOC. All sections/titles of the supplied book were verified. DRM/PDF/MOBI are outside the import UI; TXT decoding supports UTF-8/CP1251, not UTF-16.
6. The UI is Russian. Typed English keys are scaffolded for the main interface; there is no complete English locale switch. Full accessibility auditing, real-library listening tests, cross-browser testing and performance profiling remain outside the evidence collected here.

No blocking architectural questions remain. Immediate next action is the coordinator's code review, followed by live Gemini and real-library checks when their inputs are available. Do not read prototype secrets, commit private books/audio, or change the pinned foliate revision without repeating reader tests.
