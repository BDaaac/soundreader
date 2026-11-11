# SoundReader music-library toolkit

Local audio ingestion, tagging, review, normalization and export for the exact
[shared contract](../../docs/MUSIC_CONTRACT.md). No audio sourcing/downloading or reader-app code.
Python 3.12, ffmpeg/ffprobe on PATH. Windows 11 was used for the recorded run.

## Run

From `tools/music-library` in PowerShell:

```powershell
uv sync --locked --extra clap
uv run soundlib ingest 'C:/path/to/audio'
uv run soundlib demand examples/demand.json
uv run soundlib gaps examples/demand.json
uv run soundlib tag
uv run soundlib search 'tense erhu duel'
uv run soundlib review
# Open http://127.0.0.1:8765 and approve/edit tracks.
uv run soundlib process
uv run soundlib export output/my-library
uv run python scripts/verify_library.py output/my-library
```

`--workdir PATH` goes **before** the command; default `.soundlib` holds SQLite, cached
vectors, previews and processed audio. Each track commits independently, so interrupted
runs resume. Pipeline updates re-read rows under BEGIN IMMEDIATE and only mutate owned fields;
concurrent review decisions survive tag, process and ingest updates. Ingest hashes file bytes using SHA-256, deduplicates identical files within
each kind, and remembers alternate paths. Different encodings/tag edits are different hashes. A changed file at an existing path supersedes
the previous record, which is excluded from normal operations. To intentionally carry its
review over, run `soundlib carry-review OLD_ID NEW_ID`; otherwise review the new record.
Source files are never modified. Run ingest again after changing a source file.
Processing verifies its input hash and cached output hash.

`uv sync --locked` without the extra supports features, review and processing;
`tag --no-clap` explicitly skips CLAP. With `--extra clap`, the first model load downloads
approximately 615 MB of weights from Hugging Face (not audio). Subsequent offline runs:

```powershell
$env:HF_HUB_OFFLINE = '1'
uv run soundlib tag
```

CLAP model: `laion/clap-htsat-unfused`, revision
`8fa0f1c6d0433df6e97c127f64b2a1d6c0dcda8a`, transformers 4.57.3, torch 2.9.1.
Automatic remote safetensors conversion is disabled. No GPU is required; CPU inference
uses four Torch threads. Source/model packages and transitive dependencies are pinned in uv.lock.

Gemini is optional: supply `GEMINI_API_KEY` through the environment without writing it to
the repository. No key means a recorded skip, not a fabricated prediction. The default
model is `gemini-3.5-flash-lite`; override with `tag --model MODEL`. Only embedded title, album, artist
and (in normal mode) display title and folder path are sent; never audio or book text. Structured responses
use the closed taxonomy and are validated locally. Free-tier availability/quotas vary;
per-track failures remain retryable, are recorded by exception type, and make the CLI exit
nonzero. No credentials or raw SDK exception strings are logged. Some live Gemini responses were validated before the user stopped the fixture campaign.
The new default model has not been called on this fixture set; see the handoff.

Ambient uses the same state and commands:

```powershell
uv run soundlib ingest 'C:/path/to/ambience' --kind ambient
uv run soundlib tag --kind ambient
uv run soundlib review
uv run soundlib process --bgm-lufs -21 --ambient-lufs -30 --fade 2.5
uv run soundlib export output/my-library
```

## Tags and confidence

Each layer retains its proposal, confidence and evidence. Original proposals remain
available after manual edits. Rerunning tag never overwrites reviewed tags or ratings.

* **LLM:** metadata-only structured classification; closed enums, no invented labels.
* **CLAP:** three distributed 10-second windows (start, middle, end), mean-pooled and
  L2-normalized. The stored audio vector is reused across tag, search, normal and blind
  runs. Cue/setting/intensity/vocals prompts are explicit in `clap.py`; ambient uses its
  own enum prompts. Text–audio cosine scores use temperature 0.1 for relative confidence.
