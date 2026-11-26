# Independent review: music-library toolkit (`music-library` branch)

Reviewer: Claude (Orca worker, task `task_d4571e8c8b99`), 2026-11-11.
Scope: `tools/music-library/` at `077f0e5`, plus its consumer on `mvp` (`f9fe2d8`,
`src/music/contract.ts`, `library.ts`, `engine.ts`, `demand.ts`). Toolkit code was not modified.
All runs used fresh, gitignored workdirs under `tools/music-library/output/review-run/`.

**Verdict.** The export is schema-compatible with the reader (zod accepts it), and the
mechanics are solid: ingest, caching, loudness, the review server and the tests all check out.
The problems are in the semantics and the robustness:

- Two contract fields mean different things to the producer and the consumer
  (`intro_skip`, the fallback `loop`).
- The DB write pattern loses human review decisions under concurrency.
- A model-load failure silently overwrites good tags.
- The headline 41.7 % accuracy is fragile.

No Blockers. Six Majors.

| Severity | Count |
| -------- | ----: |
| Blocker  |     0 |
| Major    |     6 |
| Minor    |     9 |
| Nit      |     7 |

---

## Findings

### Major

**M1. `intro_skip` is skipped twice: the toolkit's value is already removed, and the app seeks past it again.**
`src/soundlib/process.py:165` stores the seconds trimmed from the _source_. `src/soundlib/export.py:52` exports that value.
The consumer, `mvp/src/music/engine.ts:158` (media element) and `:207` (`source.start(0, intro_skip)`), seeks the _exported_
file to `intro_skip`. The README (`intro_skip … do not apply that trim a second time`) contradicts what the app does.
_Repro:_ fixture `Тихое начало — тест.mp3` (4 s digital silence + music). Export gives `intro_skip: 3.99`, `duration: 55.93`.
The app then starts 3.99 s into already-trimmed audio, so it drops the 2.5 s fade-in and ~1.5 s of music. On the 48-track
set the values are only 0–0.15 s, which is why nobody noticed.
_Fix:_ export `intro_skip: 0` (or a separately detected musical intro, in processed coordinates). Record the source trim
under a tool-internal key. Amend `MUSIC_CONTRACT.md` to say that `intro_skip` is relative to the exported file.

**M2. The fallback loop `[0, duration]` is always emitted, so the app loops every track forever, including the baked fades.**
`src/soundlib/audio.py:43,45,70` returns the whole file as the "no loop" fallback. `src/soundlib/models.py:73` makes `loop`
a non-nullable tuple. The consumer loops whenever `loop` is non-null (`engine.ts:159-170,196-201`), and `onBgmEnded` only fires for
`!source.loop` (`engine.ts:217`). As a result:

1. BGM rotation never advances.
2. Each cycle plays the baked 2.5 s fade-out and then the 2.5 s fade-in, a ~5 s dip.

_Measured:_ 9 of my 14 exported BGM tracks used the fallback (zod check: `loops non-null 14/14`). The reader's zod already
allows `loop: null` (`contract.ts:70`).
_Fix:_ emit `loop: null` when no candidate passes the threshold. This needs `loop: tuple[float,float] | None` in `Playback` and
regenerated schemas. For ambient (always looped), do not bake a fade-out into the loop region, or crossfade the seam.

**M3. Lost update: `tag`, `process` and `ingest` overwrite concurrent review decisions.**
Each command snapshots all tracks first (`tagging.py:113`, `process.py:104`, `ingest.py:26`). It then writes the whole stale
JSON back with `INSERT OR REPLACE` (`tagging.py:147`, `process.py:169`, `ingest.py:41`, `db.py:46-51`).
_Repro (done):_ I ran `tag_library` on a copy of the DB and approved the last track through `review_track` while it ran.
Afterwards the track was back to its stale `rating=-1`, and the approval was gone. A first-time `tag` takes about 2 s per track
(10+ min for 300 tracks), so reviewing while tagging is a natural workflow. The README promise "Rerunning tag never overwrites
reviewed tags or ratings" only holds when nothing runs at the same time.
_Fix:_ do the read-modify-write per track inside `BEGIN IMMEDIATE`: re-read the row and update only the fields the command owns
(`proposals`/`proposal`/`tags`-if-unreviewed, or `processed`). Better still, keep review state (`reviewed`, `rating`, `tags`) in its
own columns or table that the pipeline commands never write.

**M4. If CLAP fails to load, `tag` exits 0 and overwrites every unreviewed track's tags with defaults.**
`tagging.py:102-106` turns any model-init exception into `{"layer":"clap","reason":"OSError"}`. `tagging.py:144-146` then replaces
`proposal` and, for unreviewed tracks, `tags` with a features-only merge. That merge has no cue or setting voter, so it falls back to
`slice_of_life`/`neutral` with confidence 0.
_Repro (done):_ on a copy of the tagged DB, `HF_HOME=<empty> HF_HUB_OFFLINE=1 soundlib tag` → exit 0. **31/31** unreviewed tracks
changed to `cue=slice_of_life`, `field_confidence.cue=0`. The good CLAP cache entries were still on disk but were not used.
The message `OSError` doesn't tell the user that the model is missing from the HF cache.
_Fix:_

- When a requested layer cannot initialize, fail with a non-zero exit and an actionable message: model id, revision,
  "unset HF_HUB_OFFLINE or run once online", and `str(exc)` (this is safe for non-SDK errors).
- Never replace a proposal with one built from fewer layers.
- Keep `--no-clap` as the explicit opt-out.

**M5. The blind LLM evaluation would leak labels through filename-stem titles.**
`ingest.py:58` falls back to `path.stem` when there is no ID3 title. **26/48** test files have no title tag, so their "title"
becomes curated, label-bearing names: `05_Fourth_Sword_Violent_Giant`, `07_Mu_Zixi_Quiet_Evening`,
`02_Scheming_Weasel_Elder_Rage`, `04_Investigations_Bluffing_Time`. `tagging.py:18-22` sends that title in blind mode.
The current 20/48 is CLAP-only, so it is unaffected. But as soon as a Gemini key is supplied, the blind LLM and combined numbers
will be inflated. The handoff's statement "No folder names/path enter blind LLM metadata" is literally true but misleading.
_Fix:_ store `title_source: "tag"|"filename"`. In blind mode, send an empty title for filename-derived ones (or evaluate the LLM
only on tracks with embedded tags). Report LLM accuracy separately for the two groups.

