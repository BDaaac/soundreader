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
