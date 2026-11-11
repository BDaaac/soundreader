from soundlib.demand import gaps, palette
from soundlib.models import Demand


def test_palette_and_gaps() -> None:
    demand = Demand.model_validate(
        {
            "bookId": "x",
            "title": "x",
            "scenes": 100,
            "chapters": 10,
            "cue": {"battle": 0.98, "sorrow": 0.02},
            "setting": {"eastern_fantasy": 1},
            "intensity": {"3": 1},
        }
    )
    slots = palette(demand)
    assert sum(s.count for s in slots) == 30
    assert any(s.cue == "sorrow" and s.count >= 1 for s in slots)
    tracks = [
        {
            "kind": "bgm",
            "reviewed": True,
            "rating": 1,
            "tags": {"cue": "battle", "intensity": 3, "setting": "eastern_fantasy"},
        }
    ]
    assert sum(g["missing"] for g in gaps(demand, tracks)) == 29
    tracks[0]["rating"] = -1
    assert sum(g["missing"] for g in gaps(demand, tracks)) == 30


def test_duplicate_supplied_slots_share_inventory() -> None:
    slot = {"cue": "battle", "setting": "neutral", "intensity": 3, "count": 15}
    demand = Demand.model_validate(
        {
            "bookId": "x",
            "title": "x",
            "scenes": 100,
            "chapters": 10,
            "cue": {"battle": 1},
            "setting": {"neutral": 1},
            "intensity": {"3": 1},
            "suggested_palette": {"slots": [slot, slot]},
        }
    )
    tracks = [
        {
            "kind": "bgm",
            "reviewed": True,
            "rating": 1,
            "tags": {"cue": "battle", "setting": "neutral", "intensity": 3},
        }
    ]
    assert len(palette(demand)) == 1
    assert gaps(demand, tracks)[0]["missing"] == 29