**M6. `setting`, which the contract marks critical, is never `eastern_fantasy`, and the evaluation doesn't measure it.**
Blind CLAP setting predictions on the 48 tracks, a library curated for a cultivation novel: `western_fantasy` 20, `scifi` 19,
`modern` 6, `neutral` 3, `eastern_fantasy` **0**. That includes `Ishikari Lore` (album _Far East_: eastern 0.445 vs western 0.526)
and `03_Guzheng_City_Outer_Court`. The `eastern_fantasy` prompt (`clap.py:32`) relies on instrument names
(guqin/guzheng/erhu/dizi/pipa) that the CLAP text tower probably doesn't ground well. Plainer prompts ("Chinese traditional music",
"East Asian pentatonic melody") moved only 4/48 to eastern, so this is not a one-line fix either. There are no setting labels,
so the true error rate is unknown. That is the problem: the field the contract calls critical has no measurement at all.
_Fix:_ label setting for the 48 tracks, which is quick for a human. Evaluate setting alongside cue. Consider an
`eastern_fantasy` prior from `demand.json` (`setting.eastern_fantasy: 0.95`). See the tagging section.

### Minor

**m1. loudnorm silently falls back to dynamic mode, and Opus overshoots the −2 dBTP ceiling.**
`process.py:53` requests `linear=true`, but ffmpeg switches to dynamic (compressing) mode when a linear gain would break TP.
The toolkit never reads `normalization_type`. _Measured:_ `Ishikari Lore` (input −22.57 LUFS, TP −0.17) went **dynamic**. After
Opus encoding its true peak is **−1.6 dBTP**, above the −2 target. The other 14 tracks stayed linear.
_Fix:_ parse and record `normalization_type` from pass 2. When it would be dynamic, prefer linear gain capped by TP and
export the lower measured LUFS. The app already compensates from `loudness_lufs` (`engine.ts:230`). Also measure and record the
output true peak; consider TP −3 to absorb Opus overshoot.

**m2. Errors carry no context.**
`ingest.py:72`, `process.py:172`, `tagging.py:106,136` record only `type(exc).__name__`. Without ffmpeg on PATH, `ingest` prints
one `FileNotFoundError` per file and no hint that ffmpeg is missing (verified). Redacting SDK messages makes sense for Gemini only.
_Fix:_ add a `shutil.which("ffmpeg"/"ffprobe")` preflight with an actionable message. Include `str(exc)` for local OSError and
CalledProcessError (ffmpeg stderr tail).

**m3. The CLI crashes after committing when stdout is redirected and a title contains non-cp1251 characters.**
`cli.py:108` calls `print(json.dumps(..., ensure_ascii=False))`. On this machine the preferred encoding is cp1251.
_Repro (done):_ `soundlib rate <id> 1 > out.txt` for a track titled `古筝 夜曲` raises `UnicodeEncodeError` and exits 1, even
though the DB write succeeded. This affects `rate`, `search` and `gaps` whenever they are logged, as the handoff's own logs were.
Chinese titles are likely in a xianxia library.
_Fix:_ `sys.stdout.reconfigure(encoding="utf-8")` at startup, or `ensure_ascii=True` when not a TTY.

**m4. Keyboard and review-desk hazards (headless Chromium walkthrough).**
`review.html:27-47` (keydown handler at :45):

- In edit mode the focused `<select>` swallows ←/→. ArrowRight, the "next track" key, changed `cue` from Бой to Величие
  instead of navigating, which is easy to miss before pressing 1.
- Navigating away from an unsaved edit discards it silently.
- The status line shows only «Проверен», not whether the track was approved or rejected.
- The next track never auto-plays. The reviewer has to press Space for every track, an extra keystroke ×300 against a
  2–3 h budget.

_Fix:_ handle ←/→/1/2/Esc at document level even when a select has focus (`e.preventDefault()`, then step the select with
↑/↓ only). Warn or auto-save on navigation with dirty edits. Show «Одобрен/Отклонён». Add an optional auto-play-next.

**m5. Re-ingesting an edited source file duplicates the music.**
`ingest.py:35-43`: a changed file gets a new hash, so it becomes a new unreviewed track. The old approved record keeps the same
`source_path`. If both end up approved, the export contains the same piece twice. If the old one is ever reprocessed (for example
with a new `--bgm-lufs`), `process.py:120-121` errors on it on every run.
_Fix:_ when a path that already exists arrives with a new hash, mark the old record superseded and offer to carry its review over.

**m6. The features layer can never change a merged tag while CLAP is present, but it is still credited.**
`tagging.py:15` sets weights, and `audio.py:116` sets features' field confidence. The maximum features vote is 0.10 × 0.5 = 0.05.
The minimum CLAP vote is 0.6 × ⅓ = 0.2 for intensity and 0.6 × ½ = 0.3 for vocals. `tag_sources` still exports `"features"` for every track.
_Fix:_ either credit only the layers that agree with the final value, or give features a weight that can actually matter, set on
reviewed data.

**m7. 41.7 % hinges on one mapping choice, and the evaluation reports no uncertainty.**
`evaluate.py:9-16`: 7 of the 20 correct predictions come from `04_system_alchemy→awe`, which the handoff itself calls ambiguous.
With `→mystery` the score is **13/48 = 27 %**. The 95 % Wilson interval for 20/48 is **[29 %, 57 %]**. The 48 files form only
**31** clusters at CLAP cosine ≥0.98: 25 are near-identical-style 56.03 s generated clips, 4–5 per folder. The prompts also echo
the folder names ("…for a mighty ruler" for `epic_sovereign`, "mischievous" for `comedy_trolling`, `clap.py:16-30`). This
falls short of tuning on the results, but it is not label-blind authoring either.
_Fix:_ report the CI, the majority baseline, per-class precision/recall, both alchemy mappings, and the cluster count. Freeze prompts
before looking at folder names when building the next test set.

