"""Behavioural regressions for the independent re-review's surviving mutants."""

import json
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Event
from typing import Any

import numpy as np
import pytest

from soundlib.db import Store, digest
from soundlib.export import export_library
from soundlib.models import Playback
from soundlib.process import _process_track, process_library
from soundlib.review import review_track
from soundlib.tagging import tag_library


def track(identifier: str = "t1") -> dict[str, Any]:
    return dict(
        id=identifier,
        hash=identifier,
        kind="bgm",
        source_path=identifier,
        reviewed=True,
        rating=1,
        tags=dict(cue="battle", intensity=3, setting="neutral", vocals=False),
    )


@pytest.mark.parametrize("rating", [1, -1])
def test_review_during_processing_is_preserved(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, rating: int
) -> None:
    store = Store(tmp_path)
    store.insert(track())
    started, resume = Event(), Event()

    def encode(*args: Any) -> dict[str, Any]:
        started.set()
        assert resume.wait(10)
        return {"id": "t1", "processed": {"test_output": True}}

    def process() -> dict[str, Any]:
        worker = Store(tmp_path)
        try:
            return process_library(worker)
        finally:
            worker.close()

    monkeypatch.setattr("soundlib.process._process_track", encode)
    with ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(process)
        try:
            assert started.wait(10)
            edited = {**track()["tags"], "cue": "romance"}
            review_track(store, "t1", rating, edited)
        finally:
            resume.set()
        result = future.result(timeout=10)
    saved = store.get("t1")
    assert saved["rating"] == rating and saved["tags"] == edited
    assert ("processed" in saved) == (rating == 1)
    assert result["processed"] == int(rating == 1)
    store.close()


def test_clap_init_failure_does_not_run_any_track(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    store = Store(tmp_path)
    original = track()
    store.insert(original)
    calls = []

    def fail(_: Path) -> None:
        raise OSError("missing cached model")

    def features(_: Path) -> dict[str, Any]:
        calls.append("features")
        return {"tags": {"intensity": 1}, "confidence": 0.5}

    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr("soundlib.clap.Clap", fail)
    monkeypatch.setattr("soundlib.tagging.features", features)
    result = tag_library(store)
    assert result["tracks"] == 0 and calls == []
    assert result["errors"][0]["layer"] == "clap"
    assert store.get("t1") == original
    store.close()


@pytest.mark.parametrize("layer", ["features", "clap"])
def test_decode_error_skips_track_but_cli_fails_at_end(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str], layer: str
) -> None:
    from soundlib.cli import main

    store = Store(tmp_path)
    bad = track()
    bad["proposal"] = {"tags": bad["tags"], "confidence": 0.8}
    store.insert(bad)
    store.insert(track("t2"))
    store.close()
    seen = []
    proposal = {"tags": {"intensity": 1}, "confidence": 0.5}

    def features(path: Path) -> dict[str, Any]:
        seen.append(str(path))
        if layer == "features" and str(path) == "t1":
            raise ValueError("undecodable file")
        return proposal

    class Clap:
        def __init__(self, _: Path):
            pass

        def propose(self, item: dict[str, Any]) -> dict[str, Any]:
            if layer == "clap" and item["id"] == "t1":
                raise ValueError("undecodable file")
            return {"tags": {"cue": "comedy"}, "confidence": 0.5}

    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr("soundlib.tagging.features", features)
    monkeypatch.setattr("soundlib.clap.Clap", Clap)
    monkeypatch.setattr(sys, "argv", ["soundlib", "--workdir", str(tmp_path), "tag"])
    with pytest.raises(SystemExit) as error:
        main()
    assert error.value.code == 1
    output = capsys.readouterr().out
    result = json.loads(output[output.index("{") :])
    assert result["tracks"] == 1 and result["failed_tracks"] == 1
    assert result["errors"][0]["id"] == "t1" and result["errors"][0]["layer"] == layer
    assert seen == ["t1", "t2"]
    store = Store(tmp_path)
    assert store.get("t1") == bad
    assert "normal" in store.get("t2")["proposals"]
    store.close()


