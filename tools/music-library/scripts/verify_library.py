"""Validate both exported manifests, paths and durations without loading private metadata."""

import json
import sys
from pathlib import Path

from jsonschema import Draft202012Validator

from soundlib.ingest import probe
from soundlib.models import AmbientLibrary, MusicLibrary


def main() -> None:
    root = Path(sys.argv[1]).resolve()
    for name, model in (("library", MusicLibrary), ("ambient", AmbientLibrary)):
        rows = json.loads((root / f"{name}.json").read_text(encoding="utf-8"))
        model.model_validate(rows)
        Draft202012Validator(model.model_json_schema()).validate(rows)
        for row in rows:
            audio = (root / row["path"]).resolve()
            assert audio.is_relative_to(root)
            assert abs(float(probe(audio)["duration"]) - row["duration"]) < 0.1
        print(f"{name}.json: {len(rows)} validated tracks")


if __name__ == "__main__":
    main()
