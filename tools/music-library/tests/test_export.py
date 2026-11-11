import json
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient
from jsonschema import Draft202012Validator

from soundlib.db import Store
from soundlib.export import export_library, write_schemas
from soundlib.ingest import ingest, probe
from soundlib.models import AmbientLibrary, MusicLibrary, MusicTags
from soundlib.process import process_library
from soundlib.review import create_app, review_track


def test_closed_enums_and_schemas(tmp_path: Path) -> None:
    with pytest.raises(ValueError):
        MusicTags.model_validate(dict(cue="invented", intensity=1, setting="neutral", vocals=False))
    write_schemas(tmp_path)
    schema = json.loads((tmp_path / "library.schema.json").read_text())
    Draft202012Validator.check_schema(schema)
    assert schema == {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        **MusicLibrary.model_json_schema(),
    }


@pytest.mark.parametrize("kind", ["bgm", "ambient"])
def test_real_ffmpeg_approved_export(tmp_path: Path, kind: str) -> None:
    source = tmp_path / "source"
    source.mkdir()
    sr = 24000
    t = np.arange(sr * 6) / sr
    # A synthetic chord with silent endpoints exercises trim/fade/normalization/encode.
    y = 0.08 * (np.sin(2 * np.pi * 220 * t) + np.sin(2 * np.pi * 330 * t))
    sf.write(source / "test.wav", np.concatenate([np.zeros(sr), y, np.zeros(sr)]), sr)
    store = Store(tmp_path / "state")
    ingest(store, source, kind)
    track = store.tracks()[0]
    preview = TestClient(create_app(store.root), base_url="http://127.0.0.1").get(
        "/audio/" + track["id"]
    )
    assert preview.status_code == 200
    preview_file = tmp_path / "preview.opus"
    preview_file.write_bytes(preview.content)
    assert float(probe(preview_file)["duration"]) == pytest.approx(8, abs=0.1)
    assert export_library(store, tmp_path / "empty")["bgm"] == 0
    tags = (
        dict(cue="slice_of_life", intensity=1, setting="neutral", vocals=False)
        if kind == "bgm"
        else dict(ambient="rain")
    )
    review_track(store, track["id"], 1, tags, simulated=True)
    with pytest.raises(ValueError, match="processed first"):
        export_library(store, tmp_path / "out")
    result = process_library(store, workers=2 if kind == "ambient" else 1)
    assert result["processed"] == 1, result
    assert process_library(store)["cached"] == 1
    assert export_library(store, tmp_path / "out")[kind] == 1
    processed_path = Path(store.get(track["id"])["processed"]["path"])
    original_bytes = processed_path.read_bytes()
    processed_path.write_bytes(b"corrupt cache")
    with pytest.raises(ValueError, match="changed"):
        export_library(store, tmp_path / "out")
    processed_path.write_bytes(original_bytes)
    name = "library" if kind == "bgm" else "ambient"
    library = json.loads((tmp_path / f"out/{name}.json").read_text())
    model = MusicLibrary if kind == "bgm" else AmbientLibrary
    model.model_validate(library)
    target = -21 if kind == "bgm" else -30
    assert abs(library[0]["loudness_lufs"] - target) < 1
    if kind == "bgm":
        assert library[0]["intro_skip"] == 0
        assert 0.9 <= store.get(track["id"])["processed"]["source_trim_start"] <= 1.1
    assert (tmp_path / "out" / library[0]["path"]).exists()
    assert export_library(store, tmp_path / "out")[kind] == 1
    review_track(store, track["id"], -1)
    assert export_library(store, tmp_path / "out")[kind] == 0
    store.close()
