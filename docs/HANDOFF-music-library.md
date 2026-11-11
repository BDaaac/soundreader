# SoundReader music-library handoff

Review revision completed on branch `music-library`; no merge, rebase or push. The reader
app on `mvp` is unchanged. The original copied contract has now been amended with coordinator
authorization: [MUSIC_CONTRACT.md](MUSIC_CONTRACT.md). Every review finding has a resolution
in [REVIEW-music-library.md](REVIEW-music-library.md). No Major was rejected.

## Start here

```powershell
cd tools/music-library
uv sync --locked --extra clap
uv run soundlib --help
uv run soundlib --workdir .soundlib-real ingest LOCAL_AUDIO_FOLDER
$env:GEMINI_API_KEY = [Environment]::GetEnvironmentVariable('GEMINI_API_KEY','User')
uv run soundlib --workdir .soundlib-real tag
uv run soundlib --workdir .soundlib-real review
# Open http://127.0.0.1:8765, audition and approve/edit/reject.
uv run soundlib --workdir .soundlib-real process --workers 2
uv run soundlib --workdir .soundlib-real export output/my-library
```

Use a fresh workdir for real curation. The revision's gitignored state is
`tools/music-library/output/revision-run/state`, and its exported library is
`tools/music-library/output/revision-run/library`. Every approval there is **simulated**;
none is a human quality decision. These local files do not exist in a fresh checkout.
Original audio remains read-only. Audio, keys, vectors, DBs and runtime outputs are ignored.
No downloader or scraping was added. Ambient uses ingest/tag `--kind ambient`.

The pinned Python 3.12/uv project uses librosa/pyloudnorm, mutagen, FastAPI, google-genai,
and optional transformers/torch CLAP. Essentia is not installed: no official Windows wheels.
Full CLI, demand/gaps, weighting, heuristics, limits and taxonomy: the
[README](../tools/music-library/README.md).

## Contract and reliability changes

- Exported `intro_skip` is player skip in the exported file: now 0 after source silence
  trimming. Removed seconds are internal `source_trim_start`, never applied twice.
- `loop=null` means play once to the end, then select another track. Only candidates with
  confidence >=0.94 are exported, alongside `loop_confidence`; neither endpoint enters
  the baked fades. The detector remains best effort and needs listening.
- Ambient gain compensation uses a -30 LUFS reference; BGM uses -21. **Reader owner must
  apply these contract changes**, including null loops and player-relative intro_skip.
- Reprocess old v1 outputs: export rejects them. Regenerate schemas when upgrading readers.
- SQLite BEGIN IMMEDIATE transactions reread current rows and preserve reviewed tags during
  concurrent ingestion/tagging/processing. In-place source changes supersede the old record;
  transfer curation only with explicit `carry-review OLD_ID NEW_ID`.
- Any requested layer error exits nonzero without resetting the affected track's proposals;
  prior successes stay cached. Missing Gemini key is an explicit graceful skip. CLAP model
  failures include setup/cache instructions. Local ffmpeg errors include bounded stderr;
  Gemini error messages are sanitized to type/status to avoid exposing authenticated URLs.
- Dynamic loudnorm output is replaced by constant peak-limited gain, followed by encoded
  Opus true-peak measurement and corrective re-encoding. Peak <=-2 dBTP takes priority over
  hitting the target LUFS. Process supports bounded --workers and reuses decoded source
  for loop analysis. Cache keys include process version, hash, target, fade and BPM.
- Russian review UI keeps shortcuts active within selects, warns on unsaved navigation,
  distinguishes approved/rejected state, wraps titles, and offers optional next-track
  autoplay. Loopback GET metadata is readable by other local processes; write token/host
  checks are enforced. Remote hosting is unsupported.

## Final user scope: technical fixtures only

The user rejected the existing 48 tracks as usable music and stopped the accuracy campaign.
The active Gemini process was interrupted immediately; no further requests were sent.
The durable ledger had 76 reserved attempts, including failed/interrupted calls, plus at
most two catalog/initial-adapter allowances: **at most 78 requests**, below the 120 limit.
The incomplete run remains only in gitignored output/revision-run audit files. No revision
accuracy benchmark is published. Historical original-delivery reports are superseded as
product evidence; this collection is used only to test pipeline mechanics.

