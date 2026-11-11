from pathlib import Path

import numpy as np
import soundfile as sf

from soundlib.db import Store
from soundlib.ingest import ingest


def test_ingest_deduplicates_and_resumes(tmp_path: Path) -> None:
    source = tmp_path / "input"
    source.mkdir()
    sf.write(source / "one.wav", np.zeros(8000), 8000)
    (source / "copy.wav").write_bytes((source / "one.wav").read_bytes())
    store = Store(tmp_path / "db")
    assert ingest(store, source)["added"] == 1
    assert ingest(store, source)["added"] == 0
    assert len(store.tracks()[0]["paths"]) == 2
    assert store.tracks()[0]["duration"] == 1
    store.close()
