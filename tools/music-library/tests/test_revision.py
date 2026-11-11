import sys
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import soundfile as sf

from soundlib.db import Store
from soundlib.ingest import ingest
from soundlib.process import process_library
from soundlib.review import review_track
from soundlib.tagging import llm_metadata, tag_library


def fixture_track() -> dict[str, Any]:
    return {
        "id": "t1",
        "hash": "abc",
        "kind": "bgm",
        "source_path": "a",
        "reviewed": False,
        "rating": 0,
        "tags": {"cue": "battle", "intensity": 3, "setting": "neutral", "vocals": False},
    }


def test_review_during_tag_survives(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    store = Store(tmp_path)
    store.save(fixture_track())

    def features(_: Path) -> dict[str, Any]:
        other = Store(tmp_path)
        review_track(
            other,
            "t1",
            1,
            {"cue": "romance", "intensity": 1, "setting": "eastern_fantasy", "vocals": False},
        )
        other.close()
        return {"tags": {"intensity": 3}, "confidence": 0.5}

    monkeypatch.setattr("soundlib.tagging.features", features)
    tag_library(store, use_clap=False)
    assert store.get("t1")["rating"] == 1
    assert store.get("t1")["tags"]["cue"] == "romance"
    stale = fixture_track()
    store.update(stale["id"], lambda row: row.update(processed={"test": True}))
    assert store.get("t1")["tags"]["cue"] == "romance"
    store.close()


def test_clap_failure_keeps_good_proposals(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    store = Store(tmp_path)
    track = fixture_track()
    track["proposal"] = {"tags": track["tags"], "confidence": 0.8}
    store.save(track)

    def fail(_: Path) -> None:
        raise OSError("Model absent from local cache")

    monkeypatch.setattr("soundlib.clap.Clap", fail)
    result = tag_library(store)
    assert result["errors"][0]["layer"] == "clap"
    assert "HF_HUB_OFFLINE" in result["errors"][0]["action"]
    assert store.get("t1") == track
    store.close()


def test_filename_leak_and_supersession(tmp_path: Path) -> None:
    source = tmp_path / "source"
    source.mkdir()
    path = source / "05_Battle_Secret.wav"
    sf.write(path, np.zeros(8000), 8000)
    store = Store(tmp_path / "db")
    ingest(store, source)
    old = store.tracks()[0]
    assert old["title"] == "Battle Secret"
    assert old["title_source"] == "filename"
    assert llm_metadata(old, True)["title"] == ""
    sf.write(path, np.ones(8000) * 0.1, 8000)
    ingest(store, source)
    assert len(store.tracks()) == 1
    assert store.get(old["id"])["superseded_by"] == store.tracks()[0]["id"]
    assert not store.tracks()[0]["reviewed"]
    store.close()


def test_request_cap_is_durable(tmp_path: Path) -> None:
    store = Store(tmp_path)
    assert store.reserve_request(limit=1) == 1
    store.close()
    other = Store(tmp_path)
    with pytest.raises(ValueError, match="budget"):
        other.reserve_request(limit=1)
    assert other.cached("gemini_requests") == 1
    other.close()


def test_dynamic_fallback_enforces_encoded_peak(tmp_path: Path) -> None:
    source = tmp_path / "source"
    source.mkdir()
    sr = 24000
    y = 0.004 * np.sin(2 * np.pi * 440 * np.arange(sr * 10) / sr)
    for i in range(2, 8):
        y[i * sr : i * sr + 20] = 0.95
    sf.write(source / "high_crest.wav", y, sr)
    store = Store(tmp_path / "state")
    ingest(store, source)
    track = store.tracks()[0]
    review_track(store, track["id"], 1, fixture_track()["tags"])
    result = process_library(store)
    assert result["errors"] == []
    processed = store.get(track["id"])["processed"]
    assert processed["true_peak_dbtp"] <= -2
    assert processed["pass2_normalization_type"] == "dynamic"
    assert processed["normalization_type"] == "linear_peak_limited"
    assert processed["loudness_lufs"] < -21
    assert processed["intro_skip"] == 0
    store.close()


def test_cli_layer_failure_exits_nonzero(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from soundlib.cli import main

    store = Store(tmp_path)
    store.save(fixture_track())
    store.close()

    def fail(_: Path) -> None:
        raise OSError("missing model")

    monkeypatch.setattr("soundlib.clap.Clap", fail)
    monkeypatch.setattr(sys, "argv", ["soundlib", "--workdir", str(tmp_path), "tag"])
    with pytest.raises(SystemExit) as result:
        main()
    assert result.value.code == 1


def test_cluster_metrics_downweight_duplicates() -> None:
    from soundlib.evaluate import metrics

    result = metrics(
        ["battle"] * 5 + ["comedy"], ["battle"] * 6, ["battle", "comedy"], [0] * 5 + [1]
    )
    assert result["accuracy"] == pytest.approx(5 / 6)
    assert result["cluster_macro_accuracy"] == 0.5
    assert result["predicted_clusters"] == 2


def test_stdout_utf8_with_cjk_title(tmp_path: Path) -> None:
    import os
    import subprocess

    store = Store(tmp_path)
    track = fixture_track()
    track["title"] = "古筝 夜曲"
    store.save(track)
    store.close()
    env = {**os.environ, "PYTHONIOENCODING": "cp1251"}
    result = subprocess.run(
        [sys.executable, "-m", "soundlib.cli", "--workdir", str(tmp_path), "rate", "t1", "1"],
        capture_output=True,
        env=env,
        check=True,
    )
    assert "古筝 夜曲" in result.stdout.decode("utf-8")
