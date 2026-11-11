"""Process all 48 technical fixture tracks with simulated approvals, never human ratings."""

import time
from pathlib import Path

from soundlib.db import Store, atomic_json
from soundlib.export import export_library
from soundlib.process import process_library
from soundlib.review import review_track


def main() -> None:
    store = Store(Path("output/revision-run/state"))
    try:
        tracks = store.tracks("bgm")
        if len(tracks) != 48 or any("normal" not in t.get("proposals", {}) for t in tracks):
            raise ValueError("Finish normal tagging on all 48 technical fixtures first")
        for track in tracks:
            review_track(store, track["id"], 1, simulated=True)
        result = process_library(store, workers=2)
        if result["errors"]:
            atomic_json(Path("reports/revision-process-errors.json"), result)
            raise RuntimeError("Processing failed; inspect sanitized error report")
        started = time.perf_counter()
        exported = export_library(store, Path("output/revision-run/library"))
        export_seconds = time.perf_counter() - started
        records = [
            {
                "id": t["id"],
                **{
                    key: t["processed"][key]
                    for key in (
                        "loudness_lufs",
                        "true_peak_dbtp",
                        "intro_skip",
                        "source_trim_start",
                        "loop",
                        "loop_confidence",
                        "normalization_type",
                        "pass2_normalization_type",
                    )
                },
            }
            for t in store.tracks("bgm")
        ]
        atomic_json(
            Path("reports/revision-pipeline.json"),
            {
                "simulated_approvals": 48,
                "workers": 2,
                "process": result,
                "export": exported,
                "export_seconds": export_seconds,
                "records": records,
            },
        )
        print(result)
        print(exported)
    finally:
        store.close()


if __name__ == "__main__":
    main()
