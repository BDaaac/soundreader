import shutil
from pathlib import Path
from typing import Any

from jsonschema import Draft202012Validator

from .db import Store, atomic_json, digest
from .models import AmbientLibrary, Demand, MusicLibrary


def write_schemas(root: Path) -> None:
    for name, model in (("library", MusicLibrary), ("ambient", AmbientLibrary), ("demand", Demand)):
        atomic_json(
            root / (name + ".schema.json"),
            {
                "$schema": "https://json-schema.org/draft/2020-12/schema",
                **model.model_json_schema(),
            },
        )


def export_library(store: Store, root: Path) -> dict[str, Any]:
    libraries: dict[str, list[Any]] = {"bgm": [], "ambient": []}
    copies = []
    for track in store.tracks():
        if not track["reviewed"] or track["rating"] != 1:
            continue
        if not track.get("processed"):
            raise ValueError(f"Approved track {track['id']} must be processed first")
        processed = track["processed"]
        source = Path(processed["path"])
        if not source.exists() or digest(source) != processed["output_hash"]:
            raise ValueError(f"Processed file missing or changed: {track['id']}")
        relative = f"{track['kind']}/{track['id']}.opus"
        data = {key: processed[key] for key in ("duration", "loop", "loudness_lufs")}
        data.update(id=track["id"], path=relative, reviewed=True, rating=track["rating"])
        data.update(track["tags"])
        if track["kind"] == "bgm":
            feature = (
                track.get("proposals", {}).get("normal", {}).get("layers", {}).get("features", {})
            )
            evidence = feature.get("evidence", {})
            data.update(
                {
                    k: track[k]
                    for k in ("title", "album", "artist", "source", "license", "attribution")
                }
            )
            data.update(
                bpm=evidence.get("bpm", 0),
                mode=evidence.get("mode", "major"),
                intro_skip=processed["intro_skip"],
                tag_confidence=track.get("proposal", {}).get("confidence", 0),
                tag_sources=track.get("proposal", {}).get("sources", []),
            )
        libraries[track["kind"]].append(data)
        copies.append((source, root / relative))
    # Validate everything before writing any manifest/audio into the destination.
    for kind, model in (("bgm", MusicLibrary), ("ambient", AmbientLibrary)):
        validated = model.model_validate(libraries[kind]).model_dump(mode="json")
        Draft202012Validator(model.model_json_schema()).validate(validated)
        libraries[kind] = validated
    for directory in ("bgm", "ambient", "embeddings"):
        (root / directory).mkdir(parents=True, exist_ok=True)
    for source, destination in copies:
        if destination.exists() and digest(source) == digest(destination):
            continue
        temp = destination.with_suffix(".tmp.opus")
        shutil.copyfile(source, temp)
        temp.replace(destination)
    atomic_json(root / "library.json", libraries["bgm"])
    atomic_json(root / "ambient.json", libraries["ambient"])
    return {"bgm": len(libraries["bgm"]), "ambient": len(libraries["ambient"]), "root": str(root)}
