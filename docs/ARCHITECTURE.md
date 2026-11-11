# SoundReader: architecture as built

Implementation date: 2026-11-11. The coordinator's approved music scope update supersedes the original music exclusion. [MUSIC_CONTRACT.md](MUSIC_CONTRACT.md) is copied verbatim from the shared contract; the separate music-library worker owns Python ingestion/tagging tooling.

## Boundaries and data flow

```mermaid
flowchart LR
  File[Local EPUB / FB2 / TXT] --> Worker[Parsing Web Worker]
  Worker --> DB[(Dexie / IndexedDB)]
  File --> OPFS[(OPFS original bytes)]
  OPFS --> Reader[ReaderView adapter]
  Reader --> Position[Paragraph + CFI / character locator]
  Position --> Queue[Persisted priority queue]
  DB --> Queue
  Queue --> Gemini[Gemini BYOK]
  Gemini --> Validate[Zod + coverage validation]
  Validate --> DB
  DB --> Panel[Scene map + book analytics]
  Panel --> Demand[demand.json export]
  DB --> Palette[Persistent per-book palette + leitmotifs]
  Folder[User-selected library directory] --> Source[LocalLibraryAudioSource]
  Source --> Palette
  Position --> Scheduler[Pure transition rules]
  Palette --> Matcher[Taxonomy matcher]
  Scheduler --> Matcher
  Matcher --> Audio[Web Audio BGM + ambient buses]
```

TypeScript strict, React, Vite, Dexie, Zod, Vitest, Playwright, vite-plugin-pwa. No server, accounts, hosted cache, music downloads, YouTube integration or external music catalogue. Only opted-in chapter analysis calls Google. Local music uses a user-selected directory handle, not OPFS copies.

`src/storage/repository.ts` owns schema creation, original-byte access and import transactions. Reactive views query the exported Dexie database. Tables: `books`, `chapters`, `analyses`, `scenes`, `positions`, `feedback`, `settings`, `queue`. Music handles, per-book palettes, binding maps, playback history and rate ledgers use namespaced settings records. Feedback has a reserved table; current pin/ban decisions are persisted in each palette.

Book bytes are written to OPFS first; a failed metadata transaction removes that new file. Chapters retain normalized text locally to avoid reparsing the large archive for every analysis. Nothing from the private book is included in git, fixtures or application logging. IndexedDB and OPFS belong to the origin: clearing site data removes them. Moving ports/origins creates a separate library.

## Import and rendering

`parse.worker.ts` performs archive extraction, XML parsing, TXT decoding, normalization, chunking and SHA-256. EPUB follows OPF spine order and resolves EPUB navigation/NCX labels; FB2 follows foliate's first-body child sections and subsequent bodies. TXT tries strict UTF-8, falls back to Windows-1251, recognizes numbered Russian/English chapter/part headings. Paragraph normalization uses Unicode NFC and collapsed internal whitespace, retaining punctuation/case so analysis and rendering share indices. Chapter hash is SHA-256 of paragraphs joined with two newlines; book hash hashes the ordered chapter hashes. Chunks target 1500 words without breaking paragraphs; the analyzer still receives a complete chapter.

