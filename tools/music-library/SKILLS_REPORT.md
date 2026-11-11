# Skill selection and evidence

Discovery date: 2026-11-11. Read the required local find-skills skill and checked
https://skills.sh/ before CLI searches. Searches: `python uv pytest`, `uv`, `pytest`,
`audio ffmpeg librosa`, `huggingface transformers clap`, `fastapi gemini`, `gemini-api`.

| Skill | Evidence at discovery | Application / impact |
|---|---|---|
| find-skills (existing) | vercel-labs official CLI | Found narrower official uv and Gemini guidance; no measurable runtime impact. |
| uv (installed) | astral-sh/agent-plugins; 5.5K installs, 317 GitHub stars | Local project, locked dependencies, uv run/sync; reproducible dependency resolution. No comparative speed benchmark. |
| gemini-api-dev (installed) | google-gemini/gemini-skills; 26.9K installs, 4,453 stars | Structured output with closed Pydantic enums, current documentation lookup; structured responses validated before user stopped the fixture campaign; no isolated skill-effect measurement. |
| frontend-design (existing) | anthropics/skills; 1.1M installs, 192,966 stars | Russian single-track listening desk, visible shortcuts and restrained typography; throughput not measured with human reviewers. |

pytest-coverage installed from github/awesome-copilot (13K installs, 41,043 stars),
recorded in skills-lock.json. Applied its annotated-coverage workflow to find untested
review preview/validation routes and export corruption handling. Added real preview
encoding, malformed-request, corrupted-output and duplicate-palette-slot regression checks.
Measured suite coverage increased from 67% to 71% in the coverage runs (the final small
rating validation adds two lines). This does not establish an effect on tagging accuracy.
The skill's aspirational 100% coverage was not pursued with mirror/mock-only tests:
real CLAP/CLI execution is verified by the 48-track run separately; some live Gemini responses were validated before the user stopped that campaign.
Audio search found ffmpeg-audio-processing (168 installs) and librosa-audio (18).
Not installed: low adoption and no demonstrated advantage over official filter/API docs.
CLAP search mostly returned unrelated JS, vision-training and tokenization skills;
none installed. Used official Hugging Face model card and versioned transformers docs.
FastAPI combined search returned low-adoption templates, unnecessary for this small server;
none installed. No Essentia skill or dependency: Windows backend is librosa/pyloudnorm.
No claimed skill improvement in tagging accuracy or review throughput without measurement.

Frontend application: a single listening desk with large serif track title, blue-grey
controls, Segoe UI body text, left-aligned fields and a persistent progress header.
This avoids a dashboard/card layout that slows sequential listening. No external assets.
Visual quality and review speed have no measured improvement: browser host unavailable.

Official references used:
- https://skills.sh/ (leaderboard)
- https://skills.sh/astral-sh/agent-plugins/uv
- https://skills.sh/google-gemini/gemini-skills/gemini-api-dev
- https://skills.sh/github/awesome-copilot/pytest-coverage
- https://huggingface.co/laion/clap-htsat-unfused
- https://github.com/huggingface/transformers/blob/v4.57.3/docs/source/en/model_doc/clap.md
- https://aistudio.google.com/docs/structured-output.md

The Gemini skill led to upgrading google-genai to 2.30.1 and its compatible Pydantic
2.12.5 pin, and initially using the documented interactions structured-output API. During revision,
the adapter moved to generate_content with response_json_schema, explicit timeout and
a durable request budget after an interactions call stalled. Live outputs validate against
the closed enums. The user stopped accuracy work on the unsuitable fixture collection;
no revision accuracy benchmark is published. The configured default is now
gemini-3.5-flash-lite, per user instruction; that default was not called on this set.
The skill did not demonstrably improve tagging accuracy: no measurable impact is claimed.
The revision reused these installed skills and added no new skill dependencies.
