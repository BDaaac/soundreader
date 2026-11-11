> Current configuration (Passivki 200 task): primary and bulk defaults are `gemini-3.5-flash-lite`, 5 RPM / 250,000 TPM / 500 RPD. The 500 RPD ceiling is the user's estimate, **not verified** by this key's responses. Successful Interactions responses exposed no quota headers; overload responses supplied only `Retry-After: 30`. Historical trials below retain their original model/default descriptions. Saved user settings are preserved.

# Analysis request budget

Checked against official Google documentation on 2026-11-11.

The public [rate-limit documentation](https://ai.google.dev/gemini-api/docs/rate-limits) now directs readers to [their project quotas in AI Studio](https://aistudio.google.com/rate-limit). It does **not** publish a free-tier model-by-model RPM/TPM/RPD table. Consequently a current highest-RPD free model cannot be verified from those public docs, and historical claims such as “Flash-Lite = 1,000 RPD” are not presented here as current guarantees. Google applies quotas per project and resets RPD at midnight Pacific; our rolling 24-hour ledger is intentionally more conservative.

| Model / limit               | Verified value / source                                                                                                                                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Current Flash budget        | Approximately **20 RPD**, supplied in this task; application default **5 RPM / 250,000 TPM / 20 RPD**, not a Google guarantee                                                              |
| `gemini-3.5-flash-lite`     | Free input/output on the [standard tier](https://ai.google.dev/gemini-api/docs/pricing#gemini-3.5-flash-lite); current RPD must be checked in AI Studio                                    |
| Flash-Lite context / output | **1,048,576 input / 65,536 output tokens**, structured output supported: [official model specification](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite)                     |
| App packet limits           | Default **100,000 estimated input tokens**, at most **8 consecutive sections**, also capped by TPM and provider context; output ceiling **16,384 per section, at most 65,536 per request** |

Choose the bulk model separately in Settings. Empty means use the primary model; otherwise the background queue and scene cache use the selected bulk model. `gemini-3.5-flash-lite` is offered as a current free-tier candidate, **not** a proven highest-RPD winner. Compare its project RPD with the other available Flash-Lite models in AI Studio, then enter those limits. No upgrade, billing, or live request is performed automatically by changing the selection.

Packets are ordinary structured Interactions requests, not Google's asynchronous Batch API. Each packet numbers its sections, resets paragraph indices for each, validates coverage independently, and stores separate `(hash, analyzer, prompt, model)` cache entries. A request starts at the earliest pending forward section and packs consecutive uncached sections until its conservative character-based input estimate or eight-section cap is reached. Already-read and inactive-book jobs are excluded; navigation reprioritizes the forward range. An oversized individual section is reported in the UI, not sent over budget.

For Passivki's **2,061** sections, one section per call would take **104 quota days** at 20 RPD (ceil(2061/20)). At four sections per call it is **516 requests / 26 quota days**; at eight it is **258 / 13 quota days**. These are illustrative upper-throughput calculations, not measured packet sizes or promises: text length, cache hits, validation failures and available quota affect the actual rate. The queue only analyzes from the reading position onward, so it need not analyze the entire book.

HTTP 401/403/404 and an API-key-specific 400 persist a configuration pause and refunds that request's local reservation; timers and reloads cannot retry the same configuration. Correcting the key/model/batch budget permits retry. 429 and transport errors retain reservations and back off; SDK RetryInfo delays are respected. A content/size-specific 400 splits the rejected packet into single-section requests; a repeated singleton 400 blocks only that section until explicit reanalysis. Each valid section of a parseable response is cached immediately, while missing or invalid sections retry singly. Packet validation failures and timeouts switch to singleton retries before validation penalties; only repeated singleton validation failures wait a day. Request timeout is 90 seconds per section, with a matching in-flight lease plus 30 seconds. Quota gating writes a model-wide cooldown, never individual job retry times. The reader can choose “Проанализировать заново”. The neutral display while waiting is transient and excluded from music demand. Prompt version 3 isolates earlier poisoned caches.

The initial review used only mocks. The later live validation below supersedes that limitation.

### Re-review 2 recovery update

Timeout backoff is per section, allowing later ready sections to proceed. Three failed singleton timeout attempts block that section with a persistent UI error; explicit reanalysis resets the count. Provider/network outages, quota and 429 cooldown are model-wide; successful analysis resets the outage counter. Two consecutive identical non-key HTTP 400 messages on distinct singleton sections pause the model configuration as likely systematic schema/model rejection; successes or other errors reset the streak. A configuration change resumes the affected pending jobs. Error signatures are hashed rather than storing provider messages. These rules supersede the earlier singleton-400-only and transport-backoff descriptions where they conflict.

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

## Strengthened-prompt replay (2026-11-12 local time)

This follow-up uses the unchanged `ru-music-contract-4` prompt from commit `651138e`, including the exact English instrumental markers and the explicit last inclusive paragraph index. The inputs are again displayed Passivki sections 5–7 (indices 4–6), 5,245 words and 394 paragraphs total. A persistent request ledger enforces a new ten-request ceiling, with SDK retries disabled. No raw book prose or credentials are recorded.

### Verified bulk-model results

Two HTTP 200 packets from `gemini-3.5-flash-lite` passed provider-schema acceptance and strict local Zod plus coverage validation: **6/6 section results** and **11/11 scenes**. Every scene contains both exact `vocals` and `lyrics` markers. All cues, intensities, settings and ambients are members of the closed enums. Each packet starts every section at paragraph 0, has contiguous non-overlapping scenes, and ends at **112, 169 and 110**, respectively.

| Successful packet | Latency  | Input tokens | Output tokens | Thought tokens | Total tokens | Scenes per section |
| ----------------- | -------- | ------------ | ------------- | -------------- | ------------ | ------------------ |
| Request 2         | 15.518 s | 14,102       | 4,407         | 0              | 18,509       | 3 / 2 / 1          |
| Request 8         | 14.487 s | 14,102       | 3,733         | 0              | 17,835       | 2 / 2 / 1          |

Successful-packet mean: **15.003 seconds**, **14,102 input + 4,070 output tokens**. These are two observations, not a latency SLA or a statistical reliability estimate. Failed requests are included in the ledger below rather than hidden from the success rate.

### Bulk scene-quality observations

| Section | First valid replay                     | Second valid replay                | Assessment                                                                                        |
| ------- | -------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------- |
| 5       | slice_of_life 1 → tension 2 → comedy 1 | comedy 2 → tension 2               | Broadly plausible tonal shifts; split points and opening cue/intensity vary.                      |
| 6       | comedy 1 / wind → battle 2 / crowd     | comedy 2 / wind → battle 3 / crowd | Same two ranges, 0–41 and 42–169; battle intensity is not stable.                                 |
| 7       | battle 3 / crowd                       | battle 3 / crowd                   | Stable coarse combat label, but one scene spans all 1,781 words and may miss quieter transitions. |

All eleven scenes use `eastern_fantasy`, a sensible setting for xianxia. Crowd ambience for arena combat is plausible; `wind` in the opening of section 6 is an interpretation rather than a verified sound event. The free-text instrument suggestions are less reliable: alongside erhu/pipa/guqin/suona, the model suggests bassoon, guitar, brass, taiko and shamisen. The application's closed setting tag remains correct, but the descriptive musical direction is not consistently a Chinese palette.

Most returned Russian names matched the section text literally, including Сюй Сяошоу, Су Цяньцянь and Жао Иньинь. The literal check did not find Е Чжунтин in section 6 or Сцена Выплывающих Облаков in section 7; these may reflect context carry-over or name inflection and should not be treated as verified section-local entities. This small smoke test establishes structural correctness, not exhaustive semantic accuracy.

### Complete replay ledger and recommendation

| Request | Model          | Result                         | Latency               | Input / output / thought tokens |
| ------- | -------------- | ------------------------------ | --------------------- | ------------------------------- |
| 1       | 3.8-flash      | 503; overload                  | 15.640 s              | Not returned                    |
| 2       | 3.5-flash-lite | 200; 3/3 valid sections        | 15.518 s              | 14,102 / 4,407 / 0              |
| 3       | 3.8-flash      | 503; overload                  | 59.847 s              | Not returned                    |
| 4       | 3.5-flash-lite | 503; overload                  | 1.922 s               | Not returned                    |
| 5       | 3.8-flash      | 503; overload                  | 2.143 s               | Not returned                    |
| 6       | 3.5-flash-lite | 503; overload                  | 1.952 s               | Not returned                    |
| 7       | 3.8-flash      | 503; overload                  | 2.482 s               | Not returned                    |
| 8       | 3.5-flash-lite | 200; 3/3 valid sections        | 14.487 s              | 14,102 / 3,733 / 0              |
| 9       | 3.8-flash      | 503; overload                  | 8.842 s               | Not returned                    |
| 10      | 3.8-flash      | 270 s SDK timeout; no response | 270 s timeout ceiling | Not returned                    |

All **10/10 authorized requests** have been used. The final SDK timeout produced no HTTP response or token usage; 270 seconds is the configured packet deadline, not a measured provider processing time. No hidden SDK retries, model-list calls or extra analysis calls were made in this round.

| Model                                    | Provider responses           | Returned-packet validity                      | Availability in this run | Recommendation                                                                                                                                |
| ---------------------------------------- | ---------------------------- | --------------------------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `gemini-3.8-flash` (configured default)  | Five 503s, one 270 s timeout | Not measurable: no analysis returned          | 0/6 usable packets       | Keep available as an opt-in candidate, but do not claim its schema acceptance, scene quality, tokens or latency are validated by this replay. |
| `gemini-3.5-flash-lite` (bulk candidate) | Two 200s, two 503s           | 2/2 packets, 6/6 sections, 11/11 scenes valid | 2/4 usable packets       | Recommended bulk model; also the provisional primary choice for this key while 3.8 Flash is unavailable.                                      |

**Recommendation:** explicitly select `gemini-3.5-flash-lite` for bulk analysis and, if analysis is needed now, for the primary setting too. Its two successful packets averaged 15.003 seconds and 18,172 total tokens for three sections; all requested structural checks passed. This is an operational recommendation from a tiny sample, not proof of superior reasoning quality or a higher free-tier RPD allowance. The application's configured default and any saved settings are unchanged.

A direct 3.8 Flash versus Flash-Lite scene-quality comparison **could not be completed**: the default returned no scenes. The comparison above is availability/validity only; the earlier 3.5 Flash result must not be mislabeled as 3.8 Flash evidence. Retry the default after the provider recovers before making a quality-based default change.

The official [3.8 Flash model page](https://aistudio.google.com/docs/models/gemini-3.8-flash) and [3.5 Flash-Lite model page](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite) list structured-output support and 1,048,576 input / 65,536 output-token limits. Those capabilities do not guarantee availability on this key. Project quotas still need checking in AI Studio. At the task's assumed 20 RPD and this measured three-section packet size, ideal throughput is 60 sections/day (687 packets / 35 quota days for 2,061 sections); overloads and retries reduce it. This does not establish the highest-RPD free model.

No application defect was reproduced in this round, so no production code or cache version changed. The strict validator remained enabled throughout; no endpoint clamping, marker injection or heuristic substitution was used to make results pass.

## Passivki 200 workflow

The new Russian editor prompt, rolling story/glossary context, iteration scores and limitations are documented in [PROMPT_DESIGN.md](PROMPT_DESIGN.md). Defaults now follow the user's explicit Flash-Lite choice. Larger packets were measured: six sections returned structurally valid but semantically coarse results; four sections with improved instructions met the 9/10 chapter-level trial gate. A fixed-seed scene-level audit follows the full run. All provider calls, including errors, consume the persistent request ledger; SDK retries are off.

The prompt trial spent exactly 30 requests across versions 5/6/7 (7 + 14 + 9). Version 7 yielded ten valid sections after a rejected row was retried alone. Its remaining material trial error was section 13's final arena scene. The full run has an independent 150-request hard cap and resumes from disk without requesting validated sections again. `--sections 13,55 --reanalyze` explicitly invalidates only selected cached rows while preserving usage. Do not change the prompt version in a live cache directory; a mismatch is rejected.

Actual quota capacity cannot be inferred from successes or overloads. Configure lower limits with CLI flags if AI Studio specifies them; no rotation or extra key is used. Four-section ideal throughput at an assumed 500 RPD would be 2,000 sections/day, but this excludes retries, per-minute limits and outages and is not an observed guarantee.

## Passivki sections 1–200 — final measurements (2026-11-12)

Both application defaults are **gemini-3.5-flash-lite**. The first pass used four-section packets, then three after broader quality problems surfaced; corrections used singletons. The final CLI default is three, a cost compromise rather than a guarantee of semantic quality. The base prompt is `ru-editor-context-7`; eight successful correction requests also contain logged editorial observations (seven sections, with section 30 corrected once more).

| Measure                                   | Result                                                                                 |
| ----------------------------------------- | -------------------------------------------------------------------------------------- |
| Prompt iteration requests                 | 30/30 (versions 5/6/7: 7/14/9)                                                         |
| Main run + corrections                    | 129/150; first pass 93, corrections 36                                                 |
| Entire task requests                      | 159; one key, no SDK retries                                                           |
| Main provider responses                   | 101 HTTP 200 / 28 HTTP 503                                                             |
| Main elapsed time                         | 48.61 minutes including cooldowns and review                                           |
| Reported main input / output tokens       | 1,140,420 / 303,857                                                                    |
| Successful request mean / median latency  | 8.682 / 8.255 seconds                                                                  |
| Accepted / rejected returned section rows | 232 / 9, including replacements                                                        |
| Final archive validity                    | 200/200 sections, 369 scenes; exact coverage, enums, Zod and both instrumental markers |
| Demand                                    | Recomputed equal to shared contract; 32 allocated tracks                               |

No token usage was reported for 503s. Successful responses provided no quota-limit headers; overloads supplied `Retry-After: 30`. The key's exact RPM/TPM/RPD remains **unverified**, and 500 RPD remains the user's supplied ceiling.

| Successful packet size | Responses | Mean latency | Mean input tokens | Mean output tokens |
| ---------------------- | --------- | ------------ | ----------------- | ------------------ |
| 1                      | 41        | 6.237 s      | 6,480             | 1,818              |
| 2                      | 1         | 7.758 s      | 9,456             | 2,309              |
| 3                      | 38        | 9.381 s      | 13,291            | 3,382              |
| 4                      | 21        | 12.235 s     | 17,153            | 4,690              |

These mix different source sections and retry/editorial conditions. Four-section packets introduced corrupted names in 12 sections; individual re-analysis corrected all detected cases. A conservative source-grounding guard prevents unsupported names and associated summaries from propagating through rolling context.

The randomly selected 15-section source audit initially accepted **15/29 scenes (51.7%)**. Individual retries improved it to **28/37 (75.7%)**, and human editorial observations plus targeted retries yielded **39/39 acceptable scenes** in the same sample. The final score is **human-assisted correction, not a blind model accuracy estimate**. Unreviewed sections may still contain missed tone changes, invented ambience, or coarse boundaries. Keep Flash-Lite as the requested model, but use singletons and editorial review where music-fit quality matters; larger-packet efficiency did not establish unattended high-quality output.

Artifacts are in `C:/Users/Димаш/Desktop/it/pet-project/output/passivki/`; `quality-review.json` records every sampled scene and `run-log.json` records requests, usage and editorial context. No original source paragraphs or credentials are exported. Import `analysis-001-200.json` in the reader scene panel to use it without new requests.
