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

HTTP 400/401/403/404 persists a configuration pause and refunds that request's local reservation; timers and reloads cannot retry the same configuration. Correcting the key/model/batch budget permits retry. 429 and transport errors retain reservations and back off; SDK RetryInfo delays are respected. Invalid model output is never cached as final: after two failures it waits a day, or the reader can choose “Проанализировать заново”. The neutral display while waiting is transient and excluded from music demand. Prompt version 3 isolates earlier poisoned caches.

No live validation was possible in this worktree: neither API-key environment variable nor `.env` / `.env.local` exists. Unit and browser provider responses are mocked; they verify request packing, wire schema and cache behavior, not model quality.
