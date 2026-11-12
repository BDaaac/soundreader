# Independent MVP review (branch `mvp`)

Reviewer: Claude Code (Orca task `task_885d944e77d0`), 2026-11-11. Scope: commits `7c23ca1..4534e03` (`git log main..HEAD`, 9 commits). Read the handoff and architecture docs, the music contract and the approved research (01-architecture, 02-ai-analysis). Re-ran every check, read all of `src/` and `tests/`, and ran throw-away Playwright/Vitest probes (deleted, not committed) against the real `Passivki.epub` and a slow-decode scenario. No application code was changed.

**Verdict:** the checks are green and the reader core is solid. Two blockers in the analysis and music paths mean the "everything works" report doesn't hold for real inputs: (1) with realistic audio files, music never starts; (2) a mistyped API key permanently poisons the analysis cache. The analysis queue also spends the default daily budget on chapters the user has already read.

Counts: **2 Blocker · 8 Major · 12 Minor · 4 Nit**.

## Blocker

### B1. Music never starts when decoding takes more than about 1 s (tick epoch race)

`src/music/controller.ts:161`, `:217`, `:224`, `:252`, `src/ui/MusicPlayer.tsx:85`

Each call to `tick()` increments `this.epoch` first. `MusicPlayer` calls `music.tick()` every 1 s, and position changes call it too. A tick that is still awaiting `engine.transition()` (file read plus `decodeAudioData`) sees `epoch !== this.epoch` when it resumes. It returns before it sets `playedScene`, writes `played:<bookId>` history, or updates the track title. The next tick then still has `previous === undefined`, so it decides to switch again. It picks a track (randomly weighted) and calls `engine.transition('bgm')` again, which bumps the engine's bus epoch. That discards the decode that was in flight. If a decode always takes longer than the 1 s tick period, this loops forever.

- **Verified:** a probe that copied `tests/music.spec.ts` and added a 1.5 s delay to `decodeAudioData` produced **14 decodes, 0 `AudioBufferSourceNode.start` calls and no track after 12 s**. The status still said «Звук включён.».
- **Realistic trigger:** a 600 s ambient file (the contract example) or a long Opus BGM on an ordinary laptop or phone. The committed e2e decodes 2 s 8 kHz WAVs instantly, so it can't catch this.
- **Shorter decodes still misbehave:** any decode that straddles a tick boundary leaves the voice playing but unrecorded. The track can then flap, and `noRepeat` history is lost.
- **Fix:** don't let the periodic tick cancel an in-flight switch. Either serialize ticks (one promise chain, skipping timer ticks while a transition is pending), or split "decide" from "commit". Record `playedScene` and history once the controller decides to switch, and cancel only on book or library change. Add a unit test for `MusicController` with an injected slow engine, and change the e2e to delay decoding.

### B2. HTTP 400 (including an invalid Gemini key) permanently caches a neutral "heuristic" analysis

`src/analysis/queue.ts:223-237`, `src/analysis/schema.ts:106`

`e instanceof InvalidAnalysis || status === 400` counts as a validation failure. After two failures, `finish(..., neutralAnalysis(chapter), 'heuristic')` is stored under the **real** cache key `(hash, gemini-1, prompt, model)`. That key never expires, and `run()` treats any cached row as done.

- **Triggers:** Gemini returns **400 INVALID_ARGUMENT / API_KEY_INVALID for a bad API key**. A 400 also comes back if the API rejects the response schema or a request parameter.
- **Failure scenario:** the user pastes a key with a typo and enables analysis. At the default 20 RPD, 10 chapters a day (current, next two, then more) get permanently stored as neutral `slice_of_life/neutral` profiles. The real key never re-analyzes them. The UI shows «Локальный профиль», but there is no re-analyze or clear action, and wiping site data also deletes the books.
- **Demand and palette are poisoned too:** `MusicPlayer.tsx:40-45` includes heuristic rows in demand, so the palette fills with neutral slice-of-life slots.
- **Related fragility:** `validateAnalysis` requires the model to echo the 64-hex `chapter_id` exactly (`schema.ts:106`). One mis-copied character also leads to the same permanent fallback.
- **Fix:**
  - Classify only `InvalidAnalysis` (zod/coverage) as a validation failure. Treat 400/401/403/404 as configuration errors: pause the queue, don't reserve budget, don't advance `validationFailures`.
  - Store heuristic fallbacks under a separate key, or with a `retryAfter`, so a later valid configuration re-analyzes them. Exclude `source !== 'gemini'` from demand.
  - Inject `chapter_id` client-side instead of asking the model to echo it.
  - Add a «Проанализировать заново» action.
  - Add tests for a 400 with `API_KEY_INVALID`, and for 403 and 404.

## Major

### M1. The queue analyzes already-read chapters before upcoming ones and burns the daily budget in about 4 minutes

`src/analysis/queue.ts:29-36`, enshrined by `src/analysis/analysis.test.ts:65-69`

`priority = 3 + chapter` for everything outside current..current+2, so chapter 0 outranks chapter current+3.

- **Verified on Passivki:** after jumping to section 501, the pending order was `[500, 501, 502, 0, 1, 2, 3, 4, …]`. With the default 5 RPM and 20 RPD, the whole daily budget is spent within about 4 minutes, 17 of the 20 requests on chapters 0–16 the reader has passed. Moving to section 504 then gets no analysis for 24 h.
- **Contradicts the approved research:** 01-architecture §3 says priority is "the distance from the current reading position".
- **Fix:** sort forward chapters by distance (current, +1, +2, …), then backward chapters by distance. Consider ETA-driven lazy analysis (research 02, ETA ≤120 s) instead of eagerly draining the daily budget. Rewrite the test to assert the forward order.

### M2. A "paused" queue still sends a request every minute on 401/403/404 and reserves budget each time

`src/analysis/queue.ts:186-191`, `:210-221`

The quota reservation is written before the request. On 401, 403 or 404 the code sets `due` and the cooldown to +60 s, so the queue retries every minute indefinitely.

- **Failure scenario:** a model ID typo (404) or a restricted key (403) produces about 20 failing requests in 20 minutes and exhausts the 20-request rolling-day ledger. After the user fixes the setting, analysis stays blocked for up to 24 h.
- **The UI copy is misleading:** «Проверьте API-ключ…» implies a pause, but the queue keeps retrying.
- **Fix:** persist a `paused: 'config'` state that only a settings change clears. Release the local reservation for requests that fail with auth or config errors, so a fixed configuration isn't locked out by the rolling-day ledger.

### M3. The palette is built from whatever has been analyzed at the first «Включить звук», then frozen

`src/music/controller.ts:166-173`, `src/ui/MusicPlayer.tsx:40-49`

On the first tick without a stored palette, `buildPalette(current.demand, …)` runs as soon as `demand.scenes > 0`. In practice that is 1–3 chapters, possibly heuristic ones (see B2). The result is persisted and never rebuilt automatically, and the user isn't prompted.

- **Example:** if chapter 1 is a quiet `slice_of_life/eastern_fantasy` chapter, 25 of the slots come from 1–2 cue combinations. The `fill` loop then pads the rest with arbitrary tracks (any setting). Battle scenes 50 chapters later only find affinity tracks or nothing.
- **Fix:** don't auto-freeze from fewer than N analyzed chapters or scenes (for example 10 chapters or 50 scenes). Meanwhile use the library directly, through the matcher tiers, and prompt to rebuild once demand stabilises. Exclude heuristic analyses from demand.

### M4. Fallback tiers ignore the setting, so xianxia can get a western orchestra

`src/music/matcher.ts:45-46`, palette fill `:80-85`

`fallbackTier` excludes a same-cue track in another non-neutral setting (Infinity). But it accepts **any** setting for affinity neighbours (tier 3+). Setting only gives a ×1.1 weight inside the tier.

- **Example:** an `eastern_fantasy/battle` scene whose eastern battle tracks are all recent will play a `western_fantasy/epic` track. The contract marks this as critical ("cultivation/xianxia needs guqin/erhu, not a western orchestra").
- **Also inconsistent:** a western _battle_ track is excluded, but a western _epic_ track is allowed.
- **Fix:** make setting compatibility a hard filter in every tier (same setting or `neutral`). Order affinity tiers as same-setting, then neutral. Do the same in `buildPalette`'s slot ranking and fill. Add a test with a western neighbour.

### M5. Leitmotifs override the cue entirely, and «Предложить» binds the protagonist

`src/music/matcher.ts:107-116`, `src/ui/MusicPlayer.tsx:222-245`

A bound entity with dominance ≥0.5 returns its motif track regardless of cue or intensity, and it bypasses the no-repeat history. «Предложить для частых персонажей и мест» automatically binds the top 5 entities by chapter count, which is almost always the protagonist first. Each motif is chosen from the _first_ scene that mentions the entity.

