"""Finish an already tagged test library with explicitly simulated reviews."""

import time
from pathlib import Path

from soundlib.db import Store, atomic_json
from soundlib.export import export_library
from soundlib.process import process_library
from soundlib.review import review_track


def main() -> None:
    store = Store(Path(".soundlib"))
    try:
        selected = store.tracks("bgm")[:4]
        for i, track in enumerate(selected):
            review_track(store, track["id"], -1 if i == 3 else 1, simulated=True)
        process = process_library(store)
        if process["errors"]:
            raise RuntimeError(process)
        start = time.perf_counter()
        exported = export_library(store, Path("output/test-library"))
        export_seconds = time.perf_counter() - start
        records = [
            {
                "id": t["id"],
                "loudness_lufs": t["processed"]["loudness_lufs"],
                "target_lufs": t["processed"]["target_lufs"],
                "duration": t["processed"]["duration"],
                "intro_skip": t["processed"]["intro_skip"],
                "loop": t["processed"]["loop"],
                "loop_confidence": t["processed"]["loop_confidence"],
            }
            for t in store.tracks()
            if t.get("processed")
        ]
        result = {
            "simulated_approved": 3,
            "simulated_rejected": 1,
            "process": process,
            "export": exported,
            "export_seconds": export_seconds,
            "tag_blind": store.cached("last_tag_blind"),
            "tag_normal": store.cached("last_tag_normal"),
            "processed_records": records,
        }
        atomic_json(Path("reports/pipeline.json"), result)
        print(result)
    finally:
        store.close()


if __name__ == "__main__":
    main()
