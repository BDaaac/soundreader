"""Loopback-only listening desk with same-origin writes and strict tag validation."""

import secrets
import subprocess
from pathlib import Path
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from pydantic import ValidationError
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .db import Store
from .models import AmbientTags, MusicTags, validate_tags


def review_track(
    store: Store,
    track_id: str,
    rating: int,
    tags: dict[str, Any] | None = None,
    simulated: bool = False,
) -> dict[str, Any]:
    if type(rating) is not int or rating not in (-1, 0, 1):
        raise ValueError("Rating must be -1, 0 or 1")

    def change(track: dict[str, Any]) -> None:
        if track.get("superseded_by"):
            raise ValueError("Source superseded; review its replacement")
        validated = validate_tags(
            tags if tags is not None else track.get("tags", {}), track["kind"]
        )
        track.update(
            tags=validated,
            reviewed=True,
            rating=rating,
            simulated_review=simulated,
            human_edited=bool(track.get("proposal", {}).get("tags"))
            and validated != track["proposal"]["tags"],
        )

    return store.update(track_id, change)


def create_app(root: Path) -> FastAPI:
    app = FastAPI(title="SoundReader — отбор музыки", docs_url=None, redoc_url=None)
    token = secrets.token_urlsafe(32)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["127.0.0.1", "localhost"])

    @app.middleware("http")
    async def protect(request: Request, call_next: Any) -> Any:
        if request.method not in ("GET", "HEAD") and request.headers.get("x-review-token") != token:
            return JSONResponse({"detail": "Invalid review token"}, status_code=403)
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "no-referrer"
        return response

    @app.get("/", response_class=HTMLResponse)
    def index() -> str:
        return (
            Path(__file__)
            .with_name("review.html")
            .read_text(encoding="utf-8")
            .replace("__TOKEN__", token)
        )

    @app.get("/api/tracks")
    def tracks() -> dict[str, Any]:
        store = Store(root)
        try:
            data = store.tracks()
            return {
                "tracks": data,
                "schemas": {
                    "bgm": MusicTags.model_json_schema(),
                    "ambient": AmbientTags.model_json_schema(),
                },
            }
        finally:
            store.close()

    @app.post("/api/tracks/{track_id}")
    def save(track_id: str, body: dict[str, Any]) -> dict[str, Any]:
        store = Store(root)
        try:
            rating = body.get("rating")
            if not isinstance(rating, int):
                raise ValueError("Missing integer rating")
            return review_track(store, track_id, rating, body.get("tags"))
        except KeyError as exc:
            raise HTTPException(404, "Трек не найден") from exc
        except (ValueError, ValidationError) as exc:
            raise HTTPException(422, "Проверьте оценку и теги") from exc
        finally:
            store.close()

    @app.get("/audio/{track_id}")
    def audio(track_id: str) -> FileResponse:
        store = Store(root)
        try:
            track = store.get(track_id)
        except KeyError as exc:
            raise HTTPException(404, "Трек не найден") from exc
        finally:
            store.close()
        directory = root / "previews"
        directory.mkdir(exist_ok=True)
        output = directory / (track["hash"] + ".opus")
        if not output.exists():
            temp = directory / (track["hash"] + "-" + secrets.token_hex(4) + ".opus")
            try:
                subprocess.run(
                    [
                        "ffmpeg",
                        "-v",
                        "error",
                        "-nostdin",
                        "-y",
                        "-ss",
                        str(max(0, (track["duration"] - 40) / 2)),
                        "-i",
                        track["source_path"],
                        "-t",
                        "40",
                        "-vn",
                        "-c:a",
                        "libopus",
                        str(temp),
                    ],
                    check=True,
                    capture_output=True,
                )
                temp.replace(output)
            finally:
                temp.unlink(missing_ok=True)
        return FileResponse(output, media_type="audio/ogg")

    return app