def test_llm_failure_still_stops_spending_requests(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    store = Store(tmp_path)
    first = track()
    store.insert(first)
    store.insert(track("t2"))
    seen = []

    def features(path: Path) -> dict[str, Any]:
        seen.append(str(path))
        return {"tags": {"intensity": 1}, "confidence": 0.5}

    def fail(*args: Any) -> None:
        raise RuntimeError("provider unavailable")

    monkeypatch.setenv("GEMINI_API_KEY", "unit-test-no-network")
    monkeypatch.setattr("soundlib.tagging.features", features)
    monkeypatch.setattr("soundlib.tagging.llm_proposal", fail)
    result = tag_library(store, use_clap=False)
    assert result["tracks"] == 0 and seen == ["t1"]
    assert result["errors"][0]["layer"] == "llm"
    assert store.cached("gemini_requests") == 1
    assert store.get("t1") == first
    store.close()


@pytest.mark.parametrize("confidence,valid", [(0.5, False), (0.939, False), (0.94, True)])
def test_loop_confidence_floor(confidence: float, valid: bool) -> None:
    data = dict(
        id="t1",
        path="bgm/t1.opus",
        loudness_lufs=-21,
        duration=20,
        loop=[3, 10],
        loop_confidence=confidence,
        reviewed=True,
        rating=1,
    )
    if valid:
        assert Playback.model_validate(data).loop == (3, 10)
    else:
        with pytest.raises(ValueError, match="confidence"):
            Playback.model_validate(data)


@pytest.mark.parametrize("peaks,success", [([-1.1, -2.4], True), ([-1.1] * 4, False)])
def test_encoded_peak_remeasurement_and_fade_guard(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, peaks: list[float], success: bool
) -> None:
    source = tmp_path / "source.wav"
    source.write_bytes(b"fixture source")
    item = {**track(), "hash": digest(source), "source_path": str(source)}
    encodes = []
    observed = iter(peaks)
    measurements = []
    stats = dict(
        input_i="-21",
        input_tp="-3",
        input_lra="1",
        input_thresh="-31",
        target_offset="0",
        normalization_type="linear",
    )

    def run(command: list[str]) -> str:
        if command[-1] != "-":
            encodes.append(command[command.index("-af") + 1])
            Path(command[-1]).write_bytes(b"encoded opus")
            return json.dumps(stats)
        if command[command.index("-i") + 1] != str(source):
            peak = next(observed)
            measurements.append(peak)
            return json.dumps({**stats, "input_tp": str(peak)})
        return json.dumps(stats)

    monkeypatch.setattr("soundlib.process.run", run)
    monkeypatch.setattr("soundlib.process.decode", lambda _: np.ones(20 * 22050))
    monkeypatch.setattr("soundlib.process.trim_bounds", lambda *args: (0.0, 20.0))
    monkeypatch.setattr("soundlib.process.probe", lambda _: {"duration": 20})
    # Simulate a future detector regression; process must reject a loop through its fades.
    monkeypatch.setattr("soundlib.process.loop_points", lambda *args, **kwargs: ([0.0, 19.0], 0.99))
    result = _process_track(tmp_path, item, -21, 2.5)
    assert measurements == peaks
    assert len(encodes) == (2 if success else 4)
    assert "volume=-1.200000dB" in encodes[1]
    if success:
        assert result["processed"]["true_peak_dbtp"] == -2.4
        assert result["processed"]["loop"] is None
        assert result["processed"]["loop_confidence"] == 0
    else:
        assert "exceeds -2" in result["error"]
        assert not list((tmp_path / "processed").glob("*.opus"))


def export_fixture(store: Store) -> dict[str, Any]:
    path = store.root / "sample.opus"
    path.write_bytes(b"exported fixture")
    item = {
        **track(),
        "title": "fixture",
        "album": "",
        "artist": "",
        "source": "user",
        "license": "personal",
        "attribution": None,
        "processed": dict(
            version="process-v2",
            path=str(path),
            output_hash=digest(path),
            true_peak_dbtp=-2,
            duration=20,
            loop=None,
            loop_confidence=0,
            loudness_lufs=-21,
            intro_skip=0,
        ),
    }
    store.insert(item)
    return item


def test_export_rejects_over_ceiling_before_writing(tmp_path: Path) -> None:
    store = Store(tmp_path / "db")
    export_fixture(store)
    store.update("t1", lambda row: row["processed"].update(true_peak_dbtp=-1.99))
    with pytest.raises(ValueError, match="true peak"):
        export_library(store, tmp_path / "out")
    assert not (tmp_path / "out").exists()
    store.close()


def test_export_human_edit_confidence_and_matching_sources(tmp_path: Path) -> None:
    store = Store(tmp_path / "db")
    item = export_fixture(store)
    tags = item["tags"]
    opposing = dict(cue="comedy", intensity=1, setting="scifi", vocals=True)
    store.update(
        "t1",
        lambda row: row.update(
            proposal={"tags": tags, "confidence": 0.2},
            proposals={"normal": {"layers": {"clap": {"tags": tags}, "llm": {"tags": opposing}}}},
        ),
    )
    review_track(store, "t1", 1, {**tags, "cue": "romance"})
    export_library(store, tmp_path / "out")
    entry = json.loads((tmp_path / "out/library.json").read_text())[0]
    assert entry["tag_confidence"] == 1
    assert entry["tag_sources"] == ["clap"]
    store.close()


def test_approval_without_proposal_is_not_a_human_edit(tmp_path: Path) -> None:
    store = Store(tmp_path / "db")
    export_fixture(store)
    assert not review_track(store, "t1", 1)["human_edited"]
    export_library(store, tmp_path / "out")
    entry = json.loads((tmp_path / "out/library.json").read_text())[0]
    assert entry["tag_confidence"] == 0
    store.close()


def test_missing_tools_cli_has_no_traceback(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    from soundlib.cli import main

    monkeypatch.setattr("soundlib.errors.shutil.which", lambda _: None)
    monkeypatch.setattr(sys, "argv", ["soundlib", "--workdir", str(tmp_path), "tag", "--no-clap"])
    with pytest.raises(SystemExit) as error:
        main()
    assert error.value.code == 1
    output = capsys.readouterr().err
    assert "ffmpeg" in output and "Traceback" not in output