**m8. Processing is serial and decodes each file about 5 times.**
`process.py:104-170`: trim decode, loudnorm pass 1, pass 2+encode, remeasure, and the loop decode run one after another.
_Measured:_ 122 s for 1 363 s of audio (0.09× realtime) → about **80 min for 300 × 3-min tracks**. Tagging is about 2.1 s/track on CPU
(48 tracks / 99.6 s, model cached), so roughly 10–15 min for 300. Memory is fine: the largest buffer is a whole-file mono float32
at 22 kHz, about 32 MB for 6 min.
_Fix:_ add a `ProcessPoolExecutor` over tracks (ffmpeg is the bottleneck), and run the loop search on the pass-2 output already decoded.

**m9. Cross-component (app side): the reader re-gains ambient to the BGM reference.**
`engine.ts:230` applies `relativeGain(-21 - loudness_lufs)` to ambient too, capped at ×2 (+6 dB). The toolkit's −30 LUFS ambient
target therefore becomes about −24 in the app before `ambientDb`. This isn't a toolkit bug, but one side should own the ambient
level. Raise it with the mvp owner and the contract.

### Nit

- n1 `review.py:37`: `"testserver"` is in the production `allowed_hosts`. Pass it only from tests.
- n2 `cli.py:27`: the default for `evaluate --output` is hard-coded to `.soundlib/accuracy.json` and ignores `--workdir`.
- n3 `review.html:7`: long underscore titles overflow horizontally at 375 px (`h1` needs `overflow-wrap:anywhere`).
  «Уверенность: 48%» reads as a calibrated probability; consider «Оценка модели».
- n4 `audio.py:93-95`: beat tracking runs on three concatenated windows, so the splice points add onsets. Octave errors
  show up as `Investigations` 184.6 BPM and `Controlled Chaos` 161.5 BPM.
- n5 `export.py:53`: `tag_confidence` stays the machine's confidence even after a human changed the tags.
- n6 Filename-stem titles reach the reader with numeric prefixes (`08_Shennong_Herb_Garden`). Strip `^\d+_` and underscores for display.
- n7 GET `/api/tracks` and `/audio/*` have no token, so any local process can read full source paths, including the Windows
  username. Browsers are protected by SOP and the Host check. This is acceptable for a loopback tool; note it in the README.

---

## Export compatibility (mvp zod, the real consumer)

I imported `mvp/src/music/contract.ts` directly with Node 26 type-stripping and parsed the exports with
`librarySchema`/`ambientLibrarySchema` (throw-away script in the scratchpad, nothing committed to mvp):

| Export                                                                                                                                      | Result                                                          |
| ------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Handoff's `output/test-library` (3 BGM, 0 ambient)                                                                                          | library.json **OK**, ambient.json **OK**                        |
| My fresh run `output/review-run/lib`: 14 BGM (2 per folder + Cyrillic-path fixtures incl. a 3.5 s clip and a 4 s-silence intro) + 1 ambient | library.json **OK (14)**, ambient.json **OK (1)**, all eligible |
| mvp `buildDemand()` output (via a copy of `demand.ts`) → `soundlib demand` / `gaps`                                                         | Accepted: 32 slots, gaps computed                               |

**Verdict: schema-compatible, no Blocker.** The semantic mismatches are M1 (`intro_skip`), M2 (`loop` fallback) and m9 (ambient gain).
`scripts/verify_library.py` also passes on both exports.

---

## Tagging quality analysis

**Setup check.**

- _Blindness of the audio layers:_ CLAP and features consume only decoded audio (`audio.py`, `clap.py:66-83`).
- _Cache isolation:_ the cache key is `[VERSION, hash, kind, layer, metadata, model]`, so blind and normal LLM entries are separate.
  Sharing audio-layer cache entries is legitimate.
- _Normal proposals:_ the evaluator rejects normal-only proposals.
- _Problems:_ the title leak (M5) affects only the future LLM layer. The prompt wording echoes folder names (m7).

**Reproduction.** In a fresh workdir, blind tagging took 99.6 s (model already cached; 390 s in the handoff included the download).
Result: CLAP = combined = **20/48 (41.7 %)**, identical to the report.

| Baseline / variant (measured on the same 48; _indicative only_, not a tuning result) |                               Correct |
| ------------------------------------------------------------------------------------ | ------------------------------------: |
| Majority class / uniform over the 6 folders                                          |                            8 (16.7 %) |
| **Current: CLAP zero-shot, 13 labels**                                               | **20 (41.7 %)**, Wilson 95 % [29, 57] |
| Same, alchemy mapped to `mystery` instead of `awe`                                   |                             13 (27 %) |
| Per-label mean-centering of scores (unsupervised calibration)                        |                                    21 |
| Restrict labels to the 6 cues present (proxy for a demand.json prior)                |                                    22 |
| Mean-centering + restriction to present cues                                         |                         **27 (56 %)** |
| 3-prompt-per-cue ensemble I wrote blind, no tuning                                   |         16; collapses to `comedy` 31× |
| 1-NN on CLAP embeddings, plain leave-one-out                                         |   42, **inflated by near-duplicates** |
| 1-NN, leave-_cluster_-out (cos ≥0.98 clusters excluded)                              |                             23 (48 %) |
| 3-NN / 5-NN, leave-cluster-out                                                       |                               18 / 11 |

**Confusion (rows = truth).**

| Truth         | Predictions                                           |
| ------------- | ----------------------------------------------------- |
| comedy        | 8/8 ✓                                                 |
| awe           | 7/8 ✓                                                 |
| epic          | 4 epic, 4 comedy                                      |
| slice_of_life | 4 awe, 3 comedy, 1 travel; **0 correct**              |
| mystery       | 5 awe, 3 dread; **0 correct**                         |
| battle        | 3 tension, 1 battle, 1 each comedy/dread/triumph/epic |

