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
