# SoundReader music-library handoff

Completed on branch `music-library` in the dedicated worktree
`C:/Users/Димаш/orca/workspaces/pet-project/music-library`. No merge, rebase or push.
The reader app on `mvp` was not touched. Contract copied byte-for-byte from the supplied
scratchpad into [MUSIC_CONTRACT.md](MUSIC_CONTRACT.md), with Git text conversion disabled.

## Start here

```powershell
cd tools/music-library
uv sync --locked --extra clap
uv run soundlib --help
uv run soundlib review
# Visit http://127.0.0.1:8765
```

The test DB already exists locally at `tools/music-library/.soundlib/library.sqlite`:
48 tracks with both blind and normal proposals, 48 CLAP vectors, 3 simulated approvals,
1 simulated rejection, 44 unreviewed. Output is `tools/music-library/output/test-library`:
3 BGM Opus files and valid library.json; valid empty ambient.json. These directories are
gitignored and are not available in a fresh checkout. The review server was stopped after
testing; launch it with the command above. Simulated decisions are NOT human curation.

Use a fresh `--workdir .soundlib-real` before the subcommand for real curation.
Do not blindly carry the simulated approvals into a production library.
For setup, commands, architecture, cache semantics, taxonomy mapping and algorithm limits,
read [the toolkit README](../tools/music-library/README.md).

## Implemented

`soundlib ingest`, `demand`, `gaps`, `tag`, `search`, `evaluate`, `review`, `rate`,
`process`, `export`, `schemas`. Ambient support uses `ingest/tag --kind ambient`.
SQLite hash caching, resumable per-track writes, independent layer evidence, reviewed-tag
preservation, blind evaluation isolation, semantic search, Russian 40-second listening desk,
loopback-only server, edit/approval keyboard workflow, two-pass loudnorm, silence endpoint
trim, fades, conservative loop detection, Opus, generated JSON Schemas and validated exports.
Junk flags are surfaced in review, never deleted automatically. No downloader was built.

Pinned uv project uses Python 3.12, librosa/pyloudnorm, mutagen, FastAPI, google-genai and
optional transformers/torch CLAP. Original audio stays read-only. Keys, audio, embeddings,
databases, previews and output are ignored by Git. Only aggregate reports are committed.

## Reproduce the 48-track run

From `tools/music-library`:

```powershell
uv run soundlib ingest 'C:/Users/Димаш/.gemini/antigravity/scratch/passivki-ost-player/ost/'
uv run soundlib demand examples/demand.json
uv run soundlib gaps examples/demand.json
uv run soundlib tag --blind
uv run soundlib evaluate --output reports/accuracy.json
uv run soundlib tag
uv run soundlib search 'tense erhu duel' --limit 3
uv run python scripts/smoke_finish.py
uv run python scripts/verify_library.py output/test-library
```

`smoke_finish.py` is explicitly a simulated test: approve first three hash-sorted BGM tracks,
reject the fourth, process and export. It writes the aggregate pipeline report. Reruns reuse
caches, so timings will differ; do not overwrite the original committed benchmark unless
intending to record a new run. The model initially downloads ~615 MB; once cached,
`$env:HF_HUB_OFFLINE='1'` supports network-free inference. Gemini is skipped without a key.

## Accuracy, timing and output evidence

Eight tracks in each folder; mapping fixed before the run:
`01_cultivation_peace→slice_of_life`, `02_comedy_trolling→comedy`,
`03_mystery_intrigue→mystery`, `04_system_alchemy→awe`,
`05_battle_sword→battle`, `06_epic_sovereign→epic`.
The alchemy mapping is a documented approximation, not a uniquely correct label.

| Layer | Cue accuracy | Coverage / limitation |
|---|---:|---|
| Gemini LLM | N/A | 0/48; GEMINI_API_KEY absent |
| CLAP | 20/48 = **41.67%** | 48/48 predictions |
| Features | N/A | Features extracted for 48/48, but no cue classifier |
| Combined | 20/48 = **41.67%** | CLAP is the sole available cue voter |

No folder names/path enter blind LLM metadata; audio models never consume metadata.
The evaluator rejects normal-only results. Features' intensity/vocals accuracy is not
measurable from folder cue labels. Human labels for those fields are still needed.
Full 13×13 confusion matrices: [accuracy.json](../tools/music-library/reports/accuracy.json).
Compact matrix and mapping rationale: README. Prompts were not retuned on this evaluation.

Initial ingest: ~5.90 s CLI wall time, 48 added, zero errors. Blind tagging: **390.44 s**
including initial model setup/download; feature work **65.34 s**, CLAP proposal work
**62.15 s**. Normal tagging with caches: **14.95 s**. Simulated processing: **18.14 s**;
export **0.026 s**. Repeat process: **0.011 s**, three cache hits, zero recomputations.
Final cached blind replay completed in **9.89 s**, zero layer errors and CLI exit 0.

