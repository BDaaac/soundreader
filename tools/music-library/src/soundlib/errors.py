"""Actionable local errors, with no provider credential diagnostics."""

import shutil
import subprocess


def require_audio_tools() -> None:
    missing = [name for name in ("ffmpeg", "ffprobe") if shutil.which(name) is None]
    if missing:
        raise RuntimeError(
            "Install ffmpeg and put ffmpeg/ffprobe on PATH; missing: " + ", ".join(missing)
        )


def local_error(exc: Exception) -> str:
    if isinstance(exc, subprocess.CalledProcessError):
        detail = exc.stderr or ""
        if isinstance(detail, bytes):
            detail = detail.decode("utf-8", errors="replace")
        return f"{type(exc).__name__}: {detail[-1500:]}"
    return f"{type(exc).__name__}: {exc}"
