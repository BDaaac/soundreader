# Skill selection and evidence

Discovery date: 2026-11-11. Read the required local find-skills skill and checked
https://skills.sh/ before CLI searches. Searches: `python uv pytest`, `uv`, `pytest`,
`audio ffmpeg librosa`, `huggingface transformers clap`, `fastapi gemini`, `gemini-api`.

| Skill | Evidence at discovery | Application / impact |
|---|---|---|
| find-skills (existing) | vercel-labs official CLI | Found narrower official uv and Gemini guidance; no measurable runtime impact. |
| uv (installed) | astral-sh/agent-plugins; 5.5K installs, 317 GitHub stars | Local project, locked dependencies, uv run/sync; reproducible dependency resolution. No comparative speed benchmark. |
| gemini-api-dev (installed) | google-gemini/gemini-skills; 26.9K installs, 4,453 stars | Structured output with closed Pydantic enums, current documentation lookup; live accuracy impact unmeasured because API key absent. |
| frontend-design (existing) | anthropics/skills; 1.1M installs, 192,966 stars | Russian single-track listening desk, visible shortcuts and restrained typography; throughput not measured with human reviewers. |

Pytest candidate: github/awesome-copilot@pytest-coverage (13K installs, 41,043 stars).
Installation result and actual use recorded below once finished.
Audio search found ffmpeg-audio-processing (168 installs) and librosa-audio (18).
Not installed: low adoption and no demonstrated advantage over official filter/API docs.
CLAP search mostly returned unrelated JS, vision-training and tokenization skills;
none installed. Used official Hugging Face model card and versioned transformers docs.
FastAPI combined search returned low-adoption templates, unnecessary for this small server;
none installed. No Essentia skill or dependency: Windows backend is librosa/pyloudnorm.
No claimed skill improvement in tagging accuracy or review throughput without measurement.
