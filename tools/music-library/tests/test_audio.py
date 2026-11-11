from pathlib import Path

import numpy as np
import pytest

from soundlib.audio import loop_points, trim_bounds
from soundlib.process import loudnorm_commands


def test_trim_silence_and_preserve_interior() -> None:
    sr = 22050
    tone = (0.1 * np.sin(2 * np.pi * 440 * np.arange(sr * 2) / sr)).astype(np.float32)
    y = np.concatenate([np.zeros(sr), tone, np.zeros(sr), tone, np.zeros(sr)]).astype(np.float32)
    start, end = trim_bounds(y, sr)
    assert 0.9 < start < 1.1
    assert 5.9 < end < 6.1
    assert trim_bounds(np.zeros(sr, dtype=np.float32), sr) == (0, 0)


def test_loops_and_fallback() -> None:
    sr = 22050
    assert loop_points(np.zeros(sr * 20, dtype=np.float32), sr) == ([0, 20], 0)
    t = np.arange(sr * 20) / sr
    y = (0.1 * np.sin(2 * np.pi * 440 * t) * (1 + 0.3 * np.sin(2 * np.pi * 2 * t))).astype(
        np.float32
    )
    loop, confidence = loop_points(y, sr, bpm=120)
    assert 0 <= loop[0] < loop[1] <= 20
    assert confidence > 0.94
    assert (loop[1] - loop[0]) % 0.5 == pytest.approx(0)


def test_loudnorm_two_pass_uses_identical_preprocessing() -> None:
    stats = dict(input_i=-17, input_tp=-1, input_lra=8, input_thresh=-27, target_offset=0)
    first = loudnorm_commands(Path("source file.wav"), Path("out.opus"), 1, 60, -21)
    second = loudnorm_commands(
        Path("source file.wav"), Path("out.opus"), 1, 60, -21, measured=stats
    )
    assert (
        first[first.index("-af") + 1].split(",loudnorm")[0]
        == second[second.index("-af") + 1].split(",loudnorm")[0]
    )
    assert "measured_I=-17.0" in second[second.index("-af") + 1]
    assert "libopus" in second
    with pytest.raises(ValueError):
        loudnorm_commands(Path("a"), Path("b"), 0, 0, -21)
