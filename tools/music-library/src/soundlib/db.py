"""SQLite state; every successful per-track operation commits independently."""

import hashlib
import json
import sqlite3
from collections.abc import Callable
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

    def tracks(
        self, kind: str | None = None, include_superseded: bool = False
    ) -> list[dict[str, Any]]:
        query = "SELECT data FROM tracks"
        args: tuple[str, ...] = ()
        if kind:
            query += " WHERE kind=?"
            args = (kind,)
        rows = [
            json.loads(row[0]) for row in self.connection.execute(query + " ORDER BY hash", args)
        ]
        return rows if include_superseded else [t for t in rows if not t.get("superseded_by")]

    def update(self, track_id: str, change: Callable[[dict[str, Any]], None]) -> dict[str, Any]:
        """Serialize a short read/modify/write, with fresh state under the write lock."""
        self.connection.execute("BEGIN IMMEDIATE")
        try:
            track = self.get(track_id)
            change(track)
            self.connection.execute(
                "UPDATE tracks SET data=? WHERE hash=? AND kind=?",
                (json.dumps(track, allow_nan=False), track["hash"], track["kind"]),
            )
            self.connection.commit()
            return track
        except BaseException:
            self.connection.rollback()
            raise

    def insert(self, track: dict[str, Any]) -> bool:
        with self.connection:
            cursor = self.connection.execute(
                "INSERT OR IGNORE INTO tracks VALUES (?,?,?)",
                (track["hash"], track["kind"], json.dumps(track, allow_nan=False)),
            )
        return cursor.rowcount == 1

    def reserve_request(self, limit: int = 118) -> int:
        """Durable cap counts attempted Gemini requests, including failures, before sending."""
        self.connection.execute("BEGIN IMMEDIATE")
        try:
            count = int(self.cached("gemini_requests") or 0)
            if count >= limit:
                raise ValueError(f"Gemini request budget exhausted ({limit}); no request sent")
            self.connection.execute(
                "INSERT OR REPLACE INTO cache VALUES (?,?)",
                ("gemini_requests", json.dumps(count + 1)),
            )
            self.connection.commit()
            return count + 1
        except BaseException:
            self.connection.rollback()
            raise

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
        for track in self.tracks(include_superseded=True):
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
