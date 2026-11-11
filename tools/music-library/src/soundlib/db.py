"""SQLite state; every successful per-track operation commits independently."""

import hashlib
import json
import sqlite3
from pathlib import Path
from typing import Any


def digest(path: Path) -> str:
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def fingerprint(value: Any) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True).encode()).hexdigest()


class Store:
    def __init__(self, root: Path):
        self.root = root.resolve()
        self.root.mkdir(parents=True, exist_ok=True)
        self.connection = sqlite3.connect(self.root / "library.sqlite", timeout=30)
        self.connection.execute("PRAGMA journal_mode=WAL")
        self.connection.executescript("""
            CREATE TABLE IF NOT EXISTS tracks (
                hash TEXT NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL,
                PRIMARY KEY(hash, kind));
            CREATE TABLE IF NOT EXISTS cache (
                key TEXT PRIMARY KEY, data TEXT NOT NULL);
        """)

    def close(self) -> None:
        self.connection.close()

    def tracks(self, kind: str | None = None) -> list[dict[str, Any]]:
        query = "SELECT data FROM tracks"
        args: tuple[str, ...] = ()
        if kind:
            query += " WHERE kind=?"
            args = (kind,)
        return [
            json.loads(row[0]) for row in self.connection.execute(query + " ORDER BY hash", args)
        ]

    def save(self, track: dict[str, Any]) -> None:
        with self.connection:
            self.connection.execute(
                "INSERT OR REPLACE INTO tracks VALUES (?,?,?)",
                (track["hash"], track["kind"], json.dumps(track, allow_nan=False)),
            )

    def cached(self, key: str) -> Any:
        row = self.connection.execute("SELECT data FROM cache WHERE key=?", (key,)).fetchone()
        return json.loads(row[0]) if row else None

    def cache(self, key: str, data: Any) -> None:
        with self.connection:
            self.connection.execute(
                "INSERT OR REPLACE INTO cache VALUES (?,?)",
                (key, json.dumps(data, allow_nan=False)),
            )

    def get(self, track_id: str) -> dict[str, Any]:
        for track in self.tracks():
            if track["id"] == track_id:
                return track
        raise KeyError(track_id)


def atomic_json(path: Path, value: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temp = path.with_suffix(path.suffix + ".tmp")
    temp.write_text(
        json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8"
    )
    temp.replace(path)
