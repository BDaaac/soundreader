"""Two-pass normalization measures the SAME trimmed/faded signal in both passes."""

import json
import math
import re
import subprocess
import time
import uuid
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from typing import Any

from .audio import decode, loop_points, trim_bounds
from .db import Store, digest, fingerprint
from .errors import local_error, require_audio_tools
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
    normalization = f"loudnorm=I={target}:TP=-3:LRA=11:print_format=json"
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


def _process_track(root: Path, track: dict[str, Any], target: float, fade: float) -> dict[str, Any]:
    directory = root / "processed"
    directory.mkdir(exist_ok=True)
    feature = track.get("proposals", {}).get("normal", {}).get("layers", {}).get("features", {})
    bpm = feature.get("evidence", {}).get("bpm", 0)
    key = fingerprint(["process-v2", track["hash"], target, fade, bpm])
    output = directory / (track["id"] + "-" + key[:12] + ".opus")
    old = track.get("processed", {})
    if old.get("key") == key and output.exists() and digest(output) == old.get("output_hash"):
        return {"id": track["id"], "cached": True}
    temporary = directory / (track["id"] + "-" + uuid.uuid4().hex + ".tmp.opus")
    try:
        source = Path(track["source_path"])
        if digest(source) != track["hash"]:
            raise ValueError("Source changed since ingest; ingest it again")
        signal = decode(source)
        start, end = trim_bounds(signal, 22050)
        stats = loudnorm_stats(run(loudnorm_commands(source, temporary, start, end, target, fade)))
        second = loudnorm_stats(
            run(loudnorm_commands(source, temporary, start, end, target, fade, stats))
        )
        requested_mode = second.get("normalization_type", "unknown")
        gain = min(target - float(stats["input_i"]), -3.0 - float(stats["input_tp"]))
        mode = requested_mode

        def encode_gain(db: float) -> None:
            command = loudnorm_commands(source, temporary, start, end, target, fade, stats)
            command[command.index("-af") + 1] = prefilter(start, end, fade) + f",volume={db:.6f}dB"
            run(command)

        if requested_mode != "linear":
            encode_gain(gain)
            mode = "linear_peak_limited"
        # Opus can overshoot even a measured PCM peak; enforce the ceiling on decoded output.
        for attempt in range(4):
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
            actual_lufs, true_peak = float(measured["input_i"]), float(measured["input_tp"])
            if not math.isfinite(actual_lufs) or not math.isfinite(true_peak):
                raise ValueError("Non-finite encoded loudness/true peak")
            if true_peak <= -2:
                break
            if attempt == 3:
                raise ValueError(f"Opus true peak {true_peak} exceeds -2 dBTP after correction")
            gain -= true_peak + 2 + 0.3
            encode_gain(gain)
            mode = "linear_peak_limited"
        duration = float(probe(temporary)["duration"])
        # Reuse the decoded source: pure linear scaling does not change spectral similarity.
        trimmed = signal[round(start * 22050) : round(end * 22050)]
        loop, confidence = loop_points(trimmed, 22050, bpm, fade=fade)
        if loop is not None and not (fade <= loop[0] < loop[1] <= duration - fade):
            loop, confidence = None, 0.0
        temporary.replace(output)
        return {
            "id": track["id"],
            "processed": {
                "version": "process-v2",
                "key": key,
                "path": str(output),
                "output_hash": digest(output),
                "duration": duration,
                "loudness_lufs": actual_lufs,
                "true_peak_dbtp": true_peak,
                "target_lufs": target,
                "loop": loop,
                "loop_confidence": confidence,
                "intro_skip": 0.0,
                "source_trim_start": start,
                "source_trim_end": end,
                "fade_seconds": fade,
                "pass2_normalization_type": requested_mode,
                "normalization_type": mode,
            },
        }
    except (OSError, ValueError, subprocess.CalledProcessError) as exc:
        return {"id": track["id"], "error": local_error(exc)}
    finally:
        temporary.unlink(missing_ok=True)


def process_library(
    store: Store,
    bgm_lufs: float = -21,
    ambient_lufs: float = -30,
    fade: float = 2.5,
    workers: int = 1,
) -> dict[str, Any]:
    require_audio_tools()
    if not 1 <= workers <= 16:
        raise ValueError("Workers must be between 1 and 16")
    started = time.perf_counter()
    result: dict[str, Any] = {"processed": 0, "cached": 0, "errors": []}
    tracks = [t for t in store.tracks() if t["reviewed"] and t["rating"] == 1]
    arguments = [
        (store.root, t, ambient_lufs if t["kind"] == "ambient" else bgm_lufs, fade) for t in tracks
    ]

    def accept(item: dict[str, Any]) -> None:
        if "error" in item:
            result["errors"].append({"id": item["id"], "reason": item["error"]})
        elif item.get("cached"):
            result["cached"] += 1
        else:
            applied = False

            def patch(row: dict[str, Any]) -> None:
                nonlocal applied
                if row["reviewed"] and row["rating"] == 1 and not row.get("superseded_by"):
                    row["processed"] = item["processed"]
                    applied = True

            store.update(item["id"], patch)
            if applied:
                result["processed"] += 1

    if workers == 1:
        for args in arguments:
            accept(_process_track(*args))
    else:
        with ProcessPoolExecutor(max_workers=workers) as pool:
            futures = [pool.submit(_process_track, *args) for args in arguments]
            for future in futures:
                accept(future.result())
    result["seconds"] = time.perf_counter() - started
    store.cache("last_process", result)
    return result
