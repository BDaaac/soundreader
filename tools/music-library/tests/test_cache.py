from pathlib import Path
from typing import Any

import pytest

from soundlib.db import Store
from soundlib.tagging import tag_library


def test_cached_layers_and_review_preservation(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    calls = []

    def fake_features(path: Path) -> dict[str, Any]:
        calls.append(path)
        return {"tags": {"intensity": 3, "vocals": False}, "confidence": 0.4}

    monkeypatch.setattr("soundlib.tagging.features", fake_features)
    store = Store(tmp_path)
    store.save(
        {
            "id": "t1",
            "hash": "abc",
            "kind": "bgm",
            "title": "x",
            "source_path": "private/folder/audio.wav",
            "reviewed": True,
            "rating": 1,
            "tags": {"cue": "romance", "intensity": 2, "setting": "neutral", "vocals": False},
        }
    )
    normal = tag_library(store, use_clap=False)
    blind = tag_library(store, blind=True, use_clap=False)
    assert len(calls) == 1
    assert normal["errors"] == blind["errors"] == []
    track = store.get("t1")
    assert track["tags"]["cue"] == "romance"
    assert track["rating"] == 1
    assert set(track["proposals"]) == {"normal", "blind"}
    assert normal["skipped"][1]["reason"] == "GEMINI_API_KEY absent"
    store.close()


def test_failed_layer_is_retried(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    calls = []

    def broken(path: Path) -> None:
        calls.append(path)
        raise ValueError("private diagnostic must not escape into the report")

    monkeypatch.setattr("soundlib.tagging.features", broken)
    store = Store(tmp_path)
    store.save(
        {
            "id": "t1",
            "hash": "abc",
            "kind": "bgm",
            "source_path": "a",
            "reviewed": False,
            "rating": 0,
        }
    )
    first = tag_library(store, use_clap=False)
    second = tag_library(store, use_clap=False)
    assert len(calls) == 2
    assert (
        first["errors"]
        == second["errors"]
        == [{"id": "t1", "layer": "features", "reason": "ValueError"}]
    )
    store.close()
