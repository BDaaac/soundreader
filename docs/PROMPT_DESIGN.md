# Prompt design and Passivki evaluation

## Translator evidence (read-only)

Studied `gemini_translator/core/worker_helpers/prompt_builder.py`, `config/internal_prompts.json`, `config/consistency_prompts.json`, `docs/user-guide/13-prompt-benchmark.md`, and the `output/three_prompts_flash_lite_*benchmark.json` reports in the translator project. No translator settings/key file was accessed.

Adopted separate Russian role/instructions, explicitly untrusted source data, a bounded previous-story reference, a normalized entity glossary, strict JSON output, and concrete examples. The glossary is reference-only: entities must actually occur in the current section. Previous six summaries (maximum 5,000 characters) and up to 100 recurring entities carry forward; future sections never enter context. Classification uses meaning, not isolated keywords. A silent boundary check precedes musical tagging; reasoning is not exported.

The translator reports concern **gemini-3.1-flash-lite**, not our 3.5 model. They are design evidence, not a direct benchmark prediction: one real-EPUB run scored legacy 95 versus short 90 (21.906 versus 18.802 seconds); another chapter scored basic 90 versus legacy/short 75, with 2 versus 8/10 lost paragraphs. Other trials had filtering failures. The supposedly short variant also used more input tokens. These mixed results justify measuring schema and semantics separately rather than assuming a longer instruction is better.

## Current implementation

`src/analysis/prompt.ts` is the authoritative Russian prompt. `PROMPT_VERSION` in the analyzer versions disk/browser caches. The closed music contract remains unchanged. Provider JSON Schema removes nested numeric/length bounds that previously caused constraint-state HTTP 400 errors; local Zod plus exact contiguous paragraph coverage remains mandatory. Metadata uses zero-based inclusive ranges; the input supplies explicit indices, paragraph count, last paragraph and word count.

The prompt distinguishes comedy from threat, pre-battle preparation from aftermath, grief from quiet daily life, and cultivation from combat. It asks for separate scenes at changes in place/time/emotion, Chinese instrumental timbres, explicit vocals/lyrics exclusions and evidence-based ambient sound. Model metadata alone does not prove subjective correctness.

## Trial protocol and results

Selected sections 5–10, 13, 19, 55 and 138: cultivation, comic tournament combat, lottery, grief, mystery and magical obstacles. Read their source text before scoring. A section passes only if its scene cues/intensity/setting/ambient have no material error; minor defensible boundary differences are accepted. In particular, crowd cannot persist after returning home, a quiet lake is not a flowing river, and bereavement is not ordinary slice of life.

| Iteration           | Packet size                 | Requests | Structurally valid sections | Semantic result                                  |
| ------------------- | --------------------------- | -------- | --------------------------- | ------------------------------------------------ |
| ru-editor-context-5 | 6                           | 7        | 8 of 8 returned             | 2/8 acceptable; trial stopped before remaining 2 |
| ru-editor-context-6 | 4, failed rows individually | 14       | 10/10 after retry           | 6/10 acceptable                                  |
| ru-editor-context-7 | 4, failed rows individually | 9        | 10/10 after retry           | 9/10 acceptable                                  |

Version 5 merged location/tone changes, treated a lottery chapter entirely as mystery, missed grief at the lake and used aftermath before a fight. Instrumentation was appropriate, but this did not meet the 9/10 gate. Version 6 adds explicit distinctions and boundary rules. Temporary provider 503 responses count against the trial budget; no claim of 500 RPD is made from missing quota headers.

## Reproducible CLI

```sh
npm run analyze:book -- --book /path/Passivki.epub --from 1 --to 200 --out /path/output/passivki --budget 150
```

Credentials are loaded from ignored `.env.local`; no key appears in output. Run with the same directory to resume. A single-writer lock, atomic state saves and reservation before network dispatch protect the hard request count. Valid sections are cached independently; invalid sections retry alone, provider outages back off model-wide, and daily quota pauses persist. `--sections`, `--packet-size`, `--token-budget`, `--rpm`, `--rpd`, and `--tpm` support controlled trials. The configured 500 RPD is a user-supplied ceiling, not independently established key capacity.

The exported archive includes generated analysis only, never source paragraphs. Import it through the reader scene panel; the book/chapter hashes and every section are validated before a transaction writes anything. Import disables automatic analysis and selects the archive model, allowing offline reuse without provider calls.

### Final trial judgment (30 requests total)