* **Features:** librosa BPM, RMS energy and chroma-profile major/minor estimate;
  pyloudnorm integrated loudness. Whole-file loudness/RMS, three distributed 20-second
  windows for expensive spectral work. Intensity uses tempo and absolute RMS thresholds.
  Voice-band spectral energy is a weak vocals heuristic: erhu, strings and winds can
  trigger it; quiet vocals can be missed. It is **not** a speech/singing detector.
  Very short/silent tracks are flagged as junk for review, not automatically deleted.
  Features deliberately abstain on cue/setting/ambient rather than invent semantic labels.

Merge: for each field, accumulate `layer_weight * field_confidence` per proposed value;
weights are CLAP 0.60, LLM 0.30, features 0.10. The largest vote wins. Only layers agreeing with at least one final field appear in tag_sources. Field confidence
is winning vote divided by the total available layer weight for that field; overall
confidence is the mean across fields. Missing fields receive conservative defaults and
zero confidence. Missing layers are excluded. Confidence is an uncalibrated ranking aid,
not an estimated probability of correctness. Search returns cosine similarity, not confidence.
Caches include content hash, pipeline version, kind, layer, and LLM metadata/model.
Algorithm/prompt changes require bumping the version or using a fresh workdir.

Essentia is not installed or advertised as available: there are no official Windows wheels.
librosa/pyloudnorm is the supported feature backend; no unsupported optional backend stub.

## Review

The server binds only `127.0.0.1`. No CDN, external fonts or frontend build step. Russian
interface with a centered 40-second audio preview, proposed fields, expandable per-layer
evidence, unreviewed/low-confidence/quality/all filters, and completion counter.
Space plays/pauses, 1 approves, 2 rejects, E enables editing, left/right arrows navigate
even while a select is focused (use up/down to change values). Escape cancels editing.
Navigation asks before discarding unsaved edits; status distinguishes approved/rejected.
After editing, **approve or reject to save the edits**. The server validates tags and ratings;
same-origin token checks protect writes. Reject never deletes the original audio.
`rate ID 1 --tags '{...}'` offers a CLI decision; `--simulated` labels smoke-test decisions
in the working DB. Simulated approvals are not human curation and should use a test workdir.

300 tracks at 40 seconds each take 3 h 20 min if played in full. Reaching the requested
2–3 hours requires deciding after an average 24–36 seconds, including edits. Optional auto-play-next and keyboard
navigation support that workflow, but human throughput has not been measured.
The in-app browser host was unavailable; API tests and JS syntax pass, visual/playback
interaction remains a manual acceptance check.

## Processing and export

Only `reviewed=true, rating=1` tracks are processed/exported. The reader contract allows
rating 0 for playback, but this producer intentionally emits approved audio only.
20 ms absolute RMS gating at −50 dBFS trims endpoints with 50 ms padding; interior
silence is retained. Silent inputs are refused. Both loudnorm passes use identical trim,
timestamp reset and 2–3 second fades (clamped to half the duration for short files).
Defaults: BGM −21 LUFS, ambient −30 LUFS, true-peak ceiling −2 dBTP, LRA 11,
stereo 48 kHz Opus at 128 kb/s. Encoded output is remeasured; exported loudness is measured,
not the requested target. If loudnorm pass 2 falls back to dynamic mode, the tool re-encodes using peak-capped
constant gain and records both normalization modes. Encoded peaks above ?2 dBTP trigger
re-encoding at a lower gain, or an error; over-ceiling files cannot be exported.
Peak-limited recordings intentionally remain below target LUFS.

Loop detection compares chroma context and energy on tempo-spaced grids, requiring
similarity ≥0.94. This is a best-effort spectral candidate, not a guarantee of a seamless
or musically correct loop; confidence is exported. Otherwise export loop: null, meaning play once then select the next track.
Loop coordinates are relative to the **processed** audio; candidates exclude both baked fades.
loop_confidence is exported and must be at least 0.94 for a non-null loop. `intro_skip` is seconds the player skips in the exported file. Since silence is already
trimmed, this tool exports 0. Source removal is recorded internally as source_trim_start.
Fades are baked in outside loop regions. These semantics also apply to ambient.
Use `process --workers 2` for bounded process-pool parallelism (default 1, range 1?16);
loop analysis reuses decoded source audio instead of performing an extra decode.

