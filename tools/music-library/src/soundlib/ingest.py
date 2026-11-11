import json
import re
import subprocess
from pathlib import Path
from typing import Any

import mutagen

from .db import Store, digest
from .errors import local_error, require_audio_tools

EXTENSIONS = {".mp3", ".flac", ".ogg", ".opus", ".m4a", ".wav"}


def supersede(store: Store, previous_ids: list[str], replacement: str) -> None:
    def mark(row: dict[str, Any]) -> None:
        row["superseded_by"] = replacement

    for previous_id in previous_ids:
        store.update(previous_id, mark)


def probe(path: Path) -> dict[str, Any]:
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-show_format", "-of", "json", str(path)],
        capture_output=True,
        check=True,
        encoding="utf-8",
    )
    return dict(json.loads(result.stdout)["format"])


def ingest(store: Store, folder: Path, kind: str = "bgm") -> dict[str, Any]:
    require_audio_tools()
    if not folder.is_dir():
        raise ValueError(f"Audio folder does not exist: {folder}")
    existing = {t["hash"]: t for t in store.tracks(kind, include_superseded=True)}
    added = duplicates = 0
    errors = []
    for path in sorted(folder.rglob("*")):
        if path.suffix.lower() not in EXTENSIONS or not path.is_file():
            continue
        try:
            file_hash = digest(path)
            absolute = str(path.resolve())
            audio = mutagen.File(path, easy=True)
            tags = audio.tags if audio and audio.tags else {}
            raw_title = tags.get("title", [""])
            embedded_title = str(raw_title[0]) if isinstance(raw_title, list) else str(raw_title)
            title_source = "tag" if embedded_title else "filename"
            display_title = embedded_title or re.sub(r"^\d+_", "", path.stem).replace("_", " ")
            previous_ids = [
                t["id"]
                for t in store.tracks(kind)
                if t["hash"] != file_hash and absolute in t["paths"]
            ]
            replacement = ("a" if kind == "ambient" else "t") + file_hash[:20]
            if file_hash in existing:
                track = existing[file_hash]

                def refresh(
                    row: dict[str, Any],
                    location: str = absolute,
                    title: str = display_title,
                    origin: str = title_source,
                ) -> None:
                    if location not in row["paths"]:
                        row["paths"].append(location)
                    if not Path(row["source_path"]).exists():
                        row["source_path"] = location
                    row.update(title=title, title_source=origin)
                    row.pop("superseded_by", None)

                store.update(track["id"], refresh)
                supersede(store, previous_ids, replacement)
                duplicates += 1
                continue
            info = probe(path)

            def tag(name: str, fallback: str = "", metadata: Any = tags) -> str:
                value = metadata.get(name, [fallback])
                return str(value[0]) if isinstance(value, list) else str(value)

            track = {
                "hash": file_hash,
                "id": ("a" if kind == "ambient" else "t") + file_hash[:20],
                "kind": kind,
                "source_path": absolute,
                "paths": [absolute],
                "title": display_title,
                "title_source": title_source,
                "album": tag("album"),
                "artist": tag("artist"),
                "duration": float(info["duration"]),
                "source": "user-supplied",
                "license": "personal-use",
                "attribution": None,
                "reviewed": False,
                "rating": 0,
            }
            store.insert(track)
            supersede(store, previous_ids, replacement)
            existing[file_hash] = track
            added += 1
        except (OSError, ValueError, mutagen.MutagenError, subprocess.CalledProcessError) as exc:
            errors.append({"path": str(path), "error": local_error(exc)})
    return {"added": added, "duplicates": duplicates, "errors": errors}
