from pathlib import Path

import pytest

from soundlib.db import Store
from soundlib.evaluate import accuracy_report
from soundlib.tagging import VERSION


def test_evaluation_refuses_nonblind_proposals(tmp_path: Path) -> None:
    store = Store(tmp_path)
    track = {
        "id": "t1",
        "hash": "abc",
        "kind": "bgm",
        "source_path": "01_cultivation_peace/file.wav",
        "proposals": {"normal": {}},
    }
    store.save(track)
    with pytest.raises(ValueError, match="blind"):
        accuracy_report(store)
    track["proposals"]["blind"] = {
        "version": VERSION,
        "layers": {"features": {"tags": {"intensity": 1}}, "clap": {"tags": {"cue": "comedy"}}},
        "merged": {"tags": {"cue": "slice_of_life"}, "field_confidence": {"cue": 0.5}},
    }
    store.save(track)
    report = accuracy_report(store)
    assert report["layers"]["features"]["accuracy"] is None
    assert report["layers"]["features"]["coverage"] == 0
    assert report["layers"]["clap"]["accuracy"] == 0
    assert report["layers"]["combined"]["accuracy"] == 1
    store.close()
