"""Labels are consulted only AFTER blind predictions have been produced."""

from pathlib import Path
from typing import Any, get_args

from .db import Store
from .models import Cue

CATEGORY_CUES = {
    "01_cultivation_peace": "slice_of_life",
    "02_comedy_trolling": "comedy",
    "03_mystery_intrigue": "mystery",
    "04_system_alchemy": "awe",
    "05_battle_sword": "battle",
    "06_epic_sovereign": "epic",
}


def accuracy_report(store: Store) -> dict[str, Any]:
    labels = list(get_args(Cue))
    report: dict[str, Any] = {"mapping": CATEGORY_CUES, "labels": labels,
                              "notes": "Rows=true, columns=predicted. Features abstain on cue.",
                              "layers": {}, "unmapped": [], "evaluated_tracks": 0}
    pairs = []
    for track in store.tracks("bgm"):
        category = Path(track["source_path"]).parent.name
        if category not in CATEGORY_CUES:
            report["unmapped"].append(track["id"])
            continue
        if "blind" not in track.get("proposals", {}):
            raise ValueError("Run tag --blind before evaluation; normal proposals are forbidden")
        pairs.append((CATEGORY_CUES[category], track["proposals"]["blind"]))
    report["evaluated_tracks"] = len(pairs)
    for name in ("llm", "clap", "features", "combined"):
        matrix = [[0 for _ in labels] for _ in labels]
        predicted = correct = 0
        for actual, proposals in pairs:
            proposal = proposals["merged"] if name == "combined" else proposals["layers"].get(name, {})
            # Unsupported cue defaults are not model predictions.
            if name == "combined" and proposal.get("field_confidence", {}).get("cue", 0) == 0:
                continue
            guess = proposal.get("tags", {}).get("cue")
            if guess is None:
                continue
            predicted += 1
            correct += guess == actual
            matrix[labels.index(actual)][labels.index(guess)] += 1
        report["layers"][name] = {"predicted": predicted, "correct": correct,
                                   "accuracy": correct / predicted if predicted else None,
                                   "coverage": predicted / len(pairs) if pairs else 0,
                                   "confusion_matrix": matrix}
    report["tag_run"] = store.cached("last_tag_blind")
    return report
