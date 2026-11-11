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
runs resume. Ingest hashes file bytes using SHA-256, deduplicates identical files within
each kind, and remembers alternate paths. Different encodings/tag edits are different hashes.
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
model is `gemini-3.8-flash`; override with `tag --model MODEL`. Only title, album, artist
and (in normal mode) folder path are sent; never audio or book text. Structured responses
use the closed taxonomy and are validated locally. Free-tier availability/quotas vary;
per-track failures remain retryable, are recorded by exception type, and make the CLI exit
nonzero. No credentials or raw SDK exception strings are logged. Live Gemini was not tested.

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
weights are CLAP 0.60, LLM 0.30, features 0.10. The largest vote wins. Field confidence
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
Space plays/pauses, 1 approves, 2 rejects, E enables editing, arrows navigate.
After editing, **approve or reject to save the edits**. The server validates tags and ratings;
same-origin token checks protect writes. Reject never deletes the original audio.
`rate ID 1 --tags '{...}'` offers a CLI decision; `--simulated` labels smoke-test decisions
in the working DB. Simulated approvals are not human curation and should use a test workdir.

300 tracks at 40 seconds each take 3 h 20 min if played in full. Reaching the requested
2–3 hours requires deciding after an average 24–36 seconds, including edits. Keyboard
navigation supports that workflow, but human throughput has not been measured.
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
not the requested target. Arbitrary recordings may not hit the target exactly.

Loop detection compares chroma context and energy on tempo-spaced grids, requiring
similarity ≥0.94. This is a best-effort spectral candidate, not a guarantee of a seamless
or musically correct loop; confidence is stored internally. Otherwise use full length.
Loop coordinates are relative to the **processed** audio. `intro_skip` records seconds
removed from the **source**; do not apply that trim a second time to the exported Opus.
Fades are baked in, including for tracks with internal loop candidates.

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

## Recorded evaluation — 2026-11-11

Read-only source: `C:/Users/Димаш/.gemini/antigravity/scratch/passivki-ost-player/ost/`.
48 tracks, eight per category. Mapping fixed before evaluation:

| Folder | Contract cue | Rationale |
|---|---|---|
| 01_cultivation_peace | slice_of_life | Peaceful cultivation/daily routine |
| 02_comedy_trolling | comedy | Comic/mischievous scenes |
| 03_mystery_intrigue | mystery | Investigation/intrigue |
| 04_system_alchemy | awe | Magical discovery/crafting; ambiguous proxy label |
| 05_battle_sword | battle | Sword combat |
| 06_epic_sovereign | epic | Sovereign grandeur |

`tag --blind` removes folder/path from LLM input. Audio layers never use metadata.
Blind proposals have their own namespace; the evaluator refuses normal-only proposals.
Folder labels are consulted only after prediction. Existing title/album/artist remain
allowed; this evaluates cue agreement with folder labels, not setting/intensity/vocals
accuracy or generalization to a held-out collection. No prompts were tuned to this result.

| Layer | Cue accuracy | Cue prediction coverage | Status |
|---|---:|---:|---|
| LLM | N/A | 0/48 | GEMINI_API_KEY absent |
| CLAP | **20/48 = 41.67%** | 48/48 | All vectors computed |
| Features | N/A | 0/48 | Analyzed 48/48; does not predict cues |
| Combined | **20/48 = 41.67%** | 48/48 | Only CLAP supplies cue votes in this run |

Confusion matrix below is shared by CLAP and combined; rows are truth. Omitted prediction
columns (slice_of_life, mystery, sorrow, romance, aftermath) contain only zeros. Complete
13×13 matrices for every layer are in [reports/accuracy.json](reports/accuracy.json).

| True cue | comedy | tension | battle | epic | awe | dread | triumph | travel |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| slice_of_life | 3 | 0 | 0 | 0 | 4 | 0 | 0 | 1 |
| comedy | 8 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |
| mystery | 0 | 0 | 0 | 0 | 5 | 3 | 0 | 0 |
| battle | 1 | 3 | 1 | 1 | 0 | 1 | 1 | 0 |
| epic | 4 | 0 | 0 | 4 | 0 | 0 | 0 | 0 |
| awe | 0 | 0 | 0 | 0 | 7 | 1 | 0 | 0 |

Measured timings (wall time inside functions except initial ingestion):

| Operation | Time / result |
|---|---|
| Initial ingest | ~5.90 s CLI wall time; 48 added, no errors |
| Blind tag | 390.44 s including initial model load/download |
| Feature analysis | 65.34 s accumulated |
| CLAP proposals | 62.15 s accumulated, excluding initial model load |
| Normal tag using cached audio layers | 14.95 s, 48 tracks, no errors |
| Simulated review | 3 approved, 1 rejected; no human timing claim |
| Process approved tracks | 18.14 s, 3 Opus files, no errors |
| Export | 0.026 s; 3 BGM, 0 ambient; manifests and files validated |
| Repeat process | 0.011 s; 3 cached, 0 recomputed |

Measured outputs: −21.01, −21.00, −20.99 LUFS. Two full-length loop fallbacks and one
0.943 similarity candidate. Full processing record: [reports/pipeline.json](reports/pipeline.json).
Private artifacts: `.soundlib/` and `output/test-library/` (gitignored). Semantic search
`tense erhu duel` returned three ranked tracks successfully; relevance was not human-scored.
Low cue accuracy particularly on peaceful/mystery/battle music means **manual review is required**.

## Verification and limitations

```powershell
uv sync --locked --extra clap
uv run pytest -q
uv run ruff check src tests scripts
uv run ruff format --check src tests scripts
uv run mypy src scripts
uv run python scripts/verify_library.py output/test-library
uv run soundlib schemas schemas
```

Tests cover closed enums/schema, demand/gaps, file dedupe, cache isolation/retry, preservation
of reviews, weighted merge, loop/trim synthetic signals, real ffmpeg BGM and ambient
normalization/export, CSRF/host protection, and rejection filtering. Test temp files stay
in `.pytest_tmp` because the host's shared pytest temp directory denied access.
All runtime audio, vectors, DB, caches and keys are ignored. Only code, schemas and aggregate
evaluation/processing reports belong in git. See [SKILLS_REPORT.md](SKILLS_REPORT.md).

Final checks: **16 tests passed**; Ruff check and format check clean (23 Python files);
mypy clean (15 source/script files). Coverage diagnostic: 71% before the final two-line
rating validation; CLAP/CLI end-to-end runs are measured separately. Full command/results
and resolved environment issues are in [the handoff](../../docs/HANDOFF-music-library.md).

Next: human audition and correction; supply a Gemini key if desired and rerun blind evaluation;
collect independent labels for setting/intensity/vocals; review ambiguous alchemy→awe mapping;
validate review UI visually and benchmark actual throughput. Add more held-out music before
adjusting prompts or treating confidence as calibrated. No merges, rebases or pushes were done.
