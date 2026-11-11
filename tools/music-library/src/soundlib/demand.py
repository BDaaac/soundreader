"""Demand allocation uses explicit slots when supplied; otherwise largest deficits."""

from collections import Counter
from typing import Any

from .models import Demand, Slot


def palette(demand: Demand, size: int = 30) -> list[Slot]:
    if not 25 <= size <= 40:
        raise ValueError("Palette size must be 25–40")
    if demand.suggested_palette:
        slots = demand.suggested_palette.slots
        if not 25 <= sum(s.count for s in slots) <= 40:
            raise ValueError("Supplied palette must contain 25–40 tracks")
        combined: Counter[tuple[str, str, int]] = Counter()
        for slot in slots:
            combined[(slot.cue, slot.setting, slot.intensity)] += slot.count
        return [
            Slot.model_validate(dict(cue=c, setting=s, intensity=i, count=n))
            for (c, s, i), n in combined.items()
        ]
    if not demand.cue or sum(demand.cue.values()) <= 0:
        return []
    # Form a joint distribution, taking setting-specific cue evidence when available.
    weights: dict[tuple[str, str, int], float] = {}
    settings = demand.setting or {"neutral": 1.0}
    intensities = demand.intensity or {"2": 1.0}
    for setting, sw in settings.items():
        cues = demand.cue_by_setting.get(setting, demand.cue)
        total = sum(cues.values()) or 1
        for cue, cw in cues.items():
            for intensity, iw in intensities.items():
                weights[(cue, setting, int(intensity))] = sw * cw / total * iw
    weights = {key: weight for key, weight in weights.items() if weight > 0}
    if not weights:
        return []
    counts: Counter[tuple[str, str, int]] = Counter()
    for cue, proportion in demand.cue.items():
        if proportion >= 0.02:
            candidates = [key for key in weights if key[0] == cue]
            if not candidates:
                fallback_key = (cue, max(settings, key=lambda s: settings[s]), 2)
                weights[fallback_key] = proportion
                candidates = [fallback_key]
            counts[max(candidates, key=lambda k: weights[k])] += 1
    total_weight = sum(weights.values())
    while counts.total() < size:
        key = max(weights, key=lambda k: size * weights[k] / total_weight - counts[k])
        counts[key] += 1
    return [
        Slot.model_validate(dict(cue=c, setting=s, intensity=i, count=n))
        for (c, s, i), n in sorted(counts.items())
    ]


def gaps(demand: Demand, tracks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    available: Counter[tuple[str, str, int]] = Counter()
    for track in tracks:
        if track["kind"] != "bgm" or not track["reviewed"] or track["rating"] < 0:
            continue
        tags = track.get("tags", {})
        if all(k in tags for k in ("cue", "setting", "intensity")):
            available[(tags["cue"], tags["setting"], tags["intensity"])] += 1
    result = []
    for slot in palette(demand):
        have = available[(slot.cue, slot.setting, slot.intensity)]
        if have < slot.count:
            result.append({**slot.model_dump(), "available": have, "missing": slot.count - have})
    for ambient, weight in demand.ambient.items():
        if (
            weight > 0
            and ambient != "none"
            and not any(
                t["kind"] == "ambient"
                and t["reviewed"]
                and t["rating"] >= 0
                and t.get("tags", {}).get("ambient") == ambient
                for t in tracks
            )
        ):
            result.append({"ambient": ambient, "missing": 1})
    return result