The model over-predicts two labels (awe 16×, comedy 16×), so their precision is only 0.44–0.50. Six of the 13 labels are never
predicted. Confidence _is_ a useful ranking signal: the top third by confidence scores 11/16 correct, the bottom third 2/16.
That supports confidence-sorted review, but the values are not calibrated probabilities.

**Recommended improvements, cheapest first, with expected impact.**

1. **Use the book's `demand.json` as a prior.** Multiply the cue softmax by the demand distribution, or at least drop cues with
   zero demand. Expected gain: +2 to +7/48 here; in real use it depends on how many cues the book uses (typically 8–11 of 13).
   Cost: about 10 lines. Combine it with #2.
2. **Per-label calibration.** Subtract each label's mean score over the library (or z-score per label) before the argmax. This
   breaks the awe/comedy collapse; +1 alone, and +7 combined with #1 on this set. Fit a temperature on reviewed tracks so that
   `confidence` gets closer to a probability.
3. **kNN or a linear probe over reviewed tracks.** This is the biggest lever once humans have reviewed about 5–10 tracks per cue.
   Leave-cluster-out 1-NN already reaches 23/48 with only about 7 references per class. Use cluster- or album-grouped CV, because
   the plain LOO 42/48 is near-duplicate leakage. Blend it with zero-shot until each cue has at least 5 reviewed examples.
4. **Prompt ensembling, validated, not assumed.** My untuned generic set _lost_ 4 points, so prompt sets have to be chosen on a
   held-out labelled set. Expected ±5. Do this only after a second test set exists.
5. **Per-window pooling.** Score each of the 3 (or 6–8) 10 s windows and pool logits (mean, or max for sparse cues like
   battle/triumph) instead of pooling embeddings. Expected 0 to +3. Mostly helps long tracks whose middle differs from the
   intro and outro.
6. **Title/album through the CLAP text tower** (text–text similarity to the cue prompts). This is cheap and needs no API key.
   It is only valid on embedded tags: on this set it would measure the filename leak (M5). Expected gain is unknown until that is fixed.
7. **Setting:** add human setting labels for the 48 tracks. Test prompts that describe sound rather than instrument names.
   Use `demand.setting` as a prior (0.95 eastern for this book). Measure before trusting any eastern/western split.

---

## Audio processing checks (measured on 15 processed outputs)

| Check                                                                       | Result                                                                                                                                             |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Two-pass loudnorm uses the same trim, asetpts and fade chain in both passes | ✓ (`process.py:16-81`)                                                                                                                             |
| Integrated loudness of exported Opus (ffmpeg `ebur128`)                     | BGM −20.9…−21.1 LUFS (14 files), ambient −29.9 LUFS ✓                                                                                              |
| Normalization mode                                                          | 14 linear, **1 dynamic** (m1)                                                                                                                      |
| True peak after Opus                                                        | −1.6 … −9.5 dBTP; **no clipping**; one track 0.4 dB over the −2 ceiling (m1)                                                                       |
| Silence trim                                                                | 4 s leading-silence fixture → trimmed 3.99 s; trailing 7.8 s removed on `Controlled Chaos` ✓ (but see M1)                                          |
| Fades                                                                       | 2.5 s; clamped to 1.75 s on the 3.5 s clip ✓                                                                                                       |
| Loop points                                                                 | 5/14 BGM candidates, all inside `[2.5, dur−2.5]` so the baked fades stay outside the loop ✓; 9/14 fallback (M2); ambient candidate `[4.87, 86.92]` |
| Opus settings                                                               | libopus, 48 kHz, stereo, 128 kb/s VBR, metadata stripped ✓                                                                                         |
| Durations in manifest vs ffprobe                                            | within 0.1 s ✓                                                                                                                                     |

---

## Review page checks (headless)

**Server checks (curl against `soundlib review --port 8799`).**

- Binds loopback only: `http://[::1]` and the LAN IP are refused.
- `Host: evil.example` → 400. `Host: localhost` → 200.
- POST without the token → 403. Invalid tags, boolean rating, or a `text/plain` body → 422.
- Path traversal (`..%2F`, `../`, `%2e%2e%5c`, `C:%5C…`) → 404. Audio is looked up by exact DB id and served by hash name.
- Writes are single SQLite transactions (atomic per request). M3 is about other processes writing at the same time.
- Preview: 40.0 s Opus, generated on demand in 0.58 s, cached by hash. The temp-file rename is race-safe.

**Headless Chromium (Playwright from mvp).**

- Space play/pause, `1` approve, `2` reject, `E` and Russian-layout `у` all work. No console errors.
- Space on a button that has focus did not double-submit.
- Approve with the `unreviewed` filter advances correctly.
- Issues: see m4 and n3.

**Russian copy.** Natural and consistent: «Отбор музыки», «Проверено N из M», «Одобрить/Отклонить», error states.
All text is set via `textContent`, so there is no XSS from titles.

---

## Verified OK

- Re-ingest is idempotent: 0 added, 48 duplicates. Per-track commits allow resume.
  `process` cache hits verify the output hash, and `process` refuses a source whose hash changed.
- Cyrillic paths work end to end: `C:/Users/Пользователь/...`, a `Кириллица папка` folder, and `Тихое начало — тест.mp3`
  (ingest, tag, process, export, preview). Unicode problems appear only in CLI stdout (m3).
- No audio, keys, embeddings, DBs or absolute user paths in `main..HEAD`. The largest blob is `uv.lock`.
  `reports/*.json` contain no user paths.
- Export validates (Pydantic + JSON Schema) before writing; audio copies and manifests are written atomically.
- `review_track` rejects non-int or boolean ratings and validates tags against closed enums.
- `demand`/`gaps` accept the mvp-generated `demand.json`, including the `"none"` ambient and string intensity keys.
- Gemini is properly skipped without a key, and SDK messages are not logged.

## Check results

