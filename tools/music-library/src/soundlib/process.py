"""Two-pass normalization measures the SAME trimmed/faded signal in both passes."""

import json
import math
import re
import subprocess
import time
from pathlib import Path
from typing import Any

from .audio import decode, loop_points, trim_bounds
from .db import Store, digest, fingerprint
from .ingest import probe


def prefilter(start: float, end: float, fade: float) -> str:
    duration = end - start
    if duration <= 0:
        raise ValueError("Empty audio after silence trimming")
    fade = min(fade, duration / 2)
    return (
        f"atrim=start={start:.6f}:end={end:.6f},asetpts=PTS-STARTPTS,"
        f"afade=t=in:st=0:d={fade:.6f},afade=t=out:st={duration - fade:.6f}:d={fade:.6f}"
    )


def loudnorm_commands(
    source: Path,
    output: Path,
    start: float,
    end: float,
    target: float,
    fade: float = 2.5,
    measured: dict[str, Any] | None = None,
) -> list[str]:
    if not -70 <= target <= -5:
        raise ValueError("Target LUFS must be between -70 and -5")
    if not 2 <= fade <= 3:
        raise ValueError("Fade must be 2–3 seconds")
    normalization = f"loudnorm=I={target}:TP=-2:LRA=11:print_format=json"
    if measured is not None:
        for source_key, option in (
            ("input_i", "measured_I"),
            ("input_tp", "measured_TP"),
            ("input_lra", "measured_LRA"),
            ("input_thresh", "measured_thresh"),
            ("target_offset", "offset"),
        ):
            value = float(measured[source_key])
            if not math.isfinite(value):
                raise ValueError("Cannot normalize silent/non-finite audio")
            normalization += f":{option}={value}"
        normalization += ":linear=true"
    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-nostdin",
        "-y",
        "-i",
        str(source),
        "-vn",
        "-af",
        prefilter(start, end, fade) + "," + normalization,
    ]
    if measured is None:
        return cmd + ["-f", "null", "-"]
    return cmd + [
        "-map_metadata",
        "-1",
        "-ar",
        "48000",
        "-ac",
        "2",
        "-c:a",
        "libopus",
        "-b:a",
        "128k",
        "-f",
        "opus",
        str(output),
    ]


def loudnorm_stats(stderr: str) -> dict[str, Any]:
    matches = re.findall(r'\{\s*"input_i".*?\}', stderr, flags=re.DOTALL)
    if not matches:
        raise ValueError("ffmpeg returned no loudnorm measurements")
    return dict(json.loads(matches[-1]))


def run(command: list[str]) -> str:
    return subprocess.run(
        command, capture_output=True, check=True, encoding="utf-8", errors="replace"
    ).stderr


def process_library(
    store: Store, bgm_lufs: float = -21, ambient_lufs: float = -30, fade: float = 2.5
) -> dict[str, Any]:
    started = time.perf_counter()
    result: dict[str, Any] = {"processed": 0, "cached": 0, "errors": []}
    directory = store.root / "processed"
    directory.mkdir(exist_ok=True)
    for track in store.tracks():
        if not track["reviewed"] or track["rating"] != 1:
            continue
        target = ambient_lufs if track["kind"] == "ambient" else bgm_lufs
        key = fingerprint(["process-v1", track["hash"], target, fade])
        output = directory / (track["id"] + "-" + key[:12] + ".opus")
        if (
            track.get("processed", {}).get("key") == key
            and output.exists()
            and digest(output) == track["processed"].get("output_hash")
        ):
            result["cached"] += 1
            continue
        temporary = output.with_suffix(".tmp.opus")
        try:
            source = Path(track["source_path"])
            if digest(source) != track["hash"]:
                raise ValueError("Source changed since ingest; ingest it again")
            signal = decode(source)
            start, end = trim_bounds(signal, 22050)
            stats = loudnorm_stats(
                run(loudnorm_commands(source, temporary, start, end, target, fade))
            )
            run(loudnorm_commands(source, temporary, start, end, target, fade, stats))
            duration = float(probe(temporary)["duration"])
            # Re-measure encoded Opus; export actual loudness, never assume the target was reached.
            measured = loudnorm_stats(
                run(
                    [
                        "ffmpeg",
                        "-hide_banner",
                        "-nostdin",
                        "-i",
                        str(temporary),
                        "-af",
                        f"loudnorm=I={target}:TP=-2:print_format=json",
                        "-f",
                        "null",
                        "-",
                    ]
                )
            )
            actual_lufs = float(measured["input_i"])
            if not math.isfinite(actual_lufs):
                raise ValueError("Non-finite encoded loudness")
            feature = (
                track.get("proposals", {}).get("normal", {}).get("layers", {}).get("features", {})
            )
            bpm = feature.get("evidence", {}).get("bpm", 0)
            loop, confidence = loop_points(decode(temporary), 22050, bpm)
            loop[1] = min(loop[1], duration)
            temporary.replace(output)
            track["processed"] = {
                "key": key,
                "path": str(output),
                "output_hash": digest(output),
                "duration": duration,
                "loudness_lufs": actual_lufs,
                "target_lufs": target,
                "loop": loop,
                "loop_confidence": confidence,
                "intro_skip": start,
                "source_trim_end": end,
                "fade_seconds": fade,
            }
            store.save(track)
            result["processed"] += 1
        except (OSError, ValueError, subprocess.CalledProcessError) as exc:
            result["errors"].append({"id": track["id"], "reason": type(exc).__name__})
        finally:
            temporary.unlink(missing_ok=True)
    result["seconds"] = time.perf_counter() - started
    store.cache("last_process", result)
    return result