Export validates with Pydantic and generated Draft 2020-12 JSON Schema before writing.
The Pydantic check additionally enforces `0 <= loop_start < loop_end <= duration`.
`soundlib schemas schemas` regenerates committed schemas. Output contains exactly the
contract manifests plus `bgm/`, `ambient/`, and an internal `embeddings/` directory.
Audio copies and each manifest use atomic replacement. A multi-file export is not a
transactional deployment; consumers should reload after completion. Old unreferenced
audio may remain on re-export; manifests determine membership.

Demand prints numeric histograms and a 30-track proportional palette (25–40 accepted
for supplied palettes), guaranteeing a slot for occurring cues ≥2%. Joint cue-by-setting
weights are used where supplied. Gaps count reviewed non-rejected inventory by exact
cue/setting/intensity and also identify missing demanded ambient types.

## Technical fixtures, not an accuracy benchmark

The user rejected the existing 48-track collection as usable music and stopped the accuracy
campaign. These files are retained only as technical fixtures for ingest, tagging caches,
review state, processing and export. Historical reports/accuracy.json and reports/pipeline.json
are original-delivery artifacts; their scores must not be treated as product accuracy evidence.
The latest technical report is [reports/revision-pipeline.json](reports/revision-pipeline.json).
No further Gemini calls are authorized for this fixture set.

The generic evaluator still supports blind metadata, confusion matrices, per-class precision
and recall, both alchemy mappings, majority and leave-cluster-out 1-NN baselines, cosine>=0.98
clusters and bootstrap intervals. Validate it on a new independently labeled collection.
The existing folder labels were AI-assigned, and setting is unlabeled. Files 01-04 in each
folder are real MacLeod recordings; 05-08 are synthetic. The evaluator reports separate group
distributions, not setting accuracy. Blind metadata excludes folder names and filename-derived
titles. Normal metadata intentionally includes them and cannot provide unbiased cue accuracy.

## Verification and limitations

```powershell
uv sync --locked --extra clap
uv run pytest -q
uv run ruff check src tests scripts
uv run ruff format --check src tests scripts
uv run mypy src scripts
uv run python scripts/verify_library.py output/revision-run/library
uv run soundlib schemas schemas
```

Tests cover closed enums/schema, demand/gaps, file dedupe, cache isolation/retry, preservation
of reviews, weighted merge, loop/trim synthetic signals, real ffmpeg BGM and ambient
normalization/export, CSRF/host protection, and rejection filtering. Test temp files stay
in `.pytest_tmp` because the host's shared pytest temp directory denied access.
All runtime audio, vectors, DB, caches and keys are ignored. Only code, schemas and aggregate
evaluation/processing reports belong in git. See [SKILLS_REPORT.md](SKILLS_REPORT.md).

Initial delivery checks: **16 tests passed**; Ruff check and format check clean (23 Python
files); mypy clean (15 source/script files). Current revision checks are recorded below. Coverage diagnostic: 71% before the final two-line
rating validation; CLAP/CLI end-to-end runs are measured separately. Full command/results
and resolved environment issues are in [the handoff](../../docs/HANDOFF-music-library.md).

Next: source usable music manually and collect independent human labels;
collect independent labels for setting/intensity/vocals; review ambiguous alchemy→awe mapping;
validate review UI visually and benchmark actual throughput. Add more held-out music before
adjusting prompts or treating confidence as calibrated. No merges, rebases or pushes were done.

## Review-resolution changes

The current contract supersedes the historical intro/loop semantics. See
[REVIEW-music-library.md](../../docs/REVIEW-music-library.md), Resolution, for every finding.
Do not reuse v1 processed outputs: rerun process, then export. Schema regeneration is required.
The technical pipeline report is reports/revision-pipeline.json; the accuracy campaign was stopped.

Setting has **no ground-truth labels** in this dataset. Reports show setting prediction
distributions separately for real and synthetic tracks; they do not claim eastern_fantasy
accuracy. Cue agreement includes 95% Wilson intervals (nominal file-level only),
cosine >=0.98 connected-component clusters, equal-cluster accuracy and cluster-bootstrap
intervals, per-class precision/recall, a majority baseline, alternate alchemy-to-mystery
mapping and a leave-cluster-out 1-NN reference. LLM results are split by embedded vs
filename-derived title provenance. A human-labeled set of **real** tracks is needed.