| Command (from `tools/music-library`)                                                                          | Result                                                   |
| ------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `uv sync --locked --extra clap`                                                                               | OK (86 packages, no changes)                             |
| `uv run pytest -q`                                                                                            | **16 passed**, 1 Starlette deprecation warning, 7.9 s    |
| `uv run ruff check src tests scripts` / `ruff format --check`                                                 | All checks passed / 23 files formatted                   |
| `uv run mypy src scripts`                                                                                     | Success, 15 files                                        |
| Fresh `ingest` (48) → `tag --blind` → `evaluate` → `tag` → re-`ingest`                                        | all exit 0; blind 99.6 s, normal ≈12 s; 20/48 reproduced |
| Extra ingest (Cyrillic fixtures + ambient), `tag`, `tag --kind ambient`                                       | exit 0                                                   |
| `process` (15 simulated approvals) / `export`                                                                 | 122.1 s, 0 errors / 1.0 s                                |
| `scripts/verify_library.py output/review-run/lib`                                                             | library.json 14 validated, ambient.json 1 validated      |
| mvp zod (`librarySchema`, `ambientLibrarySchema`) on both exports                                             | OK                                                       |
| Failure injections: no ffmpeg, empty HF cache offline, CJK title + redirected stdout, concurrent tag + review | see m2, M4, m3, M3                                       |

## Skills

Discovery per `.agents/skills/find-skills/SKILL.md`, using `npx skills find` with
"python code review", "ffmpeg audio", "ml evaluation" and "fastapi security".
Installed project-local with `--agent claude-code` (recorded in `skills-lock.json`):

| Skill                                                             | Adoption | What it concretely caught                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `existential-birds/beagle@python-code-review` (932 installs)      | moderate | Its error-handling checklist ("specific exceptions _with context_") directly led to **m2** and to the message half of **M4**. Its async checklist confirmed that the FastAPI handlers are sync `def` in the threadpool with no blocking async code: no finding. Style rules: no measurable impact beyond ruff. Gate 4 refers to a `review-verification-protocol` skill that isn't bundled, so I substituted executed repros. |
| `igorwarzocha/opencode-workflows@security-fastapi` (145 installs) | low      | Checklist: TrustedHost present ✓, no CORS ✓, HTTPS N/A on loopback. The "routes without auth dependency" check surfaced **n7** (unauthenticated GETs). `scan.sh` could not run (no `rg` in Git Bash), so I applied its greps manually. Everything else: no measurable impact.                                                                                                                                                |
| `ffmpeg-audio-processing` (168), `ml-evaluation` (58)             | low      | Not installed: low adoption, and the loudnorm and evaluation checks above came from ffmpeg docs and direct measurement.                                                                                                                                                                                                                                                                                                      |
| Pre-existing `find-skills`                                        | —        | Search only.                                                                                                                                                                                                                                                                                                                                                                                                                 |

The skills found no Major on their own. The six Majors came from cross-reading the consumer code and from executed failure
injections and repros.

## Resolution — toolkit worker

The coordinator authorized changing the shared contract. The later provenance correction
supersedes the initial suggestion that all 48 tracks have eastern_fantasy ground truth:
files 01–04 in each folder are real Kevin MacLeod/Incompetech recordings; 05–08 are
numpy-generated clips. Folder cues are weak AI labels, and setting is **unlabeled**.
Revised scores must be read as weak-label agreement, separately for real and synthetic audio.

| Finding | Resolution                                                                                                                                                                                                                                                                                                                                                                              |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1      | Fixed: process-v2 records source_trim_start internally and exports intro_skip=0 in player/export coordinates; the contract and schema now agree with playback.                                                                                                                                                                                                                          |
| M2      | Fixed: loop is nullable, no candidate means null/0 confidence, and candidates must exclude both baked fades; confidence is exported and validated. Old processed versions must be regenerated.                                                                                                                                                                                          |
| M3      | Fixed: BEGIN IMMEDIATE re-read/modify/write transactions patch only owned fields; tag preserves fresh reviewed tags, process patches only processed state, ingest refreshes only metadata/paths, review also reads under lock. An injected review during feature extraction survives.                                                                                                   |
| M4      | Fixed: requested CLAP initialization and any per-track layer error fail nonzero; affected track proposals remain untouched, successful layer caches survive, and model-load failures include model/revision/cache instructions. Previous evidence is not silently dropped by opt-outs, and old incomplete versions cannot be presented as newly recomputed blind results.               |
| M5      | Fixed: title_source is migrated on re-ingest; blind metadata blanks all non-embedded titles, including unknown legacy provenance; versioned evaluation refuses older blind proposals. LLM reports split tag/filename groups.                                                                                                                                                            |
| M6      | Fixed to the coordinator's corrected requirement: explicit Chinese/wuxia/xianxia and instrument-aware cue prompts plus setting prompt ensembles; setting distributions reported by real/synthetic group, with no claimed setting ground truth or accuracy. No demand prior was injected into evaluation.                                                                                |
| m1      | Fixed: parse pass-2 normalization_type; dynamic fallback is replaced by peak-capped constant gain; remeasure decoded Opus true peak and lower gain/re-encode if needed. Export rejects over-ceiling results; a high-crest regression verifies <=−2 dBTP and records lower LUFS.                                                                                                         |
| m2      | Fixed: ffmpeg/ffprobe PATH preflight; local errors include context and bounded ffmpeg stderr; Gemini diagnostics remain sanitized to type/status code.                                                                                                                                                                                                                                  |
| m3      | Fixed: CLI stdout is UTF-8 even when redirected; subprocess regression uses a CJK title with inherited cp1251 encoding.                                                                                                                                                                                                                                                                 |
| m4      | Fixed: left/right, 1/2, E and Escape intercepted even inside selects; up/down remains selection; dirty navigation warns, status distinguishes approval/rejection, optional autoplay-next added.                                                                                                                                                                                         |
| m5      | Fixed: changed-path originals are marked superseded only after a replacement exists and excluded from normal pipelines; review is not copied implicitly. Explicit carry-review OLD_ID NEW_ID transfers a reviewed predecessor when requested.                                                                                                                                           |
| m6      | Fixed using the attribution option: only layers agreeing with at least one final field are credited; full disagreeing evidence remains internal. Weights were not tuned on these weak labels.                                                                                                                                                                                           |
| m7      | Fixed: nominal Wilson interval, majority baseline, per-class precision/recall, alternate alchemy mapping, cosine>=0.98 connected-component count, equal-cluster agreement, cluster bootstrap interval and leave-cluster-out 1-NN reference; real/synthetic and embedded-title splits added. Prompt revisions are exploratory, not held-out validation.                                  |
| m8      | Fixed with an implementation adjustment: bounded --workers process pool and reuse of the already decoded trimmed source for loop search, rather than decoding output again. After the enforced constant-gain normalization, spectral similarity is scale invariant, and fade margins are excluded. Speed claims are limited to the recorded run, not an extrapolated 300-track promise. |
| m9      | Contract amended: ambient compensation uses its own −30 LUFS reference, BGM −21. Reader-app implementation remains with its owner; toolkit worker did not edit mvp.                                                                                                                                                                                                                     |
| n1      | Fixed: production allowlist has only localhost/127.0.0.1; tests use a loopback base URL.                                                                                                                                                                                                                                                                                                |
| n2      | Fixed: evaluate default output is under the selected workdir.                                                                                                                                                                                                                                                                                                                           |
| n3      | Fixed: title overflow-wrap:anywhere; confidence copy changed to «Оценка модели».                                                                                                                                                                                                                                                                                                        |
| n4      | Fixed: estimate BPM separately on each window and take median; no artificial splice onset. Octave ambiguity remains an inherent estimate limitation.                                                                                                                                                                                                                                    |
| n5      | Fixed: genuine manual tag edits export confidence 1 as a documented human review assertion; simulated edits retain model score. Sources are recalculated against final tags.                                                                                                                                                                                                            |
| n6      | Fixed: filename-derived display titles strip numeric prefixes and replace underscores; provenance remains explicit.                                                                                                                                                                                                                                                                     |
| n7      | Accepted documented limitation: loopback GETs expose metadata to local processes. README states this explicitly; remote hosting is unsupported. Adding read authentication is not necessary for the single-user scope.                                                                                                                                                                  |

