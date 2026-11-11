import json
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
from jsonschema import Draft202012Validator

from soundlib.db import Store
from soundlib.export import export_library, write_schemas
from soundlib.ingest import ingest
from soundlib.models import MusicLibrary, MusicTags
from soundlib.process import process_library
from soundlib.review import review_track


def test_closed_enums_and_schemas(tmp_path: Path) -> None:
    with pytest.raises(ValueError):
        MusicTags.model_validate(dict(cue="invented", intensity=1, setting="neutral", vocals=False))
    write_schemas(tmp_path)
    schema = json.loads((tmp_path / "library.schema.json").read_text())
    Draft202012Validator.check_schema(schema)
    assert schema == {"$schema": "https://json-schema.org/draft/2020-12/schema",
                      **MusicLibrary.model_json_schema()}


def test_real_ffmpeg_approved_export(tmp_path: Path) -> None:
    source = tmp_path / "source"
    source.mkdir()
    sr = 24000
    t = np.arange(sr * 6) / sr
    # A synthetic chord with silent endpoints exercises trim/fade/normalization/encode.
    y = .08 * (np.sin(2 * np.pi * 220 * t) + np.sin(2 * np.pi * 330 * t))
    sf.write(source / "test.wav", np.concatenate([np.zeros(sr), y, np.zeros(sr)]), sr)
    store = Store(tmp_path / "state")
    ingest(store, source)
    track = store.tracks()[0]
    assert export_library(store, tmp_path / "empty")["bgm"] == 0
    tags = dict(cue="slice_of_life", intensity=1, setting="neutral", vocals=False)
    review_track(store, track["id"], 1, tags, simulated=True)
    with pytest.raises(ValueError, match="processed first"):
        export_library(store, tmp_path / "out")
    result = process_library(store)
    assert result["processed"] == 1, result
    assert process_library(store)["cached"] == 1
    assert export_library(store, tmp_path / "out")["bgm"] == 1
    library = json.loads((tmp_path / "out/library.json").read_text())
    MusicLibrary.model_validate(library)
    assert abs(library[0]["loudness_lufs"] + 21) < 1
    assert .9 <= library[0]["intro_skip"] <= 1.1
    assert (tmp_path / "out" / library[0]["path"]).exists()
    assert export_library(store, tmp_path / "out")["bgm"] == 1
    review_track(store, track["id"], -1)
    assert export_library(store, tmp_path / "out")["bgm"] == 0
    store.close()