To load a Windows user-level Gemini key into the current shell without displaying it:

```powershell
$env:GEMINI_API_KEY = [Environment]::GetEnvironmentVariable('GEMINI_API_KEY','User')
uv run soundlib tag --blind
```

The adapter uses bounded generate_content requests (60-second timeout, one attempt per
SDK call), and a durable 118-request cap per workdir. The recorded experiment reserves
two further calls for catalog lookup/initial-adapter uncertainty, keeping its upper bound
at 120. Failed calls consume budget; caches survive restarts. Requested-layer failures
exit nonzero without replacing existing proposals, and CLAP initialization errors give
model/revision/cache instructions. Explicit --no-clap retains existing evidence.

Review API GET endpoints are unauthenticated on loopback: other local processes can read
track metadata including source paths. This is a local single-user tool, not a remote
service; writes require the page token, hosts are localhost/127.0.0.1 only.

## Revision check results

24 pytest tests passed; Ruff check/format clean (26 Python files); mypy clean (17 files).
The review JavaScript syntax and shortcut/dirty-state/UTF-8 regression check passed.
One upstream Starlette/AnyIO deprecation warning remains. The full commands and remaining
visual/listening acceptance work are in [the handoff](../../docs/HANDOFF-music-library.md).
Technical tagging completed all 48 fixtures in 11.36 s using cached audio layers, with
Gemini explicitly disabled. Ingest replay found 48 duplicates and no errors; demand/gaps
and schema generation passed. No revised accuracy campaign is claimed.

## Full technical fixture pipeline results

All 48 simulated approvals processed with two workers in **458.90 s**, with zero errors;
export took **0.513 s**. `uv run python scripts/verify_library.py output/revision-run/library`
validated 48 BGM entries, an empty ambient manifest, referenced files and durations.
Repeat `uv run soundlib --workdir output/revision-run/state process --workers 2` completed
in **2.512 s**, 48 cache hits, zero recomputations/errors; repeated export also passed.
No runtime audio or DB is committed. The [technical report](reports/revision-pipeline.json)
contains per-file measurements (IDs only) and the cache replay result.

Measured decoded Opus true peaks range **-10.75 to -2.87 dBTP**, all below the -2 ceiling.
Loudness ranges **-25.40 to -20.99 LUFS**: nine dynamic-mode attempts were replaced with
peak-limited linear gain, deliberately accepting quieter audio instead of violating the
peak ceiling; the other 39 used linear loudnorm. All exported intro_skip values are 0;
removed source leading silence ranges 0-1.97 s and remains internal. There are **22**
non-null loops with confidence **0.94175-0.98935**, all outside the 2.5 s baked fades,
and **26 null loops**, with no fake full-file loop. These are technical detector outputs,
not human-approved seamless loops. The request ledger remained 76 after the Gemini stop.

## Re-review hardening

Tagging skips a track if its features or CLAP audio layer fails, preserves its prior proposals,
records the track/layer error, and continues with later files. The final summary includes
failed_tracks and errors, and the CLI exits 1 if any failed. No LLM request is spent on an
already failed local track. CLAP model initialization failure stops before any track work;
an LLM failure still stops further requests. Successful caches remain resumable.

On Windows, keep the checkout and --workdir paths short: ffmpeg preview/processing output
paths can fail near MAX_PATH (about 260 characters). For example, use a short checkout and
`soundlib --workdir C:/sl-state ...`; long-path support is not guaranteed by the ffmpeg build.
Known remaining ingestion edge case: when one of two duplicate paths changes, supersession
currently retires the original track even if its other copy is unchanged. Use a fresh workdir to rescan
current sources and review them before processing in that case. Large-library ingestion
still rereads rows per file and has not been optimized beyond the 300-track target.

Follow-up checks: **39 tests passed**, Ruff check/format clean (27 files), mypy clean
(17 files); 10 targeted mutation checks killed. Exact commands and remaining limitations
are in the handoff and review re-review resolution.