No Major is rejected. No finding is dismissed without action: m8 uses an equivalent
lower-decode implementation; m9 requires the separate reader owner; n7 is documented as
requested. Technical measurements, commands, hashes and remaining limits are recorded in the
updated HANDOFF-music-library.md and reports/revision-pipeline.json. Historical measurements above
remain intact as the independent review record, not as current behavior claims.

### Final scope change

The user subsequently rejected this 48-track collection as usable music and stopped accuracy
work. The active Gemini run was interrupted immediately upon receiving that instruction;
no more requests were made. The fixture state had 76 reserved request attempts (including
failures/in-flight interruption), plus at most two external/SDK uncertainty allowances,
below the 120 ceiling. The partial campaign remains only in gitignored local audit files.
M5/M6 and cluster-aware evaluator code are retained and tested, but no revision accuracy
claim is published. All 48 tracks are used solely for a technical pipeline run, with
Gemini disabled and approvals explicitly simulated. Default Gemini model is now
gemini-3.5-flash-lite; no calls to that default were made on these fixtures.

## Re-review — independent verification of the fixes (2026-11-12)

Reviewer: Claude (Orca worker, task `task_3e5031b73808`).
Scope: commits `7981f07`, `5e53e97`, `3a39758`, `8e81418`, `2595550` and `db7aab3` (HEAD `db7aab3`).
Consumer: mvp worktree at `0f2a4c9`. That worktree also has uncommitted analyzer/UI edits I did not touch.
Per the user's decision, the 48 tracks are **technical fixtures only**, and no accuracy campaign was run.
All runs used fresh gitignored workdirs (`tools/music-library/output/rereview/`), and toolkit code was not modified.

**Merge recommendation: approve for merge into `main`** (no Blocker, no open Major). Before or soon after merging:

- add the missing regression tests listed under R-m1 (several fixes currently rest on my probes, not on tests);
- decide whether R-m2 (one bad file stops the whole `tag` run) is the intended policy.

### Checks

| Command / probe                                                                                                                                   | Result                                                                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `uv sync --locked --extra clap`                                                                                                                   | OK, no changes                                                                                                                                                           |
| `uv run pytest -q`                                                                                                                                | **24 passed**, 1 Starlette deprecation warning                                                                                                                           |
| `ruff check` / `ruff format --check` (src tests scripts)                                                                                          | All checks passed / 26 files formatted                                                                                                                                   |
| `uv run mypy src scripts`                                                                                                                         | Success, 17 files                                                                                                                                                        |
| Fresh fixture pipeline: `ingest` 48 + 3 extra fixtures + ambient → `tag` → re-`ingest` → simulated approve all → `process --workers 2` → `export` | All exit 0 (details below)                                                                                                                                               |
| Pipeline details                                                                                                                                  | `tag` 130.8 s for 48 tracks, model cached. Re-ingest: 0 added, 48 duplicates. `process`: 51 BGM in 626 s with 2 workers, 0 errors. Export: 51 BGM + 1 ambient            |
| `scripts/verify_library.py output/rereview/lib`                                                                                                   | library.json 51 validated, ambient.json 1 validated                                                                                                                      |
| **mvp zod** (`contract.ts` at `0f2a4c9`, imported directly by Node)                                                                               | library.json **51 OK**, ambient.json **1 OK**. Unknown `loop_confidence` is stripped by zod, as intended                                                                 |
| Extra fixtures                                                                                                                                    | Cyrillic folder: 4 s digital-silence intro, 3.5 s clip. High-crest FLAC (impulses at 0.95 over a −34 dBFS tone) with a mixed Cyrillic/CJK title. 90 s pink-noise ambient |

### Verdicts on the original findings

