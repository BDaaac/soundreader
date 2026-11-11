"""Audio-only analysis; never receives titles, folders or ground-truth labels."""

import subprocess
from pathlib import Path
from typing import Any

import librosa
import numpy as np
import numpy.typing as npt
import pyloudnorm as pyln

Signal = npt.NDArray[np.float32]


def decode(path: Path, sr: int = 22050, start: float = 0, seconds: float | None = None) -> Signal:
    cmd = ["ffmpeg", "-v", "error", "-nostdin", "-ss", str(start), "-i", str(path)]
    if seconds is not None:
        cmd += ["-t", str(seconds)]
    cmd += ["-vn", "-ac", "1", "-ar", str(sr), "-f", "f32le", "pipe:1"]
    data = subprocess.run(cmd, capture_output=True, check=True).stdout
    return np.frombuffer(data, dtype="<f4").copy()


def trim_bounds(y: Signal, sr: int, threshold_db: float = -50) -> tuple[float, float]:
    """Absolute 20 ms RMS gate; trim only endpoints, retaining 50 ms safety padding."""
    if len(y) == 0:
        return (0.0, 0.0)
    frame = max(1, int(sr * 0.02))
    padded = np.pad(y, (0, (-len(y)) % frame))
    rms = np.sqrt(np.mean(padded.reshape(-1, frame) ** 2, axis=1))
    active = np.flatnonzero(rms > 10 ** (threshold_db / 20))
    if not len(active):
        return (0.0, 0.0)
    return (
        max(0.0, float(active[0] * frame / sr) - 0.05),
        min(len(y) / sr, float((active[-1] + 1) * frame / sr) + 0.05),
    )


def loop_points(
    y: Signal, sr: int, bpm: float = 0, fade: float = 2.5
) -> tuple[list[float] | None, float]:
    """Compare normalized spectral context on beat or 0.5 s grids; conservative fallback."""
    duration = len(y) / sr
    fallback = (None, 0.0)
    if duration < 12 or float(np.max(np.abs(y), initial=0)) < 0.001:
        return fallback
    hop = 512
    chroma = librosa.feature.chroma_stft(y=y, sr=sr, hop_length=hop)
    rms = librosa.feature.rms(y=y, hop_length=hop)[0]
    grid = 60 / bpm if 40 <= bpm <= 240 else 0.5
    starts = np.arange(np.ceil((fade + 0.1) / grid) * grid, min(duration * 0.35, 45), grid)
    ends = np.arange(np.ceil(max(duration * 0.65, 10) / grid) * grid, duration - fade - 0.4, grid)
    best: tuple[float, float, float] = (0.0, 0.0, duration)
    width = max(1, int(0.3 * sr / hop))
    for start in starts:
        i = int(start * sr / hop)
        a = chroma[:, i : i + width].flatten()
        for end in ends:
            if end - start < 8:
                continue
            j = int(end * sr / hop)
            b = chroma[:, j : j + width].flatten()
            if len(a) != len(b) or not len(a):
                continue
            similarity = float(np.dot(a, b) / (np.linalg.norm(a) * np.linalg.norm(b) + 1e-9))
            energy = min(rms[i], rms[j]) / (max(rms[i], rms[j]) + 1e-9)
            score = similarity * float(energy)
            if score > best[0]:
                best = score, float(start), float(end)
    if best[0] < 0.94:
        return fallback
    return [best[1], best[2]], min(best[0], 1.0)


def features(path: Path) -> dict[str, Any]:
    y = decode(path)
    sr = 22050
    if len(y) < sr // 2:
        return {
            "tags": {"intensity": 1, "vocals": False},
            "confidence": 0.2,
            "evidence": {
                "junk": True,
                "reason": "shorter than 0.5 s",
                "bpm": 0,
                "mode": "major",
                "loudness_lufs": None,
            },
        }
    # Whole-file loudness and RMS, bounded distributed windows for expensive spectral analysis.
    rms = float(np.sqrt(np.mean(y**2)))
    loudness = float(pyln.Meter(sr).integrated_loudness(y))
    starts = np.linspace(0, max(0, len(y) - 20 * sr), 3).astype(int)
    windows = [y[s : s + 20 * sr] for s in starts]
    sample = np.concatenate(windows)
    tempos = [
        float(np.asarray(librosa.beat.beat_track(y=w, sr=sr)[0]).reshape(-1)[0]) for w in windows
    ]
    bpm = float(np.median(tempos))
    chroma = librosa.feature.chroma_stft(y=sample, sr=sr).mean(axis=1)
    major = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
    minor = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
    scores = {
        mode: max(float(np.corrcoef(chroma, np.roll(profile, k))[0, 1]) for k in range(12))
        for mode, profile in (("major", major), ("minor", minor))
    }
    mode = max(scores, key=lambda k: scores[k])
    spectrum = np.abs(librosa.stft(sample)) ** 2
    freqs = librosa.fft_frequencies(sr=sr)
    voice_ratio = float(spectrum[(freqs >= 300) & (freqs <= 3400)].sum() / (spectrum.sum() + 1e-9))
    flatness = float(librosa.feature.spectral_flatness(y=sample).mean())
    # This is NOT a voice classifier: strings, erhu and winds often trigger it.
    vocal_score = float(np.clip((voice_ratio - 0.45) * 1.5 * (1 - flatness), 0, 1))
    energy_db = 20 * np.log10(max(rms, 1e-9))
    intensity = 3 if bpm >= 125 and energy_db > -22 else (1 if bpm < 90 or energy_db < -30 else 2)
    junk = not np.isfinite(loudness) or rms < 1e-5 or len(y) / sr < 5
    return {
        "tags": {"intensity": intensity, "vocals": vocal_score >= 0.55},
        "confidence": 0.45,
        "field_confidence": {"intensity": 0.5, "vocals": 0.25},
        "evidence": {
            "bpm": bpm,
            "rms": rms,
            "energy_db": float(energy_db),
            "loudness_lufs": loudness if np.isfinite(loudness) else None,
            "mode": mode,
            "mode_score": scores[mode] if np.isfinite(scores[mode]) else 0,
            "vocals_likelihood": vocal_score,
            "junk": bool(junk),
        },
    }