The coordinator corrected provenance: files 01-04 in each category folder are real
Kevin MacLeod/Incompetech recordings; files 05-08 are synthetic clips. Folder labels were
AI-assigned; setting has no ground truth. Do not label them all eastern_fantasy.
The generic evaluator retains cluster-aware metrics and title-provenance safeguards for
future suitable datasets. M5/M6 code is implemented, including instrument-aware CLAP
prompts, while their accuracy campaign is intentionally out of scope.

Default Gemini model is **gemini-3.5-flash-lite**, per user instruction. It was not called
on this set. The partial earlier campaign used gemini-3.1-flash-lite after an initial
interactions request stalled and gemini-3.8-flash returned a server error. The current
adapter uses generate_content/response_json_schema, a 60-second timeout, one SDK attempt,
and a durable 118-attempt cap per workdir. Transient provider 503/504 errors were loud,
recorded and resumable. No error text containing authenticated URLs was printed.

## Reproduce the technical fixture pipeline without Gemini

From tools/music-library:

```powershell
Remove-Item Env:GEMINI_API_KEY -ErrorAction SilentlyContinue
$source = Join-Path $env:USERPROFILE '.gemini/antigravity/scratch/passivki-ost-player/ost'
uv run soundlib --workdir output/revision-run/state ingest $source
uv run soundlib demand examples/demand.json
uv run soundlib --workdir output/revision-run/state gaps examples/demand.json
uv run soundlib --workdir output/revision-run/state tag
uv run python scripts/revision_finish.py
uv run python scripts/verify_library.py output/revision-run/library
```

revision_finish.py requires 48 normally tagged fixtures, marks all approvals as simulated,
processes with two workers, and validates export. It does not call Gemini. Existing partial
LLM evidence is preserved by design in this local state; new uncached fixture tagging uses
only CLAP/features. This mixed test state is not an evaluation set or curated library.
HF_HUB_OFFLINE=1 works after the initial cached model download. Use another workdir for
real music and never carry these simulated approvals into production.

## Remaining acceptance work

Human audition, keyboard/visual walkthrough and timed 300-track review remain unmeasured.
Browser host was unavailable in the original run; this revision checks JS syntax and API
regressions without claiming a browser acceptance pass. No real ambient source set was
provided; synthetic ambient normalization/export and parallel process are tested.
Vocals is a heuristic, BPM may have octave errors, loop matches need listening, and model
confidence is uncalibrated. Collect independently human-labeled real audio before tuning
weights/prompts or asserting setting/intensity/vocals accuracy. Alchemy cue choice remains
an editorial question. Real MacLeod tracks require correct source-specific attribution
before distribution; simulated export retains generic user-supplied metadata.

## Skills and implementation history

Used existing find-skills discovery, uv, gemini-api-dev, frontend-design and pytest-coverage;
no new skills installed for revision. See [SKILLS_REPORT.md](../tools/music-library/SKILLS_REPORT.md)
and skills-lock.json. Concrete impact: reproducible dependency locking, structured-output
adapter selection, sequential listening layout and useful coverage gaps. No measured skill
improvement in tagging accuracy or human throughput is claimed.

Original pipeline commits: 2047e90, 3928e72, 3e8e5c9, 48f93b1, 064434a, dce22ff,
3d2ca87, fa193af; original handoff 077f0e5; independent review b14a719.
Revision commits: 7981f07 (playback/concurrency/normalization), 5e53e97 (blind tagging,
failures, cluster evaluation), 3a39758 (review workflow). Subsequent report/check commits
are listed in the final completion message and git log.
8e81418 adds provenance validation and Russian shortcut regression checks.

## Revision verification (2026-11-12)

Run from tools/music-library with the pinned environment:

