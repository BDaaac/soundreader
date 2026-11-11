from soundlib.demand import gaps, palette
from soundlib.models import Demand


def test_palette_and_gaps() -> None:
    demand = Demand.model_validate({"bookId": "x", "title": "x", "scenes": 100, "chapters": 10,
                                   "cue": {"battle": .98, "sorrow": .02},
                                   "setting": {"eastern_fantasy": 1}, "intensity": {"3": 1}})
    slots = palette(demand)
    assert sum(s.count for s in slots) == 30
    assert any(s.cue == "sorrow" and s.count >= 1 for s in slots)
    tracks = [{"kind": "bgm", "reviewed": True, "rating": 1,
               "tags": {"cue": "battle", "intensity": 3, "setting": "eastern_fantasy"}}]
    assert sum(g["missing"] for g in gaps(demand, tracks)) == 29
    tracks[0]["rating"] = -1
    assert sum(g["missing"] for g in gaps(demand, tracks)) == 30
