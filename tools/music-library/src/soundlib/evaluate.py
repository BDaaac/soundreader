"""Labels are consulted only AFTER blind predictions have been produced."""

from collections import Counter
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


def clusters_for(store: Store, tracks: list[dict[str, Any]]) -> tuple[list[int], Any]:
    import numpy as np

    paths = [store.root / "embeddings" / (t["hash"] + "-clap-v1.npy") for t in tracks]
    if not paths or not all(p.exists() for p in paths):
        return list(range(len(tracks))), None
    vectors = np.array([np.load(p, allow_pickle=False) for p in paths])
    vectors /= np.maximum(np.linalg.norm(vectors, axis=1, keepdims=True), 1e-9)
    similarity = vectors @ vectors.T
    parents = list(range(len(tracks)))

    def root(i: int) -> int:
        while parents[i] != i:
            i = parents[i]
        return i

    for i in range(len(tracks)):
        for j in range(i):
            if similarity[i, j] >= 0.98:
                parents[root(i)] = root(j)
    return [root(i) for i in range(len(tracks))], similarity


def metrics(
    actual: list[str], guesses: list[str | None], labels: list[str], clusters: list[int]
) -> dict[str, Any]:
    import math

    import numpy as np

    matrix = [[0 for _ in labels] for _ in labels]
    outcomes: dict[int, list[int]] = {}
    for truth, guess, cluster in zip(actual, guesses, clusters, strict=True):
        if guess is None:
            continue
        matrix[labels.index(truth)][labels.index(guess)] += 1
        outcomes.setdefault(cluster, []).append(int(truth == guess))
    n = sum(sum(row) for row in matrix)
    correct = sum(matrix[i][i] for i in range(len(labels)))
    interval = None
    if n:
        p = correct / n
        denominator = 1 + 1.96**2 / n
        center = (p + 1.96**2 / (2 * n)) / denominator
        margin = 1.96 * math.sqrt(p * (1 - p) / n + 1.96**2 / (4 * n * n)) / denominator
        interval = [center - margin, center + margin]
    means = np.array([np.mean(values) for values in outcomes.values()])
    bootstrap = None
    if len(means):
        rng = np.random.default_rng(20261111)
        samples = rng.choice(means, (2000, len(means)), replace=True).mean(axis=1)
        bootstrap = np.quantile(samples, [0.025, 0.975]).tolist()
    return {
        "predicted": n,
        "correct": correct,
        "accuracy": correct / n if n else None,
        "coverage": n / len(actual) if actual else 0,
        "confusion_matrix": matrix,
        "wilson_95_nominal_file_level": interval,
        "cluster_macro_accuracy": float(means.mean()) if len(means) else None,
        "cluster_bootstrap_95": bootstrap,
        "predicted_clusters": len(means),
        "per_class": {
            label: {
                "precision": matrix[i][i] / sum(row[i] for row in matrix)
                if sum(row[i] for row in matrix)
                else 0,
                "recall": matrix[i][i] / actual.count(label) if actual.count(label) else 0,
                "support": actual.count(label),
            }
            for i, label in enumerate(labels)
        },
    }


def accuracy_report(store: Store, namespace: str = "blind") -> dict[str, Any]:
    from .tagging import VERSION

    labels = list(get_args(Cue))
    tracks = [t for t in store.tracks("bgm") if Path(t["source_path"]).parent.name in CATEGORY_CUES]
    for track in tracks:
        saved = track.get("proposals", {}).get(namespace, {})
        if not saved:
            raise ValueError(f"Run tag --{namespace} before evaluation; no {namespace} proposals")
        if namespace == "blind" and "version" in saved and saved["version"] != VERSION:
            raise ValueError("Recompute blind tags with the current leakage-safe version")
    clusters, similarities = clusters_for(store, tracks)
    actual = [CATEGORY_CUES[Path(t["source_path"]).parent.name] for t in tracks]
    alternative = [
        "mystery" if Path(t["source_path"]).parent.name == "04_system_alchemy" else a
        for t, a in zip(tracks, actual, strict=True)
    ]
    report: dict[str, Any] = {
        "mapping": CATEGORY_CUES,
        "labels": labels,
        "namespace": namespace,
        "evaluated_tracks": len(tracks),
        "layers": {},
        "setting_distributions": {},
        "provenance_groups": {},
        "setting_ground_truth": None,
        "cue_label_quality": "Weak AI-assigned folder labels, not human ground truth",
        "provenance": "01-04: Kevin MacLeod/Incompetech recordings; 05-08: numpy synthetic",
        "cluster_method": "Connected components of CLAP cosine >= 0.98; equal cluster weighting; "
        "2000 cluster-bootstrap replicates, seed 20261111; Wilson is nominal file-level only",
        "cluster_embeddings_available": similarities is not None,
        "cluster_count": len(set(clusters)),
        "clusters": {
            str(c): [t["id"] for t, k in zip(tracks, clusters, strict=True) if k == c]
            for c in sorted(set(clusters))
        },
        "majority_baseline": max((actual.count(c) for c in labels), default=0) / len(actual)
        if actual
        else 0,
        "notes": "Weak cue agreement only; setting unlabeled; exploratory prompt evaluation",
    }
    for name in ("llm", "clap", "features", "combined"):
        proposals = [
            t["proposals"][namespace]["merged"]
            if name == "combined"
            else t["proposals"][namespace]["layers"].get(name, {})
            for t in tracks
        ]

        def predictions(
            field: str, layer_name: str = name, items: list[dict[str, Any]] = proposals
        ) -> list[str | None]:
            return [
                p.get("tags", {}).get(field)
                if layer_name != "combined" or p.get("field_confidence", {}).get(field, 0) > 0
                else None
                for p in items
            ]

        guesses = predictions("cue")
        report["layers"][name] = metrics(actual, guesses, labels, clusters)
        report["layers"][name]["alchemy_as_mystery"] = metrics(
            alternative, guesses, labels, clusters
        )

        def provenance(track: dict[str, Any]) -> str:
            prefix = Path(track["source_path"]).stem.split("_")[0]
            return "real" if prefix in ("01", "02", "03", "04") else "synthetic"

        report["provenance_groups"][name] = {}
        report["setting_distributions"][name] = {}
        setting_guesses = predictions("setting")
        for group in ("real", "synthetic"):
            indices = [i for i, t in enumerate(tracks) if provenance(t) == group]
            report["provenance_groups"][name][group] = metrics(
                [actual[i] for i in indices],
                [guesses[i] for i in indices],
                labels,
                [clusters[i] for i in indices],
            )
            report["setting_distributions"][name][group] = dict(
                Counter(setting_guesses[i] or "abstain" for i in indices)
            )
        if name == "llm":
            groups = {}
            for group in ("tag", "filename"):
                indices = [i for i, t in enumerate(tracks) if t.get("title_source") == group]
                groups[group] = metrics(
                    [actual[i] for i in indices],
                    [guesses[i] for i in indices],
                    labels,
                    [clusters[i] for i in indices],
                )
            report["llm_title_groups"] = groups
    if similarities is not None:
        guesses = []
        for i in range(len(tracks)):
            candidates = [j for j in range(len(tracks)) if clusters[i] != clusters[j]]
            guesses.append(
                actual[max(candidates, key=lambda j: similarities[i, j])] if candidates else None
            )
        report["leave_cluster_out_1nn_baseline"] = metrics(actual, guesses, labels, clusters)
    report["tag_run"] = store.cached("last_tag_" + namespace)
    report["gemini_requests_reserved"] = store.cached("gemini_requests") or 0
    return report