| Command                                                                         | Result                                                                                               |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `uv run pytest -q`                                                              | 24 passed, 1 upstream Starlette/AnyIO deprecation warning; 23.65 s while processing ran concurrently |
| `uv run ruff check src tests scripts`                                           | All checks passed                                                                                    |
| `uv run ruff format --check src tests scripts`                                  | 26 files already formatted                                                                           |
| `uv run mypy src scripts`                                                       | No issues in 17 source/script files                                                                  |
| `node scripts/check_review.cjs`                                                 | Shortcuts in selects, native up/down, input Space, dirty Escape cancellation, UTF-8 copy passed      |
| `node --check .soundlib/review-check.js`                                        | Extracted review JavaScript syntax passed                                                            |
| `uv run soundlib schemas schemas`                                               | Three schemas regenerated; no drift                                                                  |
| `uv run soundlib --workdir output/revision-run/state ingest SOURCE`             | 0 added, 48 duplicates, no errors                                                                    |
| `uv run soundlib demand examples/demand.json`                                   | Exit 0; histogram/palette JSON written to gitignored output                                          |
| `uv run soundlib --workdir output/revision-run/state gaps examples/demand.json` | Exit 0; gap JSON written to gitignored output                                                        |
| `uv run soundlib --workdir output/revision-run/state tag` with key removed      | 48 tracks, no errors; Gemini explicitly skipped; cached audio layer run 11.36 s                      |

The regression suite includes real ffmpeg high-crest dynamic-mode fallback and encoded
true-peak checks; synthetic silence/loop/fade bounds; BGM/ambient export; concurrent review
injected during tag; source supersession; per-layer failure preservation/nonzero CLI status;
blind title provenance and clustered metrics; redirected CJK stdout; review API security.
The JavaScript check uses a DOM stub for event behavior, not a browser rendering or native
select-popup acceptance test. Windows console encoding and workspace-local pytest temp
permissions were accounted for. No runtime test failure remains in these checks.

Additional code commit: 2595550 (requested model default and fixture-only smoke script).

## Full technical fixture pipeline results

All 48 simulated approvals processed with two workers in **458.90 s**, with zero errors;
export took **0.513 s**. `uv run python scripts/verify_library.py output/revision-run/library`
validated 48 BGM entries, an empty ambient manifest, referenced files and durations.
Repeat `uv run soundlib --workdir output/revision-run/state process --workers 2` completed
in **2.512 s**, 48 cache hits, zero recomputations/errors; repeated export also passed.
No runtime audio or DB is committed. The [technical report](../tools/music-library/reports/revision-pipeline.json)
contains per-file measurements (IDs only) and the cache replay result.

Measured decoded Opus true peaks range **-10.75 to -2.87 dBTP**, all below the -2 ceiling.
Loudness ranges **-25.40 to -20.99 LUFS**: nine dynamic-mode attempts were replaced with
peak-limited linear gain, deliberately accepting quieter audio instead of violating the
peak ceiling; the other 39 used linear loudnorm. All exported intro_skip values are 0;
removed source leading silence ranges 0-1.97 s and remains internal. There are **22**
non-null loops with confidence **0.94175-0.98935**, all outside the 2.5 s baked fades,
and **26 null loops**, with no fake full-file loop. These are technical detector outputs,
not human-approved seamless loops. The request ledger remained 76 after the Gemini stop.

## Re-review follow-up (task_c81ef27697b1)

The coordinator requested closing the regression gaps before merge and chose continuation
past local undecodable files. test_rereview.py now covers concurrent processing vs review
with independent SQLite connections and synchronization events, startup fail-fast before
any feature work, local-error continuation with a nonzero CLI summary, LLM request fail-fast,
Opus remeasurement/correction and persistent-overshoot rejection, export TP guard, loop
confidence floor/fade bounds, human-edit confidence and source attribution. Existing real
ffmpeg tests remain; forced overshoot is simulated deterministically at the encoder boundary.
No source audio, live Gemini or accuracy campaign was used for this follow-up.

Small fixes: processing counts only committed outputs after concurrent approval checks;
CLI tool-preflight failures print concise stderr without tracebacks; approval with no machine
proposal no longer claims human-edited confidence. README documents short Windows paths.
The duplicate-alias supersession/large-library ingestion issue R-n3 remains documented for
a dedicated ingestion change; reader gain capping R-n6 remains informational and unchanged.

Tag result tracks counts successful tracks; failed_tracks counts per-track layer failures,
with track ID and layer in errors. Local features/CLAP failure skips remaining layers for
that track and continues; final CLI exit is 1. A CLAP model-load error stops before any
track, and an LLM failure still stops requests. Existing proposals and successful caches
are retained. This intentionally replaces the earlier stop-on-any-track-error policy.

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