The [foliate-js repository](https://github.com/johnfactotum/foliate-js) is a git submodule pinned to **78914aef4466eb960965702401634c2cb348e9b1**, under `public/vendor/foliate-js`. Its MIT licence and vendor notices remain intact. A static bootstrap loads the unmodified modules; `ReaderView` hides foliate APIs. EPUB/FB2 pages are sanitized before rendering and receive a restrictive CSP that disables scripts, remote resources, forms and embedded frames. External book links are suppressed. This compensates for upstream's same-origin scripted iframe sandbox without changing the pinned source.

Foliate relocation events map visible text to stable paragraph indices and persist CFI/character offsets immediately. Adapter navigation is serialized: upstream temporarily locks navigation during page turns. TXT uses a small CSS-column paginator with character offsets, supports long single paragraphs and repaginates on resize/font changes. Themes are light, dark and sepia. The main Russian navigation has a typed `ru`/`en` dictionary; full English UI translation is not enabled.

## Gemini and queue

Position writes also keep a small synchronous localStorage crash journal (locator only, no book text). On reopening, the newest journal/IndexedDB timestamp wins, retaining the saved WPM estimate. This prevents an immediate reload from overtaking large IndexedDB work. Queue creation uses one batch rather than thousands of sequential transactions; whole-book analytics uses bulk cache reads.

Default model: **`gemini-3.8-flash`**, configurable in Settings. Google's model page calls it its most intelligent Flash model, lists a 1,048,576 input-token limit and structured outputs support. [Google model documentation](https://aistudio.google.com/docs/models/gemini-3.8-flash).

The official pricing table lists free input/output for this model and says free-tier data can be used to improve products. The app requires a persisted acknowledgement before any request, including when a development key exists. [Google pricing](https://aistudio.google.com/docs/pricing#gemini-3.8-flash).

Google currently directs users to **their project's active limits in AI Studio**, rather than guaranteeing one universal numeric free-tier quota. RPM, input TPM and RPD apply per project; RPD resets at midnight Pacific. We could verify the rule, but not account-specific values without a key/project. App defaults **5 RPM, 250,000 conservative estimated input TPM, 20 requests per rolling 24 hours** are configurable conservative application budgets, not advertised Google quotas. The rolling daily ledger is deliberately stricter than a fixed midnight reset. [Google rate limits](https://aistudio.google.com/docs/rate-limits).

`ChapterAnalyzer` is provider-independent. `GeminiAnalyzer` dynamically imports the official `@google/genai` SDK and calls Interactions with `store:false`, no tools, a response JSON schema and SDK retries disabled. Zod generates the structural schema and validates the result; semantic validation additionally requires complete contiguous non-overlapping paragraph coverage, unique scene IDs, correct chapter identity, ordered BPM limits and instrumental-only directions. [Google structured output documentation](https://aistudio.google.com/docs/structured-output).

Prompt `ru-music-contract-2` explicitly lists every closed cue/setting/ambient enum and intensity 1–3, keeps enum values English, permits Russian input and requests normalized Russian entity names. It instructs the model to treat book text as data, avoid quotations, prefer scenes >=350 words, and recognize eastern cultivation settings rather than defaulting to western orchestration. Chapter entities support recurrence counts; scene entity dominance supports leitmotifs.

Cache key is the JSON tuple `(chapterHash, analyzerVersion, promptVersion, model)`, currently analyzer `gemini-1`. Cached records never expire. No-key/offline views show a clearly labelled neutral preview without poisoning the model cache. Two invalid responses, separated by the queue throttle, produce a persisted labelled heuristic result. Authentication/model failures pause and show a settings error. Transient/network/429 failures remain pending with exponential 30 s–1 h backoff and a model-wide cooldown; Retry-After is honored when exposed by the SDK. Reservations count failed requests and survive reload.

Priority is active chapter, next two, remaining chapters, then inactive books. Jobs and budgets persist in IndexedDB; Web Locks prevent simultaneous consumers in Chromium tabs. Requests are paced as well as checked against rolling minute/day budgets. Oversized chapters wait with a visible TPM message instead of silently truncating text. Startup resumes pending work; no network is attempted without key, consent and enable switch.

## Music contract, demand and palette

Library manifests are closed-taxonomy Zod-validated arrays. Paths must be relative, inside the selected root, without traversal, schemes or encoded path tricks. Duplicate IDs and invalid loop/intro bounds are rejected. Both buses filter to `reviewed && rating >= 0`; BGM also excludes vocals. Reconnecting a folder is an explicit user gesture if permission has expired. [File System Access picker](https://developer.mozilla.org/en-US/docs/Web/API/Window/showDirectoryPicker).

Demand counts only cached analyses for the selected model/version. Histograms are scene-weighted, not word-weighted; `cue_by_setting` is conditional within each setting. Entity recurrence counts each normalized entity once per chapter. Export contains exactly the contract fields, with no chapter summaries, paragraph prose or scene descriptions. The suggested palette defaults to 32 slots, bounded 25–40, and reserves one slot for every cue with >=2% demand. Remaining slots use proportional highest-averages allocation across cue/setting/intensity combinations.

Actual palette selection is deterministic at creation and persisted per book. If fewer than 25 eligible tracks exist, it saves the available set and shows its size rather than inventing tracks. It is not regenerated whenever another chapter finishes: the user can explicitly rebuild it while retaining pins, bans and bindings.

Matcher precedence:

1. A dominant (>=0.5) bound character/location wins, unless its track is banned, unreviewed, rejected or vocal. This intentionally overrides recent-history exclusion to make leitmotifs recur.
2. Eligible palette/pinned tracks exclude uses in the current and previous N chapters (default N=7).
3. Exact cue + intensity + setting; then same cue/setting any intensity; then same cue with neutral setting; then the ordered nearest-cue affinity table in `src/music/matcher.ts`.
4. Weighted random selection inside the best tier: pin ×2, approved rating ×1.2, exact setting ×1.1. Tests inject deterministic randomness. Bans always win.

Affinity families are explicitly listed in code: battle→epic/tension/triumph; mystery→tension/awe/dread; sorrow→aftermath/dread/romance; travel→slice_of_life/awe/mystery, with corresponding neighbours for every other cue. No arbitrary cross-cultural same-cue fallback is inserted before neutral or affinity. If no fresh eligible track exists, BGM fades to silence with a status message; the app does not secretly bypass history.

## Timing and audio

Base pure scheduler: EMA α=.35, normalized weighted affect distance, Schmitt .42/.25, two distinct paragraphs or 15 s confirmation, 90 s minimum dwell, 45 s dramatic allowance in the base module, skim window 30 s / >3 scenes, 10 s stabilization, WPM EWMA .15 with idle/skim rejection, 45 s scene ETA and equal-power gain helpers. Parameters are editable and validated. Music-specific rules supersede the base dwell for battle/dramatic/tension-jump events: immediate switch with 1.5 s crossfade. Calm changes wait for a chapter boundary; chapters >=5000 words can use base hysteresis. Default calm crossfade is 4 s. TOC jumps hold calm transitions while the reader stabilizes; urgent events bypass that hold.

```mermaid
flowchart LR
  BGM[Looped BGM source] --> Fade1[Equal-power envelope]
  Amb[Looped ambient source] --> Fade2[Slow envelope]
  Fade1 --> BG[Music gain / mute]
  Fade2 --> AG[Ambient gain / mute / -9 dB]
  BG --> Master[Master gain]
  AG --> Master
  Master --> Out[AudioContext destination]
```

Audio starts only from a user gesture. Source `loopStart`/`loopEnd` and `start(offset)` implement manifest loop and intro_skip values. The decoder keeps a bounded four-buffer cache. Metadata loudness targets -21 LUFS with a gain boost cap of ×2; ambient is mixed another -9 dB by default. BGM/ambient/master gains and bus mutes are independent. Ambient transitions default to 6 s. Non-looping BGM completion requests another eligible track. Media Session exposes metadata and play/pause; folder changes stop old voices. [Web Audio loop behaviour](https://developer.mozilla.org/en-US/docs/Web/API/AudioBufferSourceNode/loopStart).

ETA/WPM functions are implemented and tested; decoder prefetch based on ETA is not yet used by the local music engine, so large uncached files may incur a decode delay before a transition begins. Current/next-two chapter analysis is eagerly queued rather than waiting for the 120 s chapter ETA threshold.

## Offline and verification

The service worker precaches the app shell, worker, pinned renderer modules and lazy SDK chunk. Original files remain in OPFS. Production e2e disables network, reloads, verifies the saved CFI and opens another EPUB chapter. Music remains local, but persistent directory permission is browser-dependent. No live Gemini call was made: neither VITE_GEMINI_API_KEY nor GEMINI_API_KEY was present.

Tests cover worker parsing/hash/chunks, schema, cache/queue/backoff/consent, every base scheduler rule, taxonomy/demand/palette/matching and music transition rules. Browser fixtures exercise EPUB/TXT/FB2, mocked Gemini, generated two-layer WAV playback, loop/intro offsets, rejected-track exclusion, demand export, palette/leitmotif persistence and Media Session. See HANDOFF for exact execution evidence and limitations.