- **Failure scenario:** one click and every scene the protagonist dominates (most of a web novel, including battle, sorrow and romance) plays the same track. That is monotony, not a leitmotif.
- **Fix:** apply a motif only when its track's cue is within the scene's cue or affinity family. Alternatively, use motifs only at entrances (first dominant scene after the entity's absence). Have the suggestion skip the top-1 POV character or require a minimum dominance spread. Pick the motif by the entity's modal cue.

### M6. Whole-file decoding: memory and switch latency

`src/music/engine.ts:69-77`

Each file is decoded fully into float32 PCM: 600 s × 48 kHz × 2 ch × 4 B ≈ **230 MB** for one contract-example ambient file. The cache holds 4 buffers shared by BGM and ambient, so it can reach about 1 GB.

- **Latency:** decoding happens _after_ the switch decision, so the "immediate 1.5 s" battle fade starts after a multi-second decode. B1 makes this worse.
- **Research recommendation not implemented:** pre-buffer at ETA ≤45 s (research 02 §lookahead).
- **Fix:**
  - Play ambient, and any track over a few minutes, through `HTMLAudioElement` → `MediaElementAudioSourceNode` (`loop` handled via `currentTime` or `loop`), or use streaming decode.
  - Bound the cache by bytes (`buffer.length * numberOfChannels * 4`), not by count.
  - Pre-decode the matcher's likely next track using the existing `lookAhead()`.

### M7. TXT: single-newline paragraphs collapse a whole chapter into one paragraph

`src/core/text.ts:14-20`, `:28-51`

`paragraphs()` splits only on blank lines. Many Russian TXT exports put one paragraph per line, with no blank lines and often indentation. For those files:

- every chapter becomes one paragraph, and the «Глава N» heading is merged into it;
- the model receives `[P0] <entire chapter>`, so there is exactly one scene per chapter;
- the scene map and scene-level music are lost.

No test covers this format.

- **Fix:** if the file has very few blank lines relative to line count, split on single newlines (or indentation). Emit the heading as its own paragraph. Add a fixture.

### M8. Keyboard reading is poor

`src/App.tsx:192-207`

- **Verified:** ArrowRight doesn't turn the page. There are no arrow, PageUp/PageDown or Space handlers on the app or on the foliate iframe.
- In DOM and tab order, the TOC comes **before** the page controls. With Passivki that is 2061 buttons to Tab through before reaching «Следующая страница».
- There is no skip link, and the current TOC item isn't scrolled into view, so at section 1500 the list starts at section 1.
- **Fix:**
  - Add key handlers for ←/→/PageUp/PageDown, and forward them from the iframe (foliate's `load` event exposes `doc`).
  - Make the TOC a single tab stop with roving focus, or move it after the reader in DOM order. Add a «К тексту» skip link.
  - Call `scrollIntoView({block:'nearest'})` on the `aria-current` item.

## Minor

1. **Every chapter boundary forces a new track**, even when the next scene has the same cue, setting and intensity (`src/music/transitions.ts:43`). With `noRepeatChapters=7`, a run of calm chapters cycles through the cue's slots and affinity tiers, and can end in silence. Fix: on a chapter boundary, switch only if `fallbackTier(newScene, currentTrack) > 0` or the affect distance is above the low threshold.
2. **Response schema dialect is unverified.** `z.toJSONSchema` emits `intensity` as `anyOf[{type:number,const:1},…]` and `word_count` with `exclusiveMinimum` (`src/music/contract.ts:45`, `src/analysis/schema.ts:41`). Gemini's structured-output subset may ignore `const` or `exclusiveMinimum` (weaker constraints) or reject them (see B2). Use `{type:'integer', enum:[1,2,3]}` and run one live call. `word_count` from the model is overwritten anyway, yet a model `0` fails the whole chapter: make it optional, or drop it from the model schema.
3. **`chapter_id` echo** (`schema.ts:106`, prompt `analyzer.ts:60`): set it client-side (see B2).
4. **Retry-After** (`queue.ts:43-59`) reads headers that the SDK error usually doesn't expose. Gemini puts `RetryInfo.retryDelay` (for example `"37s"`) in the error body. Parse it, otherwise 429s fall back to 30 s and more 429s follow.
5. **Sanitized EPUB sections lose their doctype** and are re-parsed as `text/html` (`src/reader/ReaderView.ts:91`). **Verified:** every probed Passivki section rendered in `BackCompat` (quirks) mode. XHTML-only constructs (`<title/>`, `<a/>`, `<div/>` self-closing) parse differently as HTML. Fix: serialize with `XMLSerializer` and keep `application/xhtml+xml` when the source was XHTML, or prepend `<!DOCTYPE html>`.
6. **A silent paragraph-0 fallback** (`ReaderView.ts:126`): when the rendered and stored block text differ, `Math.max(0, ps.indexOf(text))` maps the position to paragraph 0, or to the _first_ duplicate (`* * *`). Keep the previous paragraph instead, and log a counter in development. On Passivki, alignment was perfect in all probed sections (see Verified OK).
7. **Memory and periodic work:** all chapter texts load into React state (`src/App.tsx:148`); the JS heap was **95 MB after opening Passivki**. `enqueue` rewrites every queue row on each chapter change (`ScenePanel.tsx:58`). The music tick reads the palette from IndexedDB every second. Load chapter metadata only and fetch paragraphs on demand; cache the palette in the controller.
8. **Ambient** always uses the first matching file and switches on every scene change, with no skim or hysteresis guard (`controller.ts:254`). Flipping pages quickly makes the ambient bus chatter.
9. **`demand.leitmotif_candidates`** is neither filtered to recurring entities (`chapters ≥ 2`) nor capped (`src/music/demand.ts:99`). The contract says "recurring characters/locations".
10. **Contrast:** `#66788c` on the app background `#f4f6f9` is about **4.2:1**, below WCAG AA 4.5:1 for the small `.muted`, `.brand span` and `.book-row small` text (`src/style.css:79`, `:82-85`, `:136-140`).
11. **No app CSP** (`index.html`) while the API key sits in plain text in IndexedDB. Book iframes run with foliate's `allow-scripts allow-same-origin` sandbox, guarded by a regex sanitizer plus a meta CSP. The meta CSP holds by code reading (`script-src 'none'` also blocks `javascript:` URLs), but add a page-level CSP (`script-src 'self'; connect-src 'self' https://generativelanguage.googleapis.com; frame-src blob:`) as defence in depth.
12. **TXT heading regex** (`text.ts:40`) misses word numerals («Глава первая», «Часть вторая»), and any prose line that starts with «Часть 2 …» starts a new chapter. Require the line to be short or standalone.

Also noted, not counted separately: ETA and look-ahead (`src/audio/scheduler.ts:73-82`) are implemented and tested, but neither playback nor the queue uses them (acknowledged in HANDOFF). Consent can't be revoked in the UI once recorded (`Settings.tsx:139`, only the enable switch). The App error banner is never cleared after navigation.

## Nit

1. `estimateCost().outputTokens = 8192` but the request sets `max_output_tokens: 16384` (`src/analysis/analyzer.ts:46`, `:66`).
2. Test-only and dead code: `matchTracks` and `NullAudioSource` (`src/audio/source.ts:52`, `:73`) are used only in tests. Chapter `chunks` are computed and stored but never used.
3. «В очереди: N» counts pending jobs for every book and model (`src/ui/ScenePanel.tsx:53-55`).
4. In DEV, `readAnalysisSettings` merges `VITE_GEMINI_API_KEY`, and saving Settings then persists that key into IndexedDB (`queue.ts:303-305`).

## Test quality

- The unit tests mostly assert behaviour (scheduler rules, fallback tiers, quota gating, journal recovery). That part is good.
- `analysis.test.ts:65` asserts the buggy order `[2,3,4,0,1,5]` (M1).
- Gaps:
  - **No tests for `MusicController` or `AudioEngine`.** B1 lives there.
  - No tests for 400/401/403/404 classification (B2, M2), the setting leak in affinity tiers (M4), or single-newline TXT (M7).
  - No test that a heuristic fallback is retried after the configuration is fixed.
- The music e2e uses 2 s / 8 kHz WAV tones. Decoding is instant, so the e2e can't reveal decode-time races or memory. Add a variant with delayed decode.
- The e2e mocks Gemini with the app's own `neutralAnalysis`. It therefore never exercises a model response that differs from the app's assumptions (wrong `chapter_id`, missing `vocals` avoidance, overlapping scenes).

## Verified OK

- **Checks:** all seven npm checks pass (table below). Unit tests: 48 in 7 files; e2e: 5; production/offline e2e: 1.
- **Closed enums:** `cue`, `intensity`, `setting` and `ambient` are identical in `src/music/contract.ts`, the prompt (built from the same arrays, `analyzer.ts:58`), the zod scene schema, and the JSON schema sent to Gemini (`enum` for strings).
- **`library.json` / `ambient.json`:** field-for-field per MUSIC_CONTRACT. Root-contained paths, unique IDs, loop and intro bounds are checked. Eligibility is `reviewed && rating>=0`, with no vocals for BGM.
- **`demand.json`:** keys exactly per the contract. Proportions are scene-weighted, `cue_by_setting` is conditional, 25–40 slots with ≥1 slot per cue at ≥2%, and no prose.
- **Gemini request:** `store:false`, no tools, SDK retries off, 90 s timeout. The cache key is `(chapterHash, analyzerVersion, promptVersion, model)`.
- **Queue:** state survives reload (in-flight jobs get `due +120 s` and the reservation is kept). Web Locks keep a single consumer. No network call happens without key, consent and enable switch.
- **Real book (Passivki.epub, counts only):**
  - 2061 spine items; median 2518 words per section (p10 1210, p90 3325), 5 sections under 100 words, 12 over 5000.
  - The 2061-section split matches genuine web-novel chapters and suits reading and per-chapter analysis. The constraint is quota: at the default 20 RPD the whole book needs about 103 days, which is why M1 and M3 matter.
  - Import plus first open took 8.6 s; TOC: 2061 entries.
  - **Paragraph alignment:** in sections 1, 2, 6, 101, 501, 1001, 1501 and 2061, every rendered block matched the stored paragraph at the same index (123/123, 119/119, 170/170, 46/46, 270/270, 136/136, 146/146, 38/38).
  - Paging inside section 1001 advanced the locator through paragraphs 5→10→15→20. No page errors.
- **Scheduler matches the research:** EMA α=.35, Schmitt .42/.25 with middle-band retention, 2 paragraphs or 15 s confirmation, 90 s dwell (45 s dramatic), skim detection (>3 scenes in 30 s or a TOC jump; cleared by the 1 s non-movement tick after 10 s), WPM EWMA .15 with idle/skim rejection (persisted by `SchedulerPreview`).
- **Transitions:**
  - Battle, `dramatic_cut` and tension jumps switch immediately with a 1.5 s fade. Calm changes wait for the chapter boundary with a 4 s fade, and chapters of ≥5000 words use hysteresis.
  - The crossfade is equal-power (sin/cos curves scaled by the old gain and the loudness normalisation).
  - **Verified in Chromium:** `cancelAndHoldAtTime` followed by `setValueCurveAtTime` at the same time during an active curve does not throw.
  - Loop points and `intro_skip` work (e2e). The ambient bus defaults to −9 dB.
- **Matcher order:** exact → same cue and setting → same cue with neutral → affinity. Bans beat pins and motifs, and the no-repeat window covers the current and previous N chapters.
- **Positions:** the localStorage journal plus IndexedDB, newest wins, and an invalid journal is rejected.
- **TXT decoding:** UTF-8 (fatal), falling back to CP1251, with BOM handled.
- **Security:**
  - Git history (`git log -p --all`) contains no `.epub/.fb2/.wav/.opus`, `.env` (only `.env.example` with an empty value) or key-shaped strings. Passivki appears only as a path in HANDOFF.
  - `.gitignore` covers books, audio and `.env*`.
  - Nothing is logged to the console in `src/`.
  - The production build only reads `VITE_GEMINI_API_KEY` behind `import.meta.env.DEV`.
  - React renders all model strings as text; `TextReader` uses `textContent`.
- **390 px layout:** no horizontal overflow in the library, reader or Settings dialog (scrollWidth = clientWidth = 390; dialog 352 px). The Russian UI copy is consistent and clear.

## Check results (run by the reviewer, Windows, this worktree)

| Command                       | Result                                                                                                                                                                              |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run lint`                | PASS (exit 0)                                                                                                                                                                       |
| `npm run typecheck`           | PASS (exit 0)                                                                                                                                                                       |
| `npm test`                    | PASS: 48 tests, 7 files                                                                                                                                                             |
| `npm run build`               | PASS; PWA precache 45 entries (1594.59 KiB); main JS 476.28 kB, Gemini SDK chunk 389.56 kB, worker 393.66 kB                                                                        |
| `npm run test:e2e`            | PASS: 5/5                                                                                                                                                                           |
| `npm run test:e2e:prod`       | PASS: 1/1                                                                                                                                                                           |
| `npm run format:check`        | PASS                                                                                                                                                                                |
| Review probes (not committed) | slow-decode music: FAIL (B1); Passivki queue order: FAIL (M1); Passivki paragraph alignment: PASS; arrow-key paging: FAIL (M8); 390 px overflow: PASS; overlapping automation: PASS |

`npm ci` was not needed (`node_modules` was present and consistent with the lockfile; all checks ran).

## Skills

I read `.agents/skills/find-skills/SKILL.md`, then ran `npx skills find` for code review, React best practices, web security, accessibility, Playwright and Web Audio. I installed three skills project-locally with `--agent claude-code` (in `.claude/skills/`, recorded in `skills-lock.json`):

| Skill                                                          | Why chosen                           | Concrete impact on this review                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------------------------------------------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mattpocock/skills@code-review` (~880K installs)               | Most-installed review skill          | Its two axes, Spec vs Standards, made me check the code against the _approved research_ rather than the handoff's own claims. That surfaced M1 (it contradicts "priority = distance from position" in 01-architecture) and the unused look-ahead. Its smell baseline (Speculative Generality) gave Nit 2. Its "run two parallel sub-agents" step was **not** used because the dispatch forbids helper agents. Both axes were applied inline. |
| `addyosmani/web-quality-skills@accessibility` (~69K)           | Keyboard/contrast/WCAG 2.2 checklist | Drove the explicit keyboard-operability probe (ArrowRight; TOC tab order with 2061 stops: M8) and the contrast calculation (Minor 10). No live Lighthouse/axe run was available, so the a11y findings are manual, not a conformance claim.                                                                                                                                                                                                   |
| `vercel-labs/agent-skills@vercel-react-best-practices` (~890K) | React effect/re-render rules         | Low impact. It is mostly Next.js/server-oriented. Its `rerender-dependencies` rule pointed at effects keyed on the whole `chapters` array and a 1 s interval effect. That led to the heap measurement (Minor 7) and to tracing the interval-driven `tick()` (part of the path to B1, which itself was found by reading the controller).                                                                                                      |
| `find-skills` (pre-installed)                                  | Mandated discovery                   | Discovery only; no direct findings.                                                                                                                                                                                                                                                                                                                                                                                                          |
| `gemini-api-dev`, `vitest` (pre-installed by Codex)            | Context                              | Confirmed the Interactions request shape and `store:false`. No measurable impact on findings.                                                                                                                                                                                                                                                                                                                                                |

Not installed: the web-security candidates (≤890 installs, unknown authors), the Web Audio candidates (≤408 installs), and the Playwright skills (interactive CLI or test generation, not needed for the probes). Each would have had low install counts or no fit; no measurable impact.

## Resolution

Codex remediation, 2026-11-11. IDs `Minor N` and `Nit N` refer to the numbered findings above. All Blocker and Major findings have regression coverage. Google quota research and the explicit uncertainty about a highest-RPD model are recorded in [ANALYSIS_BUDGET.md](ANALYSIS_BUDGET.md).

| Finding  | Status                                                      | Resolution / regression evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1       | Fixed                                                       | Serialized controller ticks; only library/book changes invalidate transitions. Injected slow-engine regression in `controller.test.ts`; browser audio decoding delayed 1.5 seconds.                                                                                                                                                                                                                                                                                                                                                                                 |
| B2       | Fixed                                                       | 400/401/403/404 configuration pause, no heuristic final rows, client-assigned chapter identity and word counts, prompt v3, reanalysis action. `analysis.test.ts` covers each status and corrected-key recovery.                                                                                                                                                                                                                                                                                                                                                     |
| M1       | Fixed                                                       | Forward-only active range, bounded consecutive-section requests, per-section keys, separate bulk-model choice. Regression jumps from section 0 to 5 and verifies one call caches only sections 5 and 6.                                                                                                                                                                                                                                                                                                                                                             |
| M2       | Fixed                                                       | Persisted config fingerprint pause survives reload/timers; auth/config reservation refunded. HTTP status matrix verifies one request over five simulated days and recovery after key correction.                                                                                                                                                                                                                                                                                                                                                                    |
| M3       | Fixed                                                       | No automatic persistent palette; use full library through matcher until explicit creation. Ten analyzed chapters trigger a save/rebuild prompt; heuristic rows excluded. Controller regression proves first chapter does not freeze palette.                                                                                                                                                                                                                                                                                                                        |
| M4       | Fixed                                                       | Same or neutral setting required in every tier and palette fill; affinity orders same-setting before neutral. Western-neighbor regression in `music.test.ts`.                                                                                                                                                                                                                                                                                                                                                                                                       |
| M5       | Fixed                                                       | Motifs obey cue/affinity and recent history. Suggestions skip most frequent character and use modal cue. Unit regression excludes battle motif from sorrow; browser suggestion leaves protagonist unbound.                                                                                                                                                                                                                                                                                                                                                          |
| M6       | Fixed                                                       | All ambient and BGM over 180 seconds use media-element streaming; PCM cache capped at 64 MiB; lookAhead prepares short next-scene candidate. Engine tests cover streaming, pause/cleanup, reuse and byte cap. Media loop segment timing uses timeupdate and is not sample-accurate.                                                                                                                                                                                                                                                                                 |
| M7       | Fixed                                                       | Sparse blank-line TXT splits single newlines; heading is a separate paragraph. Russian single-newline regression in `text-regression.test.ts`; TXT browser restore regression also preserved.                                                                                                                                                                                                                                                                                                                                                                       |
| M8       | Fixed                                                       | Host/iframe arrow, PageUp/PageDown and Space handling; TOC one tab stop with arrow/Home/End focus; skip link and current-item scrolling. Keyboard unit regression and actual host/iframe browser pagination.                                                                                                                                                                                                                                                                                                                                                        |
| Minor 1  | Fixed                                                       | Same cue/setting/intensity and small affect change survives boundary; regression added.                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Minor 2  | Fixed; live validation unavailable                          | Wire intensity uses integer enum; model word_count omitted and computed locally. Official structured-output docs checked. No configured key exists, so no live call claimed.                                                                                                                                                                                                                                                                                                                                                                                        |
| Minor 3  | Fixed                                                       | Model need not return chapter_id; validated result receives local hash.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Minor 4  | Fixed                                                       | SDK message/structured RetryInfo retryDelay supported with regression.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Minor 5  | Fixed                                                       | XHTML parsed and serialized as XHTML; all sanitized sections carry standards-mode doctype. Browser checks CSS1Compat.                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Minor 6  | Fixed                                                       | Ambiguous/missing text matches preserve prior paragraph within section, never silently pick first duplicate. Exact rendered index still wins.                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Minor 7  | Partially fixed; lazy-text proposal rejected for this patch | Queue only writes changed rows and uses an index map; palette supplied by reactive subscription rather than read each second. Retaining chapter paragraphs is deliberate: both existing renderer contracts and synchronous TXT reflow require them, and the reported 95 MB includes renderer/import structures, not an isolated React-retention measurement. A storage/renderer contract migration without attribution would add risk to locator recovery. Full lazy loading is deferred pending a retained-heap profile; no reduced whole-book heap claim is made. |
| Minor 8  | Fixed                                                       | Retain matching ambient, choose among alternatives, suppress changes during skim and require two-second stability for replacement.                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Minor 9  | Fixed                                                       | Candidates require recurrence in at least two chapters and are capped at 30.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Minor 10 | Fixed                                                       | Muted foreground changed from #66788c to #526479.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Minor 11 | Fixed                                                       | Production app CSP restricts scripts, API connections, frames and objects. Dev server removes it for Vite's inline refresh preamble; book CSP remains active. Production offline check passes.                                                                                                                                                                                                                                                                                                                                                                      |
| Minor 12 | Fixed                                                       | Russian word numerals through tenth recognized; heading candidates capped at 100 characters and emitted separately.                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Nit 1    | Fixed                                                       | Single-section output estimate matches 16,384 request cap; batch cap scales explicitly to at most 65,536.                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Nit 2    | Fixed                                                       | Removed test-only NullAudioSource/matchTracks, their obsolete tests, chunk computation and storage. Existing stored extra fields are harmless and need no destructive migration.                                                                                                                                                                                                                                                                                                                                                                                    |
| Nit 3    | Fixed                                                       | Pending count scoped to active book, selected model and forward range.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Nit 4    | Fixed                                                       | Settings reads persisted/default configuration, not the DEV environment-key merge; saving unrelated settings cannot copy the environment secret into IndexedDB.                                                                                                                                                                                                                                                                                                                                                                                                     |

Additional notes: consent can now be unchecked in Settings; app error clears when opening/leaving a book. TXT reflow retains its saved character anchor instead of replacing it during intermediate layout, fixing a regression exposed by browser checks. Neutral profiles remain display-only. No private book text, key, audio file or browser artifact was committed.

## Re-review

Reviewer: Claude Code (Orca task `task_f735e664924a`), 2026-11-11. This section covers fix commits `f2a4e1e`, `cb8219f`, `b6248a4` and `ab775d1`. For each one I read the diff and reran the original probes on the current code. I also ran a mutation pass: I temporarily reverted each Blocker/Major fix, ran its regression test, then restored the file. The working tree is clean, and the probes and mutants were not committed.

**Verdict:** both blockers and 9 of the 10 Majors are fixed, with regression tests that fail when the fix is reverted. M7 is only partly fixed because its fix breaks a different TXT layout. The fixes introduce **3 new Major** and **4 new Minor/Nit** issues. Nothing blocks the MVP outright. I recommend fixing N1 to N3 before merge: N2 is a regression, and N1 and N3 waste the scarce free-tier budget.

### Checks (rerun)

| Command                 | Result                                                     |
| ----------------------- | ---------------------------------------------------------- |
| `npm run lint`          | PASS                                                       |
| `npm run typecheck`     | PASS                                                       |
| `npm test`              | PASS: **62 tests, 12 files**                               |
| `npm run build`         | PASS; precache 45 entries (1604.21 KiB); main JS 485.51 kB |
| `npm run test:e2e`      | PASS: 5/5                                                  |
| `npm run test:e2e:prod` | PASS: 1/1                                                  |
| `npm run format:check`  | PASS                                                       |

### Verdict per finding

"Mutant killed" means that with the fix reverted, the named test fails.

| Finding         | Verdict                | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1              | **Fixed**              | `tick()` is serialized with a `ticking` guard and the epoch only changes on book or library switch (`controller.ts`). My original slow-decode probe, now 3 s per decode (my 1.5 s on top of the spec's 1.5 s), gave **1 decode, 1 source start, track playing** (before: 14 decodes, 0 starts). Mutant killed by `controller.test.ts` "B1: repeated timer ticks…". **But `tests/music.spec.ts` still passes with B1 reverted**, so the browser test is not a B1 guard (see N4). |
| B2              | **Fixed**              | 400/401/403/404 now set a config-fingerprint pause. Failures never write a final heuristic row. `chapter_id` and `word_count` are set client-side, the prompt is v3, and ScenePanel has «Проанализировать заново». Mutants killed: dropping 400 from the config statuses (the 400 status-matrix test), and dropping the client `chapter_id` (2 tests).                                                                                                                          |
| M1              | **Fixed**              | Passivki probe: after jumping to section 501, active pending order is `500…509`, and already-read sections are excluded (`priority ≥ 100000`). Mutant (old priority plus backward enqueue) killed by the priority test, which now asserts forward order.                                                                                                                                                                                                                        |
| M2              | **Fixed**              | Pause persists until the key, model or batch budget changes, and the reservation is refunded. Both mutants killed by the 400/401/403/404 matrix: removing the pause write, and removing the refund.                                                                                                                                                                                                                                                                             |
| M3              | **Fixed**              | Before an explicit save, playback uses the whole library as an in-memory palette, and a hint appears at 10 analyzed chapters. Heuristic rows are excluded from demand. Mutant (persist on first tick) killed by `controller.test.ts` M3.                                                                                                                                                                                                                                        |
| M4              | **Fixed**              | A setting that is neither the scene's nor `neutral` is `Infinity` in every tier and in palette fill. Mutant killed by the music.test M4 test.                                                                                                                                                                                                                                                                                                                                   |
| M5              | **Fixed** (see N5)     | A motif must sit in the scene's cue or affinity tier. The suggestion skips the top character and uses the modal cue. Mutant killed by the music.test M5 test.                                                                                                                                                                                                                                                                                                                   |
| M6              | **Fixed**              | All ambient, and BGM over 180 s, play through `MediaElementAudioSourceNode`. The PCM cache is byte-capped at 64 MiB, and `lookAhead` pre-decodes short next tracks. Mutant (no streaming path) killed by `engine.test.ts`. Loop points on the streaming path use `timeupdate`, so they can overshoot by about 250 ms, as documented.                                                                                                                                            |
| M7              | **Partially fixed**    | Single-newline TXT now splits per line, and the heading is its own paragraph. Mutant killed by `text-regression.test.ts`. However, the new heuristic breaks hard-wrapped TXT (see N2).                                                                                                                                                                                                                                                                                          |
| M8              | **Fixed**              | Arrow, PageUp/PageDown and Space work on the host and inside the iframe. The TOC is a single tab stop with roving focus, there is a skip link «К тексту», and the current TOC item scrolls into view. Mutant killed by `keyboard.test.ts`; `reader.spec.ts` presses ArrowRight and PageDown in the browser.                                                                                                                                                                     |
| Minor 1–6, 8–12 | Fixed (code reading)   | Checked in the diff: setting-aware boundary rule, integer `enum` intensity, local `chapter_id`, RetryInfo parsing, XHTML serialization with a doctype, ambiguity-preserving locator, ambient stability, recurring and capped motif candidates, `#526479` muted colour (≈5.9:1 on `#f4f6f9`), production CSP, extended heading regex.                                                                                                                                            |
| Minor 7         | **Rejection accepted** | Lazy chapter text would change the renderer and locator contract. With no retained-heap attribution, deferring it is reasonable for the MVP. Keep it on the backlog once there is a heap profile.                                                                                                                                                                                                                                                                               |
| Nit 1–4         | Fixed                  | Confirmed in the diff.                                                                                                                                                                                                                                                                                                                                                                                                                                                          |

### Batching and forward-only queue against the free-tier budget

- **Real packing (mocked Gemini, Passivki):** at the default `batchTokens = 100000`, requests carried **6, 3 and 3 sections**, about 72k input characters each, with `max_output_tokens` of 65,536 and 49,152. The usual packet for a typical Passivki section (median about 17.8k characters) is about **3 sections**, not the 4 used in ANALYSIS_BUDGET.md.
- **Throughput:** at 20 RPD that is about **60 sections a day**, about 10 hours of reading at the book's pace. That is enough for a day of reading, and since the queue is forward-only, the whole book (about 35 quota days) never needs analyzing.
- **Eager drain:** the queue still spends the day's budget within minutes on the next about 60 sections. A large TOC jump later the same day then gets no analysis. This is acceptable for the MVP; an ETA-gated window would keep some budget back.
- The budget is weakened by N1 (order inversion and fragmented packets) and N3 (all-or-nothing packet failure).

### New issues introduced by the fixes

**Major**

1. **N1. The rate-limit gate stamps `due` on single jobs, which inverts order and fragments packets.** `src/analysis/queue.ts:232-234`
   - When rate-limited, only the first job gets `due = nextAllowed(..., tokens of its packet)`. On the next 2 s tick that job is filtered out, and the following job's packet (different token total) gets an earlier `due`.
   - **Evidence:** `nextAllowed(usage, 85000) = 60000` versus `nextAllowed(usage, 30000) = 27000` for the same usage. In the Passivki probe the third request covered **504–506 while 503, the next section to read, was skipped**; 503 later needs its own one-section request.
   - **Effect:** the TPM gate binds under the defaults, because the conservative estimate is about 25k per section. So every such gap both reorders analysis and costs an extra request out of 20 a day.
   - **Fix:** keep a queue-wide `nextAllowedAt` (like `cooldown:`) and always start from the lowest-priority pending job; never stamp `due` for rate limits. Add a test where two jobs have different packet sizes.

2. **N2. TXT regression: hard-wrapped files split into lines.** `src/core/text.ts:15-21`
   - `blank < lines.length / 5` switches to single-newline splitting. In a Gutenberg-style file (wrapped at about 70 columns, blank line between paragraphs, 6 lines per paragraph) blank lines are about 14% of lines, so **5 paragraphs become 30 line fragments**. Probe: `paragraphs()` returned 30, and `splitTxt()` returned 31 including the heading. Before the fixes this case was correct.
   - **Effect:** analysis receives broken sentences, and locators and paging are per line.
   - **Fix:**
     - Prefer blank-line splitting whenever blank lines exist between text blocks.
     - Use single-newline splitting only when there are almost no blank lines (for example `blank < lines.length / 50`), or when most lines start with an indent or end with sentence punctuation.
     - Add a hard-wrapped fixture next to the single-newline one.

3. **N3. Packet failure is all-or-nothing, and nothing adapts.** `src/analysis/analyzer.ts:110`, `:119-122`; `src/analysis/queue.ts:281-294`
   - One invalid section makes `rows.map(validateAnalysis)` throw, which marks **every** section in the packet as invalid. A second failure defers all 3–8 sections, including the next one to read, for **24 h**.
   - The timeout stays fixed at 90 s while `max_output_tokens` grows to 49,152–65,536. A 3-section packet producing about 12–15k output tokens can plausibly exceed 90 s. That error has no status, so it backs off and retries **the same packet**, with each retry reserving one of the 20 daily requests.
   - Not live-verified (no key in the worktree).
   - **Fix:**
     - Validate per section and keep the valid ones.
     - On `InvalidAnalysis` or a timeout, retry the failed sections singly (halve the packet) before counting a failure.
     - Scale the timeout with the packet size.
     - Do one live measurement of packet latency.

**Minor**

4. **N4. The browser e2e doesn't guard B1.** With B1 reverted, `tests/music.spec.ts` still passes (probably because pending-decode deduplication reuses the in-flight promise). Only the unit test protects B1. Add assertions on the decode/start counts, as my probe does, so a restart loop fails the e2e.
5. **N5. Leitmotifs now obey the no-repeat window** (`src/music/matcher.ts`, motif branch). A bound motif can recur at most once per 8 chapters. That weakens the contract's "repetition creates leitmotifs" principle; M5 asked for cue compatibility, not history exclusion. Exempt motifs from history, or use a shorter motif-specific window (for example 1–2 chapters).
6. **N6. Any HTTP 400 pauses the whole queue with a key/model message.** `src/analysis/queue.ts:270-279`. A content- or size-specific 400 (an oversized packet, or a schema-complexity rejection for many sections) stops all analysis until the user changes settings. The message never mentions that lowering the packet budget is the relevant fix. Distinguish `API_KEY_INVALID` from other 400s, and for the others retry once as single sections first.

**Nit**

7. **N7.** The `development-csp` plugin's regex (`vite.config.ts`) expects `<meta http-equiv="Content-Security-Policy"` on one line, but `index.html` splits the tag across lines. The strip never matches, so the plugin is dead code. The dev server therefore runs with the production CSP; it works today, but the plugin is misleading.

**Counts:** original findings: 2/2 Blockers fixed, 9/10 Majors fixed, 1 Major partially fixed (M7), 1 Minor rejection accepted. New issues: **0 Blocker, 3 Major, 3 Minor, 1 Nit**.

## Re-review resolution (2026-11-11)

This table supersedes conflicting descriptions in the earlier Resolution table: M7 now handles both TXT conventions, motifs override recent history, and only key/auth-related HTTP 400 pauses the model queue. Reviewer text above is retained as historical evidence. The accepted original Minor 7 deferral is unchanged.

| Finding    | Status           | Fix and regression evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Commit    |
| ---------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| N1 (Major) | Fixed            | Quota gating stores model-wide cooldown, leaving per-job due unchanged. A 55k/15k/15k packet remains ordered over 20 ticks and fresh queue instances under TPM pressure. Restoring single-job quota due kills the N1 regression.                                                                                                                                                                                                                                                                               | `5d688b5` |
| N2 (Major) | Fixed            | Explicit internal blank lines split blocks; wrapping within each block is normalized into one paragraph. Five six-line paragraphs remain five, or six including chapter heading. Restoring the old density heuristic kills N2.                                                                                                                                                                                                                                                                                 | `77ff190` |
| M7         | Fixed completely | Leading/trailing blank padding is removed before choosing a paragraph convention; single-newline text remains separate paragraphs, including short padded chapters and headings. Restoring blank-line-only splitting kills M7.                                                                                                                                                                                                                                                                                 | `77ff190` |
| N3 (Major) | Fixed            | Validate each numbered section independently, accept reordered unique section IDs, retain valid sections immediately, and retry only missing/invalid sections singly. Invalid packets and timeouts persist singleton retry mode across reload before any validation penalty; only repeated singleton validation failures receive the longer delay. Timeout scales at 90 seconds per section; in-flight lease includes another 30 seconds. Partial-result, timeout and retry-splitting mutants were all killed. | `5d688b5` |
| N4 (Minor) | Fixed            | Music e2e delays each decode by 3 seconds, then observes 4 further seconds and requires exactly one decode and one BGM source start. Reverting the B1 guard and epoch behavior produced **7 decodes instead of 1**, failing the browser test. Healthy run passes.                                                                                                                                                                                                                                              | `7040f35` |
| N5 (Minor) | Fixed            | Cue/setting-compatible bound motifs override no-repeat history; bans still win and unrelated cues remain excluded. Restoring the history exclusion kills the N5 unit regression. UI description corrected.                                                                                                                                                                                                                                                                                                     | `7040f35` |
| N6 (Minor) | Fixed            | Key-specific 400 retains configuration pause/refund; content/size 400 splits the packet once into singleton retries. A singleton rejected with 400 becomes blocked until explicit reanalysis, while other sections continue. The test exercises packet rejection, singleton rejection, following-section success and reanalysis. Restoring blanket 400 pause kills N6.                                                                                                                                         | `5d688b5` |
| N7 (Nit)   | Fixed            | Dev CSP regex accepts whitespace/newlines before http-equiv. Browser assertions verify absent CSP in development and present CSP in production. Restoring the one-line regex fails development e2e with one meta tag instead of zero.                                                                                                                                                                                                                                                                          | `bc3777d` |

All temporary mutations were restored with `finally` cleanup and are not committed. Final normal checks: lint PASS; typecheck PASS; unit **70/70 in 12 files**; build PASS (45 precache entries, main JS 486.75 kB); development e2e **5/5**; production e2e **1/1**; format:check PASS; diff whitespace check PASS. No tests skipped.

Live packet latency remains **unmeasured**: `.env`, `.env.local`, `GEMINI_API_KEY` and `VITE_GEMINI_API_KEY` are absent. Provider tests are mocked and do not claim real model quality or timing. A future authorized live test should measure sections per packet, total latency and partial-failure rate without recording book text or keys. The timeout scaling is a conservative policy, not a benchmark result.

## Re-review 2

Reviewer: Claude Code (Orca task `task_ebc052db008e`), 2026-11-11. This section covers fix commits `5d688b5`, `77ff190`, `7040f35`, `bc3777d` and `929c103`. Method, as in the previous round:

- I read the diff and reran every check.
- I reran my probes: Passivki with mocked Gemini, TXT layouts, packet partial-failure and timeout using the real `AnalysisQueue` on fake-indexeddb, slow decode, and B1 reverted in the browser e2e.
- I mutation-tested each fix: temporarily reverted it, ran its test, then restored the file.

The probes and mutants were not committed, and the working tree is clean.

### Checks

| Command                 | Result                                                     |
| ----------------------- | ---------------------------------------------------------- |
| `npm run lint`          | PASS                                                       |
| `npm run typecheck`     | PASS                                                       |
| `npm test`              | PASS: **70 tests, 12 files**                               |
| `npm run build`         | PASS; precache 45 entries (1605.39 KiB); main JS 486.75 kB |
| `npm run test:e2e`      | PASS: 5/5                                                  |
| `npm run test:e2e:prod` | PASS: 1/1                                                  |
| `npm run format:check`  | PASS                                                       |

### Verdict per finding

| Finding                     | Verdict                  | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N1 (packet order)           | **Fixed**                | The rate-limit gate now sets a model-wide cooldown instead of stamping `due` on one job. Passivki probe after jumping to section 501: requests carried 6 (sections 0–5, chosen before the jump), then 3, 3 and 3 sections. Analyzed sections are **500–508 contiguous; 503 is no longer skipped**, and the next pending sections are 509, 510, 511. The 48 s gap before the third request is the TPM window, as expected. Mutant (stamp `due` again) killed by the N1 test. |
| N2 (hard-wrapped TXT)       | **Fixed**                | Probe: 5 hard-wrapped paragraphs give 5. Mutant (always split on single newlines) killed. **But the new rule reopens M7 for a common layout (see R1).**                                                                                                                                                                                                                                                                                                                     |
| M7 (single-newline TXT)     | **Partially fixed**      | A pure single-newline chapter, including one padded with blank lines at the start or end, splits correctly. A single-newline chapter containing **any interior blank line** collapses (see R1).                                                                                                                                                                                                                                                                             |
| N3 (all-or-nothing packets) | **Fixed** (test gap, R2) | Per-section validation: my queue probe with sections 0–2 where 1 is invalid cached 0 and 2 immediately and retried 1 alone. The timeout scales to 90 s × sections. A failed packet is retried as single sections. Mutants killed: throw on one invalid section; fixed 90 s timeout. Mutant **survived**: removing the head-job `!job.retrySingle` guard (`queue.ts`, packet build).                                                                                         |
| N4 (B1 e2e)                 | **Fixed**                | `music.spec.ts` now asserts 1 decode and 1 source start after a 3 s decode plus 4 s of extra ticks. With B1 reverted, the e2e **fails** (decode-count assertion). The slow-decode probe is covered by this test.                                                                                                                                                                                                                                                            |
| N5 (motif history)          | **Fixed**                | A cue-compatible motif again overrides recent history. Mutant (history check reinstated) killed by music.test.                                                                                                                                                                                                                                                                                                                                                              |
| N6 (any 400 pauses all)     | **Fixed**                | Only 401/403/404, or a 400 matching `API_KEY_INVALID`, pauses the queue. Another 400 splits the packet once; a single rejected section becomes `blocked` and the rest of the queue continues. Mutant (no split branch) killed by the N6 test.                                                                                                                                                                                                                               |
| N7 (dev CSP regex)          | **Fixed**                | The regex is now multiline-aware. Mutant (old one-line regex) killed by `reader.spec.ts`, because the dev page keeps the production CSP.                                                                                                                                                                                                                                                                                                                                    |
| Earlier fixed findings      | Still fixed              | B1, B2, M1–M6, M8 and the Minors: the full suite passes, and the round-1 mutants are still covered by the same tests, which are unchanged or extended.                                                                                                                                                                                                                                                                                                                      |

### New issues

**Major**

1. **R1. Single-newline TXT with a blank line inside a chapter collapses again.** `src/core/text.ts:14-21`
   - `paragraphs()` now splits on blank lines whenever the chapter contains **any** interior blank line.
   - Many Russian TXT exports put one paragraph per line but leave blank lines around scene breaks, epigraphs or `* * *`.
   - Probe:
     - 20 one-line paragraphs with one blank line in the middle give **2 paragraphs**.
     - With `\n\n* * *\n\n` in the middle, they give **3**.
     - `splitTxt('Глава 1\n\n' + …)` gives a 3-paragraph chapter instead of 21.
   - This is the original M7 failure: the scene map and scene-level music are lost, and the model sees a few giant paragraphs.
   - **Fix:** split on blank lines into blocks, then decide **per block**. Inside a multi-line block, split on single newlines when most lines start with an indent or dash, or end in sentence punctuation. Join the lines when they are hard-wrapped (similar line lengths, no terminal punctuation). Add the mixed fixture next to the N2 and M7 fixtures.

**Minor**

2. **R2. The head-job `retrySingle` guard is untested.** Removing `&& !job.retrySingle` from the packet-build condition (`src/analysis/queue.ts`) passes all tests. Without the guard, a persistently invalid section at the head is always re-packed with fresh neighbours. Because `validationFailures` increments only for single-section requests, it would then retry every 60 s indefinitely, spending budget. Add a test where the invalid section is first and fresh sections follow it.
3. **R3. A persistently timing-out section blocks the whole queue.** In my probe, with transport errors, the three-section packet failed. Section 0 was then retried alone on every backoff (four reservations in four attempts), while sections 1 and 2 were **never attempted**, because the model-wide cooldown holds everything behind the head job. At the 1 h backoff cap that is still up to about 20 requests a day. This is pre-existing backoff behaviour, but single-section retries now make it the steady state. After N single-section timeouts, mark the section `blocked` (like the content-400 path) and continue.
4. **R4. A systematic non-key 400 blocks sections one at a time.** If every request returns 400 (for example the model rejects the response schema), each single-section attempt keeps its reservation and marks one section `blocked`. That uses up to 20 requests a day, and each section needs a manual «Проанализировать заново». Pause the queue after, for example, 3 consecutive single-section 400s.

**Nit:** none new.

### Free-tier budget (re-measured)

- Default packets carry **3 Passivki sections**, about 68–95k input characters each.
- TPM gating spaces the third request about 48 s after the second, which is correct.
- At 20 RPD that is about **60 sections a day** in reading order, with no gaps. That is adequate for a day's reading.

### Merge recommendation

**Not ready.** One Major remains: R1, the reopened M7 for mixed TXT layouts. It affects TXT import only; EPUB/FB2 and the Passivki path are sound. After a targeted R1 fix with its fixture, the branch is **ready with minors**: R2 to R4 can follow. The other N1–N7 fixes, the forward-only packet queue and the music fixes are verified and guarded by tests that fail when the fix is reverted.

**Counts:** N1, N3, N4, N5, N6 and N7 fixed. N2 fixed, but its rule reopened M7, which stays partially fixed. New issues: **0 Blocker, 1 Major, 3 Minor**.

## Re-review 2 resolution (2026-11-11)

The following current statuses supersede the historical M7/R1 and queue-retry descriptions above. Original Minor 7's accepted lazy-text deferral remains unchanged.

| Finding | Status | Resolution and evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Commit    |
| ------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| R1 / M7 | Fixed  | Whole-text layout classification uses blank-line ratio and block votes; each block uses terminal punctuation, indentation/dialogue markers, median line length and width regularity. Explicit scene breaks remain independent. Synthetic fixtures cover wrapped, single-newline, mixed, short unpunctuated mixed paragraphs and interior blank/scene-break lines. Earlier N2 five-by-six wrapped paragraphs and M7 padded chapters still pass. The old any-blank-line rule fails the R1 regressions.                                                 | `3ccf810` |
| R2      | Fixed  | New regression first fails section 0 alone, then adds fresh unmarked sections 1 and 2 and reloads the queue. Section 0 must retry alone and increment its singleton validation count. Removing only the head-job `!job.retrySingle` guard now fails this test.                                                                                                                                                                                                                                                                                       | `a05c926` |
| R3      | Fixed  | Non-quota transport failures use per-section due/backoff, leaving later ready sections eligible; only 429 and quota limits use model-wide cooldown. After three singleton transport failures, the section is blocked with a persistent per-section UI error and existing reanalysis action. Unit test proves neighbours finish during head backoff, the cap survives reload/enqueue, and retry resets it. Browser test reloads a failed section and successfully retries through the UI. Both global-cooldown and missing-cap mutants fail.          | `a05c926` |
| R4      | Fixed  | Persist a model/config-scoped signature and consecutive count of non-key 400 responses; pause after **two identical failures**, including packet-to-singleton repeats. Restore affected jobs to pending so a corrected configuration can resume without individually unblocking each section. Clear the streak on successful responses or other HTTP statuses; a different 400 signature starts at one. Tests cover reload, pause, config recovery, different messages and intervening success. Raising the threshold to three fails the regression. | `a05c926` |

Final checks: `lint` PASS; `typecheck` PASS; `test` **77/77, 12 files**; `build` PASS (**45** precache entries, main JS **488.59 kB** uncompressed); `test:e2e` **6/6**; `test:e2e:prod` **1/1**; `format:check` PASS; `git diff --check` PASS. Temporary mutation edits were restored before final checks and were not committed. No skipped tests.

TXT layout inference remains heuristic for intrinsically ambiguous unpunctuated text; no parser can recover authorial paragraph intent when the source supplies identical evidence for wrapping and paragraph boundaries. The committed fixtures exercise the actual reviewed failures and all three requested layout classes, without private-book content. No new live model-quality or latency measurement is claimed.

## Re-review 3

Reviewer: Claude Code (Orca task `task_e2800957fad5`), 2026-11-11. This section covers fix commits `3ccf810` and `a05c926`, plus the resolution notes in `39be0f3`. Method, as in the previous rounds:

- I read the diff and reran every check.
- I reran my TXT probes, using synthetic text only: hard-wrapped, single-newline, mixed with interior blank lines or `* * *`, the earlier N2/M7 cases, dialogue, an epigraph block, and `splitTxt` with headings.
- I ran queue probes against the real `AnalysisQueue` on fake-indexeddb: timeout skip-ahead, a 400 on every request, one bad section at different packet positions, a 429, and a one-hour 503 outage. I ran the outage on this round's code and on the round-2 `queue.ts`.
- I mutation-tested every fix: temporarily reverted it, ran its tests, then restored the file.

The probes and mutants were not committed, and the working tree is clean.

### Checks

| Command                 | Result                                                     |
| ----------------------- | ---------------------------------------------------------- |
| `npm run lint`          | PASS                                                       |
| `npm run typecheck`     | PASS                                                       |
| `npm test`              | PASS: **77 tests, 12 files**                               |
| `npm run build`         | PASS; precache 45 entries (1608.04 KiB); main JS 488.59 kB |
| `npm run test:e2e`      | PASS: 6/6                                                  |
| `npm run test:e2e:prod` | PASS: 1/1                                                  |
| `npm run format:check`  | PASS                                                       |

### TXT probes (paragraph counts)

| Case                                                                    | Expected | Got               |
| ----------------------------------------------------------------------- | -------- | ----------------- |
| 5 hard-wrapped Russian paragraphs × 6 lines (N2)                        | 5        | **5** (`wrapped`) |
| 20 indented one-line paragraphs, one interior blank line (R1)           | 20       | **20** (`lines`)  |
| The same with `\n\n* * *\n\n` in the middle (R1)                        | 21       | **21**            |
| 20 unindented one-line paragraphs, one interior blank line              | 20       | **20**            |
| Pure single-newline / padded with blank lines (M7)                      | 20 / 20  | **20 / 20**       |
| Wrapped block + 20 one-line paragraphs + wrapped block                  | 22       | **22** (`mixed`)  |
| 4 unpunctuated dash-dialogue lines + blank + 20 one-line paragraphs     | 24       | **24**            |
| 2-line epigraph + two 10-line blocks                                    | 22       | **22**            |
| `splitTxt`: `Глава 1` + mixed 20 lines, `Глава 2` + 5 lines             | [21, 6]  | **[21, 6]**       |
| `splitTxt`: two chapters of hard-wrapped paragraphs                     | [6, 2]   | **[6, 2]**        |
| lib.ru style: hard-wrapped, paragraphs marked by indent, no blank lines | 4        | 1 (see S4)        |

### Verdict per finding

| Finding                   | Verdict                                         | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ------------------------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1 (mixed TXT collapses)  | **Fixed**                                       | Every R1, N2 and M7 probe above is correct. Layout is now decided per block, with a document vote as a tie-breaker. Mutants killed: dropping the local `lines` decision, using only the document layout, dropping the `mixed` vote, dropping the short-line rule. Mutants **survived**: removing the indent/dash `marked` rule, and calling `paragraphs()` from `splitTxt` without the document layout (S3).                                                                                                                                                                                                                                                                                |
| M7 (single-newline TXT)   | **Fixed**                                       | This was partially fixed in round 2. With R1 fixed, the mixed-layout case now holds as well.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| R2 (head `retrySingle`)   | **Fixed**                                       | The new R2 test kills the mutant that survived in round 2.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| R3 (timeout blocks queue) | **Fixed as specified, but regresses (S1)**      | Probe: section 0 times out every time, out of 3 sections. Calls were `[0,1,2]`, `[0]`, `[0]`, `[1]`, `[0]`, `[2]`. Section 0 is `blocked` after 3 single-section failures, sections 1 and 2 are analyzed, and 6 requests are reserved. With section 1 failing out of 5, it is the only section blocked, and 4 are done. ScenePanel shows the failure, and «Проанализировать заново» resets the counter. Mutants killed: model-wide cooldown restored, never blocking, the ScenePanel alert removed (`reader.spec.ts` R3). Mutant **survived**: `enqueue` no longer keeps `transportFailures` (S3). **Dropping the model-wide cooldown for every non-429 error regresses 5xx outages (S1).** |
| R4 (repeated 400s)        | **Fixed as specified, with a side effect (S2)** | Probe: a 400 on every request gives 2 requests, then the queue pauses with the new message. All sections stay `pending` with `retrySingle`. Earlier the queue blocked one section per request. Two bad sections in positions 1 and 5 of 8 are each `blocked`, the other 6 are done, and nothing pauses. Mutants killed: threshold, success reset, fingerprint check. Mutants **survived**: the reset on non-400 errors, and the requeue of earlier rejected keys at pause (S3).                                                                                                                                                                                                             |
| Earlier findings          | Still fixed                                     | B1, B2, M1–M6, M8, N1–N7: the full suite and e2e pass, and the earlier regression tests are unchanged or extended. The 429 path still uses the model-wide cooldown. In my probe, a section rate-limited on every request retried alone and was never blocked.                                                                                                                                                                                                                                                                                                                                                                                                                               |

### New issues

**Major**

1. **S1. A Gemini 5xx outage now uses up the whole daily request ledger and blocks sections.** `src/analysis/queue.ts`, transport-error branch.
   - R3 made **every** non-429 error per-section. A 503 "model is overloaded" (frequent on the free tier), other 5xx errors, and fetch failures while `navigator.onLine` is true no longer back off the whole model. Each failure only delays its own section, so the next ready section is sent on the next 2 s tick, limited only by RPM.
   - Probe: 30 sections at default settings (5 RPM, 20 RPD), with every request returning 503 for one hour.

     | Code               | Requests | Sections blocked | Local ledger afterwards                           |
     | ------------------ | -------- | ---------------- | ------------------------------------------------- |
     | This round         | **20**   | **4**            | Full: "Пауза до …: лимит запросов."               |
     | Round-2 `queue.ts` | 7        | 0                | Not full; backoff of 30 s, 1, 2, 4, 8, 16, 32 min |

     This round's code sent 12 of the 20 requests in the first 4 minutes.

   - **Effect:** after the outage ends, analysis stays stopped for up to 24 hours because the local ledger is full. Each blocked section also needs a manual «Проанализировать заново». The quota-preserving behaviour the budget design depends on is lost for the most common transient error on the free tier.
   - **Fix:**
     - Use per-section skip-ahead and the 3-strike block only for timeouts. Timeouts are the size-specific case R3 was about, and the R3 test already throws a `TimeoutError`.
     - For status ≥ 500 and for network errors, restore the model-wide cooldown with exponential backoff, and do not count them toward `transportFailures`.
     - Add a test where every request returns 503: assert a bounded number of requests and no blocked sections.

**Minor**

2. **S2. One rejected section at the head of a packet pauses the whole queue.** The packet's 400 and the head section's single-section retry carry the same message, which counts as two identical 400s. The resolution notes say this is intended ("including packet-to-singleton repeats").
   - Probe: section 0 out of 5 is content-rejected. Calls were `[0..4]`, then `[0]`, then the queue paused. Nothing was analyzed, and analysis resumes only after a settings change.
   - With the same bad section in position 1, it is blocked alone and the other 4 are analyzed.
   - The head is always the next section to read, so this is the most likely position. It contradicts N6: "the rest of the queue continues".
   - **Fix:** count a repeat only when the new rejection includes a section that was not in the previous rejected set. In practice, that means two single-section rejections on different sections.
3. **S3. Five fix paths are untested.** These mutants survived:
   - Removing the `marked` indent/dash rule. The 2-line dialogue fixture is already split by the short-line `mixed` fallback.
   - Not passing the document layout from `splitTxt`.
   - `enqueue` no longer preserving `transportFailures`. A re-enqueue on navigation would reset the 3-strike counter.
   - Not resetting the 400 streak on a non-400 error.
   - Not requeueing earlier rejected keys at pause. A section blocked by a single-section 400 just before the pause would stay blocked after the settings change.

   Add one assertion each. The last two matter most.

**Nit**

4. **S4. Hard-wrapped TXT that marks paragraphs only by indent, with no blank lines, becomes a single paragraph.** This is the lib.ru style. Probe: 4 indented paragraphs × 6 lines give **1**. This is pre-existing: the round-1 code also gave 1. `blockLayout` could split a `wrapped` block before lines that start with an indent, when the indent is rare (for example, under 30% of lines). This is a backlog item, not a merge blocker.

### Merge recommendation

**Not ready, one small fix away.**

- R1 (and with it M7), R2, R3 and R4 are fixed as specified and covered by tests that fail when the fix is reverted.
- TXT import is sound for every layout I probed except the pre-existing lib.ru case (S4).
- S1 is a regression in R3's fix. Under a routine Gemini 503 overload it spends the whole free-tier day and blocks sections, which the round-2 code did not.
- **Restore the model-wide backoff for 5xx and network errors, and keep per-section skip-ahead for timeouts only, with a 503 test.** After that the branch is **ready to merge with minors**: S2 and S3 can follow, and S4 goes to the backlog.

**Counts:** R1, R2, R3 and R4 fixed; M7 is now fully fixed. Mutants: **11 of 16 killed**, 5 survived (S3). New issues: **0 Blocker, 1 Major, 2 Minor, 1 Nit**.

## Re-review 3 resolution (2026-11-11)

This table supersedes the preceding re-review verdicts. Implementation and regression tests: `7d25d87`.

| Finding                  | Status      | Resolution and evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------ | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1 (Major)               | Fixed       | Network errors and 5xx use persisted model-wide exponential cooldown (30 seconds through one hour); they neither increment section failure/attempt counters nor split packets. Success clears the outage streak. Two one-hour simulations (503 and fetch failure), including navigation and queue recreation, assert at most seven requests, no blocked sections, no final cache, and successful recovery without exhausting the 20-request ledger. Timeouts retain skip-ahead and the three-singleton failure limit. |
| S2 (Minor)               | Fixed       | Only consecutive identical singleton rejections of distinct sections trigger a systemic pause. A packet rejection followed by its rejected head blocks only that head, and neighbours continue. The N6 regression now uses the same rejection message for both calls.                                                                                                                                                                                                                                                 |
| S3 (Minor)               | Fixed       | Added long unpunctuated indent/dash paragraphs, a short chapter inheriting wrapped document layout, navigation before the third timeout, a timeout interrupting identical 400s, and recovery of the earlier rejected section after a systemic pause. All five previously surviving mutations were individually applied, killed by these behavioral tests, and restored.                                                                                                                                               |
| S4 (Nit, optional)       | Deferred    | The pre-existing lib.ru format (hard-wrapped prose with rare indents and no blank lines) still merges paragraphs. Supporting indent boundaries introduces another layout heuristic; leave this explicitly optional backlog item for dedicated fixtures rather than expand the final queue fix.                                                                                                                                                                                                                        |
| R1, R2, R3, R4, M7       | Fixed       | Existing regressions pass; R3 now distinguishes provider outages from section timeouts, and R4 requires two distinct singleton rejections.                                                                                                                                                                                                                                                                                                                                                                            |
| B1, B2, M1-M6, M8, N1-N7 | Still fixed | Full unit and browser suites pass. Earlier accepted Minor 7 rejection remains unchanged.                                                                                                                                                                                                                                                                                                                                                                                                                              |

Verification on this revision:

| Check                   | Result                     |
| ----------------------- | -------------------------- |
| `npm run lint`          | PASS                       |
| `npm run typecheck`     | PASS                       |
| `npm test`              | PASS: 83 tests in 12 files |
| `npm run build`         | PASS                       |
| `npm run test:e2e`      | PASS: 6/6                  |
| `npm run test:e2e:prod` | PASS: 1/1                  |
| `npm run format:check`  | PASS                       |

All API behavior is tested with deterministic mocks; no live Gemini quota was spent.

## Re-review 4 (final)

Reviewer: Claude Code (Orca task `task_cec90773c7d2`), 2026-11-11. This section covers fix commit `7d25d87` and the resolution notes in `c72c747`. Method:

- I reran all 7 checks.
- I reran the one-hour outage probe and the head-section rejection probe with the real `AnalysisQueue` on fake-indexeddb, plus the other queue probes from round 3.
- I mutation-tested S1 to S3: temporarily reverted each fix, ran its tests, then restored the file.
- I did a regression sweep of queue order, TXT layouts and slow-decode music.

The probes and mutants were not committed, and the working tree is clean.

### Checks

| Command                 | Result                                                     |
| ----------------------- | ---------------------------------------------------------- |
| `npm run lint`          | PASS                                                       |
| `npm run typecheck`     | PASS                                                       |
| `npm test`              | PASS: **83 tests, 12 files**                               |
| `npm run build`         | PASS; precache 45 entries (1608.32 KiB); main JS 488.87 kB |
| `npm run test:e2e`      | PASS: 6/6                                                  |
| `npm run test:e2e:prod` | PASS: 1/1                                                  |
| `npm run format:check`  | PASS                                                       |

### Queue probes

All probes use 2 s ticks. The outage probes use the default 5 RPM and 20 RPD, with 30 sections and one hour of failures.

| Probe                                                          | Requests | Blocked            | Result                                                                                                                                  |
| -------------------------------------------------------------- | -------- | ------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| Every request returns 503 "overloaded"                         | **7**    | **0**              | One packet `[0..3]` retried at 0, 1, 2, 4, 8, 16 and 32 min. Same as the round-2 code; round 3 used 20 requests and blocked 4 sections. |
| Every request fails with `TypeError('Failed to fetch')`        | 7        | 0                  | Same backoff.                                                                                                                           |
| Every request returns 500                                      | 7        | 0                  | Same backoff.                                                                                                                           |
| Section 0 of 3 always times out (`TimeoutError`)               | 6        | section 0          | Sections 1 and 2 are analyzed. R3 still holds.                                                                                          |
| Section 1 of 5 always times out (`Error('Request timed out')`) | 8        | section 1          | The other 4 sections are analyzed.                                                                                                      |
| **Section 0 of 5 rejected with 400 (head of packet)**          | 6        | **section 0 only** | Sections 1–4 are analyzed, and the queue does not pause. In round 3 this paused the whole queue.                                        |
| Section 1 of 5 rejected with 400                               | 6        | section 1 only     | Sections 0, 2, 3 and 4 are analyzed.                                                                                                    |
| Every request returns the same 400                             | 3        | 0                  | Pauses after two single-section rejections on different sections. Round 3 paused after 2 requests.                                      |
| Two adjacent sections rejected with the same 400               | 3        | 0                  | Pauses, by design: this cannot be told apart from a systematic 400. Changing settings recovers it (R4 test).                            |
| Section 0 always returns 429                                   | 4        | 0                  | The model-wide cooldown backs off; the section is never blocked.                                                                        |

### Verdict per finding

| Finding                               | Verdict               | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S1 (5xx outage drains the ledger)     | **Fixed**             | Only HTTP 408, or a status-less error whose name or message says timeout, counts as a timeout. Timeouts keep per-section skip-ahead and the 3-strike block. Every other failure (5xx, network, 429) sets a model-wide cooldown, using a separate escalating `outageAttempts:<model>` counter. These failures do not touch `attempts`, `transportFailures` or `retrySingle`. In the probes above, a one-hour outage uses 7 requests and blocks nothing. Mutants killed: old classification (every non-429 error per-section), no outage cooldown, no escalation, broken timeout detection. Mutant **survived**: not resetting `outageAttempts` after a success (Nit S5). |
| S2 (head rejection pauses everything) | **Fixed**             | Packet rejections no longer count toward the streak. Only single-section rejections on **distinct** sections with the same message and config count. Head-of-packet probe: section 0 is blocked alone and 4 are analyzed. Mutants killed: counting packet rejections again, adding packet keys to the streak.                                                                                                                                                                                                                                                                                                                                                           |
| S3 (untested fix paths)               | **Fixed**             | All five round-3 survivors are now killed:<br>• the indent/dash `marked` rule, by the S3 marked-paragraph tests;<br>• the document layout passed from `splitTxt`, by the S3 wrapped-document test;<br>• `enqueue` keeping `transportFailures`, by R3;<br>• the streak reset on non-400 errors, by the S3 timeout-between-rejections test;<br>• the requeue of earlier rejected keys at pause, by R4.                                                                                                                                                                                                                                                                    |
| S4 (lib.ru indent-only TXT)           | **Deferral accepted** | Pre-existing since round 1, and recorded in the resolution and HANDOFF. The probe still gives 1 paragraph for 4. This is a backlog item.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

### Regression sweep

- **Queue order (N1/M1):** with N1 reverted (stamp `due` instead of the model-wide cooldown), the N1 test fails. The forward-priority and TPM-gating tests pass. This round only changed the error paths, so I did not rerun the Passivki browser probe; round 2 had already verified it.
- **TXT layouts (N2/M7/R1):** every round-3 probe gives the same counts:
  - hard-wrapped: 5;
  - single-newline with one blank line: 20;
  - with `* * *`: 21;
  - pure or padded: 20 and 20;
  - mixed: 22;
  - dash dialogue: 24;
  - epigraph: 22;
  - `splitTxt`: [21, 6] and [6, 2].
- **Slow-decode music (B1):** `music.spec.ts` passes. With B1 reverted (no `ticking` guard, epoch bumped on every tick), the e2e **fails** on the decode-count assertion.

Mutants this round: **13 of 14 killed**. These were 7 for S1/S2, the 5 re-run S3 survivors, and 2 regression mutants (B1 and N1).

### New issues

No Blockers, Majors or Minors.

**Nit**

1. **S5. Nothing tests that a success resets the outage counter.** After a long outage, a success clears `outageAttempts`, but removing that delete passes all tests. Without it, the first 5xx after recovery would wait up to the 1 h cap. Add one assertion to the S1 test.
2. **S6. `src/analysis/queue.ts` now starts with a UTF-8 BOM** (added in `7d25d87`). It is harmless to Vite, TypeScript and Prettier, but it is the only BOM in `src/` and shows up as a diff on line 1. Remove it when you next touch the file.

### Final merge recommendation

**Ready to merge `mvp` into `main`.**

- Both original Blockers (B1, B2) and all original Majors (M1–M8, with M7 completed by R1) are fixed and guarded by tests that fail when the fix is reverted.
- Every finding from the re-review rounds is fixed: N1–N7, R1–R4, S1–S3.
- S4 is an accepted, documented deferral. The two remaining Nits (S5, S6) and the accepted Minor 7 deferral can go to the backlog.
- All 7 checks pass. The free-tier budget now holds under a provider outage: 7 requests per outage hour, as before round 3.

**Counts:** S1, S2 and S3 fixed; S4 deferral accepted. Regression sweep clean. New issues: **0 Blocker, 0 Major, 0 Minor, 2 Nit**.

## Post-merge live validation and nit resolution (2026-11-11)

| Finding          | Status                                                   | Evidence                                                                                                                                                                                                                                                                      |
| ---------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| S5               | Fixed                                                    | After an outage and success, the next outage waits 30 seconds, not the old escalated delay; the regression fails when the success reset is removed.                                                                                                                           |
| S6               | Fixed                                                    | queue.ts is UTF-8 without a BOM.                                                                                                                                                                                                                                              |
| Original Minor 2 | Provider acceptance verified; local correctness retained | A real nested-schema constraint-state error was reproduced and fixed by removing wire range/length bounds; successful HTTP 200 results on 3.5 Flash and Flash-Lite, strict local Zod checks retained. See the full live request ledger and limitations in ANALYSIS_BUDGET.md. |

The full-packet live replay exposed model output errors; the final prompt was strengthened but could not be live-replayed under the ten-request cap. No claim of reliable live default-model analysis is made.

### Final checks for live-validation follow-up

All seven commands pass: lint, typecheck, test (**91 tests / 12 files**), build, test:e2e (**6/6**), test:e2e:prod (**1/1**), format:check. The production output was scanned against the actual local key without printing it: no match. The key remains ignored and untracked; the throw-away runner was deleted. MUSIC_CONTRACT.md is byte-identical to the music-library worktree at handoff.