Version 7: sections 5, 6, 7, 8, 9, 10, 19, 55 and 138 pass the chapter-level musical-fit rubric; section 13 fails because its last arena segment loses crowd and pre-fight tension. This is **not** a claim that every boundary/tag is ideal: 7/8 remain coarse battle scenes, 6 omits the opening weather, 9 uses a fairly energetic private triumph, 19 has moderately intense quiet sorrow, and 55 merges the last comic exchange with a mystery cliffhanger. These were judged minor at chapter level; the later scene-level random audit uses a stricter denominator. Version 6's material failures were the exaggerated comic battle, the final arena segment of 13, lost discovery mood in 55, and missing waterfall ambient in 138. Version 7 corrects three of these.

The final selection achieves 100% accepted-section structural validity **after** retries, not 100% first-pass validity: one row in the four-section packet was rejected and re-requested alone. No source text is included in the reports. The four-section packet is retained for the full run as a measured compromise; six-section version 5 output was too coarse. If the later random sample reveals systematic issues, targeted `--sections ... --reanalyze` reruns retain the same request ledger and hard cap.

### Full-run correction: context grounding and smaller packets

The full-run audit exposed corrupted Russian entity names in sections 13–20 and 81–84 despite valid JSON. This is a material limitation of the four-section strategy not revealed by the ten-section trial. The runner was paused during provider cooldown, with its request ledger preserved. A conservative source-word/stem check now excludes unsupported names from rolling context and omits summaries when their entity list contains unsupported names; it does not silently rewrite stored analyses or assert entity identity. Legitimate aliases/inflections can be omitted from context by this conservative guard. A regression test proves invented names cannot propagate, while supported names and clean summaries remain.

The remaining run uses **three-section packets**, also now the CLI default. Larger-than-three packets were tried and rejected on broader quality evidence. Corrupted sections were explicitly rerun individually, alongside failed sampled sections, within the original 150-request ceiling. Source references and glossary carry-over remain bounded and forward-only. The prompt text/version itself remains v7; this change guards reference construction, and all rerun events retain section-level provenance in the persistent request ledger.

### Recorded trial cost

| Version | HTTP 200 responses | Accepted / rejected returned section rows | Mean successful request latency | Input tokens | Output tokens |
| ------- | ------------------ | ----------------------------------------- | ------------------------------- | ------------ | ------------- |
| v5      | 3                  | 8 / 0                                     | 14.170 s                        | 38,876       | 17,873        |
| v6      | 8                  | 10 / 2                                    | 8.716 s                         | 70,031       | 19,783        |
| v7      | 7                  | 10 / 1                                    | 7.800 s                         | 64,767       | 17,857        |

Token totals are provider-reported on successful responses only; overloads expose no token usage. Latencies average mixed packet sizes and singleton retries, so they are not an apples-to-apples speed ranking. Trial v7 first-return row validity was 10/11 (90.9%); its accepted cache was 10/10 after retry. The later full-book audit revealed errors the small trial missed; chapter-level trial scores must not be generalized to the whole book.

### Editorial correction, not a new blind benchmark

The fixed-seed full-run sample was substantially worse than the small trial. Initial assessment: 15/29 scenes acceptable (51.7%); a provisional objection to missing fire ambience in section 98 was withdrawn because the closed contract has `campfire`, not a burning-building ambience, so `none` is defensible. Individual retries improved the same sample to 28/37 scenes (75.7%). Counts differ because segmentation changed. The first correction pass also replaced all 12 affected section results with garbled names (sections 13-20 and 81-84; two four-section source packets plus propagation).

Seven persistently problematic sampled sections receive explicit editorial observations through `--review-notes <JSON-file>` with `--reanalyze`. The file maps one-based section numbers to short factual observations, maximum 2,000 characters each. These become a separate `editorialReview` field beside source paragraphs, never substitutions for source text; the request ledger records the exact observations. The base prompt remains v7. Regression tests verify both transport and log provenance. No tags or prose are silently rewritten to make model output pass.

Any final score after this step is **human-assisted in-sample correction**, not an independent generalization estimate. Untouched sections have structural validation, not a claim of equivalent semantic accuracy. The larger-packet trials did not support unattended high-quality analysis; three-section packets reduce request cost, while singleton analysis plus human review is the safer quality workflow.

### Final delivered audit

The final archive has 200 sections and 369 schema-valid scenes. The same 15 sampled sections now contain **39/39 acceptable scenes** after human-assisted correction. This is not a fresh blind test: all source observations and affected requests are logged. The raw 51.7% scene-level score and the intermediate 75.7% score remain visible in the report. Eight successful editorial-feedback requests were used (seven distinct sections, section 30 twice). All 12 garbled-name cases were re-requested, and a final whole-source name-word scan found no candidates; this scan is not proof that every entity is correctly identified.

All seven checks pass on the implementation (97 unit tests, seven development browser tests, one production offline browser test, lint, typecheck, build and formatting). The coordinator's packet-local scene-ID finding was fixed deterministically in export and tested: section 12 now uses `section_12_scene_0`, regardless of its position in a provider packet. No extra API requests were needed for ID normalization.
