## Shared music contract (source of truth — both Codex workers implement exactly this)

Design principle (user decision): do NOT pick a unique track per chapter. Build a reusable
palette of 25–40 tracks per novel from a shared library of 200–400 tracks; repetition creates
leitmotifs, like visual novels. Sound = BGM layer + separate ambient layer.

### Fixed taxonomy (enums are closed; the LLM must not invent values)
- `cue`: slice_of_life | comedy | mystery | tension | battle | epic | sorrow | romance | awe |
  dread | triumph | aftermath | travel
- `intensity`: 1 | 2 | 3
- `setting`: eastern_fantasy | western_fantasy | modern | scifi | neutral
  (critical: cultivation/xianxia needs guqin/erhu, not a western orchestra)
- `ambient`: rain | storm | wind | forest | river | sea | cave | night_insects | campfire |
  tavern | crowd | city | market | temple | battlefield_distant | none

### library.json (array of tracks)
```json
{"id":"t0142","path":"bgm/t0142.opus","title":"...","album":"...","artist":"...",
 "source":"user-supplied","license":"personal-use|cc-by|cc0|...","attribution":null,
 "cue":"tension","intensity":2,"setting":"eastern_fantasy","bpm":92,"vocals":false,
 "mode":"minor","loudness_lufs":-21.0,"duration":214,"loop":[18,196],"loop_confidence":0.96,"intro_skip":0,
 "rating":1,"reviewed":true,"tag_confidence":0.83,"tag_sources":["llm","clap","features"]}
```
`path` is relative to the library root folder. `rating`: -1 rejected, 0 unrated, 1 approved.
Only `reviewed:true && rating>=0` tracks are eligible for playback.
`intro_skip` is seconds the PLAYER must skip in the exported file, never seconds already
trimmed from the source. Export 0 after silence trimming unless a real non-silent intro
remains in the exported audio. Source trim measurements are tool-internal only.
`loop` is either `[start_seconds,end_seconds]` in exported-file coordinates, or `null`.
Use a non-null loop only for a detected candidate with `loop_confidence >= 0.94` (0–1).
`null` means play once to the end, then select the next track; it does not mean whole-file
looping. Loop regions must exclude baked fade-in and fade-out. These rules apply to BGM
and ambient. The confidence is similarity evidence, not a guarantee of a seamless loop.
`tag_confidence` is an uncalibrated model score; a real human edit sets it to 1 as a
review assertion, not as model probability. `tag_sources` lists only layers agreeing
with at least one final field; full dissenting evidence stays in the working database.
Loudness reference levels are separate: BGM −21 LUFS and ambient −30 LUFS. A player
that compensates track loudness must use the matching layer's reference before applying
user/scene gain; it must not raise ambient to the BGM reference. `loudness_lufs` is the
measured exported value, which may be lower to preserve the −2 dBTP peak ceiling.

### ambient.json (array)
```json
{"id":"a007","path":"ambient/a007.opus","ambient":"rain","loudness_lufs":-30.0,
 "duration":600,"loop":null,"loop_confidence":0,"reviewed":true,"rating":1}
```

### Library folder layout
`<root>/library.json`, `<root>/ambient.json`, `<root>/bgm/*.opus`, `<root>/ambient/*.opus`,
`<root>/embeddings/` (tool-internal). Audio is never committed to git.

### demand.json (exported by the app from a book's analyses; consumed by the library tool)
```json
{"bookId":"...","title":"...","scenes":412,"chapters":120,
 "cue":{"slice_of_life":0.35,"tension":0.2,...},"intensity":{"1":0.5,"2":0.35,"3":0.15},
 "setting":{"eastern_fantasy":0.95,"neutral":0.05},
 "cue_by_setting":{"eastern_fantasy":{"battle":0.15,...}},
 "ambient":{"forest":0.2,...},
 "leitmotif_candidates":[{"kind":"character","name":"...","chapters":87},
                         {"kind":"location","name":"...","chapters":40}],
 "suggested_palette":{"slots":[{"cue":"battle","setting":"eastern_fantasy","intensity":3,"count":3}]}}
```
`suggested_palette` sizes 25–40 slots proportionally to demand (minimum 1 per cue that occurs ≥2%).
Never include book text, only names of recurring characters/locations and counts.