Exported measured loudness: **−21.01, −21.00, −20.99 LUFS**. Two loop fallbacks; one
similarity candidate with confidence 0.943. All three processed files and both manifests
validate. The source trim was 0.11–0.15 s. `intro_skip` records already-removed source
seconds; do not trim exported Opus again. Loop coordinates refer to processed audio.
Details: [pipeline.json](../tools/music-library/reports/pipeline.json).

## Exact checks and results

Run from `tools/music-library` unless noted:

| Command | Result |
|---|---|
| `uv sync --locked --extra clap` | Success; pinned environment installed |
| `uv run pytest -q` | **16 passed**, 6.54 s in final run |
| `uv run ruff check src tests scripts` | **All checks passed** |
| `uv run ruff format --check src tests scripts` | **23 files already formatted** |
| `uv run mypy src scripts` | **Success: no issues in 15 source files** |
| `uv run python scripts/verify_library.py output/test-library` | library.json: 3 valid; ambient.json: 0 valid; paths/durations checked |
| `uv run soundlib process` | 0 processed, 3 cached, no errors |
| `uv run soundlib ingest SOURCE` repeated | 0 added, 48 duplicates, no errors |
| `uv run soundlib export output/test-library` repeated | 3 BGM, 0 ambient; successful |
| `uv run soundlib schemas schemas` | Generated three committed schemas |
| `node --check .soundlib/review-check.js` | Exit 0; script extracted from review.html |
| Original contract SHA-256 vs docs/MUSIC_CONTRACT.md (PowerShell Get-FileHash) | Equal |

Coverage diagnostic (before the final two-line rating validation):
`$env:COVERAGE_FILE='.soundlib/.coverage'; uv run pytest --cov=soundlib --cov-report=term-missing --cov-report=annotate:.soundlib/cov_annotate -q`
reported **16 passed, 71% statement coverage**, export 100%, review 96%. Real CLAP/CLI
runs are separate from that unit-test coverage. There is no claim of 100% coverage.
One upstream Starlette/AnyIO deprecation warning remains; it does not fail tests.
Real ffmpeg tests include BGM at −21 and ambient at −30, preview generation, silence,
loops, cached processing, rejection exclusion and corrupted-output detection.

## Skips, resolved failures and remaining acceptance work

* Gemini skipped because `GEMINI_API_KEY` is absent. Structured adapter is implemented,
  but no live request or LLM accuracy is claimed. SDK and model can be overridden/upgraded
  deliberately; free-tier eligibility/quota was not verified through an account.
* Essentia not installed: no official Windows wheels. librosa/pyloudnorm is the supported
  backend; optional Essentia was not necessary and no unsupported backend is advertised.
* Browser host unavailable (`The browser access host is unavailable`), so no screenshot,
  visual acceptance or actual 300-track human-throughput claim. API/preview tests and
  JavaScript syntax passed. Human listening/keyboard walkthrough is the next acceptance check.
* Initial pytest temp permission failure and nested temp-directory failure resolved by
  workspace-local `.pytest_tmp`. Initial google-genai dependency conflict resolved by
  pinning compatible Pydantic 2.12.5. Windows executable locking avoided during active
  commands; final normal `uv sync/run` works. Initial PowerShell redirection of model
  warnings marked the shell invocation failed even though all tagging completed; final
  cached replay exits 0. Deprecated CLAP `audios` argument replaced with `audio`.
* No real ambient source set was supplied; ambient normalization/export tested on synthetic
  audio. No human-scored ambient classifier accuracy is claimed.
* Semantic accuracy is low for peaceful/mystery/battle scenes. Human review is required;
  use a new held-out set before tuning prompts/weights. Confidence is uncalibrated, vocals
  is heuristic, loop matches need listening. No runtime failures remain in the recorded run.

Open product questions: should system/alchemy be `awe` or `mystery` for this novel;
what false-vocals tolerance is acceptable; is metadata allowed to go to Gemini in real use;
which independently reviewed music will serve as a validation set? None blocks local use.

## Skills and commits

Used find-skills discovery, official uv and Gemini skills, frontend-design, and pytest-coverage.
Installed skills recorded in skills-lock.json. Concrete impact: uv reproducible locking;
current Gemini structured API/dependency selection; sequential listening layout; coverage
surfaced real preview/export checks. No measured tagging/throughput improvement attributed
to skills. Full evidence/rejected candidates: [SKILLS_REPORT.md](../tools/music-library/SKILLS_REPORT.md).

Pipeline commits, in order:

1. `2047e90` chore(music): establish contract and locked Python toolkit
2. `3928e72` feat(music): verify resumable local audio ingestion
3. `3e8e5c9` feat(music): allocate demand palettes and report library gaps
4. `48f93b1` feat(music): add cached CLAP features and blind tagging evaluation
5. `064434a` feat(music): add Russian keyboard listening and review desk
6. `dce22ff` feat(music): normalize approved audio with trim fades and loop detection
7. `3d2ca87` feat(music): validate and export contract-compatible libraries
8. `fa193af` test(music): verify full pipeline and document measured tagging accuracy

This handoff is added in a final documentation commit. No external PR, push or branch merge.
