import json
import subprocess
from pathlib import Path
from typing import Any

import mutagen

from .db import Store, digest

EXTENSIONS = {".mp3", ".flac", ".ogg", ".opus", ".m4a", ".wav"}


def probe(path: Path) -> dict[str, Any]:
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-show_format", "-of", "json", str(path)],
        capture_output=True,
        check=True,
        encoding="utf-8",
    )
    return dict(json.loads(result.stdout)["format"])


def ingest(store: Store, folder: Path, kind: str = "bgm") -> dict[str, Any]:
    if not folder.is_dir():
        raise ValueError(f"Audio folder does not exist: {folder}")
    existing = {t["hash"]: t for t in store.tracks(kind)}
    added = duplicates = 0
    errors = []
    for path in sorted(folder.rglob("*")):
        if path.suffix.lower() not in EXTENSIONS or not path.is_file():
            continue
        try:
            file_hash = digest(path)
            absolute = str(path.resolve())
            if file_hash in existing:
                track = existing[file_hash]
                if absolute not in track["paths"]:
                    track["paths"].append(absolute)
                if not Path(track["source_path"]).exists():
                    track["source_path"] = absolute
                store.save(track)
                duplicates += 1
                continue
            audio = mutagen.File(path, easy=True)
            info = probe(path)
            tags = audio.tags if audio and audio.tags else {}

            def tag(name: str, fallback: str = "", metadata: Any = tags) -> str:
                value = metadata.get(name, [fallback])
                return str(value[0]) if isinstance(value, list) else str(value)

            track = {
                "hash": file_hash,
                "id": ("a" if kind == "ambient" else "t") + file_hash[:20],
                "kind": kind,
                "source_path": absolute,
                "paths": [absolute],
                "title": tag("title", path.stem),
                "album": tag("album"),
                "artist": tag("artist"),
                "duration": float(info["duration"]),
                "source": "user-supplied",
                "license": "personal-use",
                "attribution": None,
                "reviewed": False,
                "rating": 0,
            }
            store.save(track)
            existing[file_hash] = track
            added += 1
        except (OSError, ValueError, mutagen.MutagenError, subprocess.CalledProcessError) as exc:
            errors.append({"path": str(path), "error": type(exc).__name__})
    return {"added": added, "duplicates": duplicates, "errors": errors}