| Finding                        | Verdict                               | Evidence                                                                                                                                                                                                                                                                                                             |
| ------------------------------ | ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **M1** intro_skip              | **Fixed**                             | All 52 exported entries have `intro_skip: 0`. The 4 s-silence fixture records `source_trim_start` 3.99 internally only. Its exported Opus has just a 0.35 s quiet start (the fade-in), so the reader no longer skips into the music. Contract text matches. Mutation killed by a test.                               |
| **M2** fallback loop           | **Fixed**                             | 28/52 `loop: null`. All 24 non-null loops lie within `[fade, duration−fade]` with `loop_confidence` ≥ 0.9418 (minimum observed). Pydantic rejects a non-null loop below 0.94. The reader (`engine.ts:197,218`) now plays a null-loop track once and advances.                                                        |
| **M3** lost updates            | **Fixed**                             | Repro 1, real `tag` on a cloned DB: a `review_track` during tagging (rating 1, cue romance) survived. Repro 2, real `process`: an edit (cue travel) and a reject made while processing both survived. The rejected track did not get `processed`. `Store.update` uses `BEGIN IMMEDIATE` re-read/modify/write.        |
| **M4** silent CLAP degradation | **Fixed**                             | With an empty `HF_HOME` and offline mode, `tag` exits **1** and names model, revision and remedy. **0/51** tracks' tags or proposals changed.                                                                                                                                                                        |
| **M5** blind title leak        | **Fixed (code)**                      | `llm_metadata` blanks every non-`tag` title in blind mode, and `title_source` is stored and migrated on re-ingest. Mutation killed. No LLM run, as required by the user's scope.                                                                                                                                     |
| **M6** eastern setting         | **Code changed; quality not claimed** | Setting prompts are now 3-prompt ensembles, and cue prompts get a wuxia/xianxia variant. On this run: western 23, scifi 20, modern 5, **eastern 2**, neutral 1. Fixture setting is unlabeled and out of scope, so this is consistent with the documented "no setting accuracy claimed".                              |
| m1 loudnorm dynamic / Opus TP  | **Fixed**                             | 10/52 tracks fell back from dynamic to `linear_peak_limited`. **Every output measures ≤ −2.9 dBTP** with ffmpeg `ebur128`; the maximum was −2.9, so no file is above −2. BGM loudness is −20.9 … −25.4 LUFS for real tracks (Ishikari Lore −25.4) and −30.5 for the synthetic crest fixture. Export rejects TP > −2. |
| m2 error context               | **Fixed**                             | Missing ffmpeg gives an actionable `RuntimeError` and exit 1. Raw stderr is attached to local errors. The CLAP error includes the HF message.                                                                                                                                                                        |
| m3 UTF-8 stdout                | **Fixed**                             | Regression test with `PYTHONIOENCODING=cp1251` and a CJK title. Mutation killed.                                                                                                                                                                                                                                     |
| m4 review keyboard             | **Fixed**                             | Headless Chromium checks: <ul><li>←/→ inside an edit-mode select no longer change the value.</li><li>Navigating with a dirty edit raises a confirm.</li><li>`1` inside a select saves the edit.</li><li>Status shows «Одобрен».</li><li>No horizontal overflow at 375 px.</li><li>No page errors.</li></ul>          |
| m5 supersession                | **Fixed** (see R-n3)                  | Test plus mutation killed.                                                                                                                                                                                                                                                                                           |
| m6 tag_sources                 | **Fixed**                             | Credits only layers that agree. The mutant survives (no test).                                                                                                                                                                                                                                                       |
| m7 evaluation reporting        | **Fixed (code)**                      | Cluster metrics are tested; accuracy campaign out of scope.                                                                                                                                                                                                                                                          |
| m8 throughput                  | **Fixed**                             | `--workers` process pool; loop search reuses the decoded source. 2 workers did 51 tracks / ~3 600 s of audio in 626 s.                                                                                                                                                                                               |
| m9 ambient gain                | **Fixed in mvp**                      | `engine.ts:230-233` now compensates only `bus === 'bgm'`, and the contract documents separate references.                                                                                                                                                                                                            |
| n1 to n7                       | **Fixed / documented**                | `Host: testserver` → 400; evaluate output follows `--workdir`; titles strip `NN_`. n7 is documented as accepted.                                                                                                                                                                                                     |

### Mutation testing

18 hand-written mutants, each reverting one fix, were run against the full suite in a copy of the package.

The first run was invalid: the scratch path exceeded Windows MAX_PATH, so the baseline already failed. After moving the
copy to a short gitignored path, the baseline was 24/24 green.

**9 killed, 9 survived:**

| Mutant (reverts the fix for…)                                      | Result                                                                    |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------- |
| M1 export source trim as `intro_skip`                              | killed                                                                    |
| M2 whole-file fallback loop                                        | killed                                                                    |
| M3 tag uses stale `reviewed` flag                                  | killed                                                                    |
| M3 tag writes a stale snapshot                                     | killed                                                                    |
| m1 skip the dynamic → constant-gain fallback                       | killed                                                                    |
| M5 blind keeps filename titles                                     | killed                                                                    |
| m3 no UTF-8 stdout                                                 | killed                                                                    |
| m5 no supersession                                                 | killed                                                                    |
| n1 `allowed_hosts=["*"]`                                           | killed                                                                    |
| M2 loop range not re-checked against fades (process)               | survived. Equivalent today, since `loop_points` already bounds the range. |
| M2 Pydantic `loop_confidence ≥ 0.94` check removed                 | survived                                                                  |
| **M3 `process` writes a stale snapshot instead of `Store.update`** | **survived**                                                              |
| **M4 CLAP init failure continues degraded**                        | **survived**                                                              |
| **M4 per-track layer failure does not stop the run**               | **survived**                                                              |
| m1 Opus true-peak correction loop disabled                         | survived. The fixture never needs it.                                     |
| m1 export TP > −2 guard removed                                    | survived                                                                  |
| n5 human-edit `tag_confidence` = 1                                 | survived                                                                  |
| m6 `tag_sources` unfiltered                                        | survived                                                                  |

The survivors are behaviours I verified by probe above, but no test pins them.

### New issues

No Blocker, no Major.

**Minor**

- **R-m1. Regression coverage gaps behind 9 surviving mutants.** The most important ones:
  - concurrent review vs `process` (only a manual `store.update` is tested);
  - CLAP-init failure: `test_clap_failure_keeps_good_proposals` passes even when tagging continues degraded, because the
    single fixture track then fails in features and leaves an equivalent state;
  - the Opus peak-correction loop and the export TP guard;
  - the schema's loop-confidence floor.

  _Fix:_
  - a threaded `process` + `review_track` test (my probe is about 20 lines);
  - assert `tracks == 0` and no `features` call when CLAP init fails;
  - a fixture whose Opus encode overshoots, or a monkeypatched remeasure;
  - Pydantic rejecting `loop=[3,10]` with `loop_confidence=0.5`.

- **R-m2. One failing layer stops the whole `tag` run** (`tagging.py`, `if failed: break`). One corrupt or undecodable file aborts
  tagging of every track sorted after it, on every rerun, until the file is removed. That is safe for the Gemini budget, but
  harsh for local decode errors in a 300-track library. _Fix:_ stop on the first LLM failure only. For features/CLAP decode
  errors, record the error, skip the track (proposal untouched) and continue; keep exit 1.

**Nit**

- **R-n1.** `process` counts a track as `processed` even when the patch was skipped because it was rejected mid-run
  (my probe: `processed: 3`, but only 2 rows got `processed`). Count only applied patches.
- **R-n2.** Missing ffmpeg/ffprobe surfaces as a Python traceback. The message is correct and the exit code is 1; catch
  `RuntimeError` in `cli.main` and print just the message.
- **R-n3.** Supersession is path-based. A track with two identical copies (`paths=[p1,p2]`) is wholly superseded when only
  `p1` changes, although `p2` still holds the original bytes. `ingest` also re-reads every track per file (O(n²) JSON parsing);
  fine at 300 tracks, slow at thousands.
- **R-n4.** `review_track` sets `human_edited=True` whenever there is no machine proposal, so the export claims
  `tag_confidence: 1` for an untouched default. Treat a missing proposal as "not edited", or emit 0.
- **R-n5.** Deep working directories break preview and processing on Windows: ffmpeg cannot write past MAX_PATH (≈260 chars).
  The test suite fails from a long checkout path. Document it, or use the `\\?\` prefix / shorter temp names.
- **R-n6 (consumer, informational).** The reader caps loudness compensation at +6 dB (`Math.min(2, …)`), so a peak-limited
  track below −27 LUFS plays quieter than its neighbours. Only the synthetic crest fixture hit this (−30.5); real
  peak-limited tracks bottomed out at −25.4.

### Skills (re-review)

I used the previously installed `python-code-review` checklist (error-handling and context) on the new `errors.py` and the
`tagging.py` failure paths, which surfaced R-m2 and R-n2. I used `security-fastapi` to re-check `allowed_hosts`: no new
finding. No new skills installed.

## Re-review resolution (toolkit worker)

R-m1 is covered by behavioural regression tests in test_rereview.py: a real thread and
independent SQLite connection edit or reject while process is paused; CLAP initialization
failure must call no features and process zero tracks; simulated encoded Opus measurements
force corrective gain/re-encoding and reject persistent overshoot; export refuses an
above-ceiling file before writing; Pydantic rejects low-confidence non-null loops. Tests
also pin the process fade-range defense, genuine human-edit confidence, and final-field
source attribution. Tests use fake encodes only to force deterministic codec overshoot;
the existing real-ffmpeg high-crest test remains in the full suite.

R-m2 follows the coordinator's policy: a local features/CLAP failure skips that track,
preserves prior proposals and caches, records its error, and continues through the library;
CLI returns 1 with the final summary. Features failure also skips subsequent CLAP/LLM work
for that track. Model initialization remains fail-fast, and LLM failures still stop further
requests. The old mutant that continued after a local error now represents required
behaviour, so regression coverage instead distinguishes local continuation from LLM
fail-fast, plus checks the end-of-run nonzero CLI summary.

R-n1 fixed: count processed only when a current approved row actually receives output;
the concurrent-rejection regression asserts zero applied writes. R-n2 fixed: missing-tool
RuntimeError is a concise stderr message and exit 1, covered by a CLI test. R-n4 fixed:
without a machine proposal, approval is not called a human edit and exports confidence 0.
R-n5 documented: use a short Windows checkout/workdir to avoid ffmpeg MAX_PATH failures.
R-n3 remains a documented duplicate-alias edge case/performance limitation: changing
supersession ownership and indexing needs a separate ingestion change, beyond these
regression/policy fixes. R-n6 is informational reader gain-cap behaviour, unchanged here.

No accuracy campaign or live Gemini requests were run for this re-review task.

Verification for code commit **ab75f24**, run from tools/music-library:

| Command                                        | Result                                                                      |
| ---------------------------------------------- | --------------------------------------------------------------------------- |
| `uv run pytest -q`                             | **39 passed**, 25.88 s; one existing upstream Starlette deprecation warning |
| `uv run ruff check src tests scripts`          | All checks passed                                                           |
| `uv run ruff format --check src tests scripts` | 27 files already formatted                                                  |
| `uv run mypy src scripts`                      | No issues in 17 source/script files                                         |
| `git diff --check`                             | Clean                                                                       |

Isolated-copy mutation verification: baseline **15/15** new behavioural cases passed;
**10/10** targeted mutations were killed, covering the nine original survivor areas and
both merge/export source-attribution paths. The local-error continuation mutant is
intentionally retired by R-m2; LLM continuation remains a failure and is killed instead.
Exact replacements, selected tests, exit codes and baseline output are recorded in
`tools/music-library/reports/rereview-mutations.json`. The temporary runner/copies/logs
remain gitignored under output; production files were never mutated during this check.
No live API request or 48-track accuracy/pipeline campaign was run; real ffmpeg synthetic
integration tests are part of the full suite. R-m1 and R-m2 are closed under the new policy.
