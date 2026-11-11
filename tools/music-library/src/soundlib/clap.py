"""CLAP inference with deterministic distributed 10-second windows and cached embeddings."""

import os
from pathlib import Path
from typing import Any, get_args

import numpy as np
import numpy.typing as npt

from .audio import decode
from .db import Store
from .models import Ambient

MODEL = "laion/clap-htsat-unfused"
REVISION = "8fa0f1c6d0433df6e97c127f64b2a1d6c0dcda8a"
CUES = {
    "slice_of_life": "calm peaceful gentle relaxing instrumental background music for daily life",
    "comedy": "funny playful quirky mischievous comedic instrumental music with pizzicato",
    "mystery": "mysterious curious investigative enigmatic instrumental music",
    "tension": "tense suspenseful urgent anxious dramatic instrumental music",
    "battle": "fast aggressive intense combat action battle instrumental music with pounding drums",
    "epic": "grand majestic powerful heroic epic orchestral music for a mighty ruler",
    "sorrow": "sad sorrowful melancholic grieving slow instrumental music",
    "romance": "tender intimate romantic warm loving instrumental music",
    "awe": "magical wondrous ethereal celestial breathtaking instrumental music",
    "dread": "dark ominous frightening horror unsettling instrumental music",
    "triumph": "victorious triumphant joyful celebratory uplifting fanfare music",
    "aftermath": "quiet exhausted reflective somber instrumental music after a battle",
    "travel": "adventurous wandering journey travelling rhythmic instrumental music",
}
SETTINGS = {
    "eastern_fantasy": [
        "Chinese traditional music, East Asian pentatonic melody",
        "Wuxia and xianxia soundtrack, plucked guqin guzheng pipa and bowed erhu with dizi flute",
        "Chinese fantasy instrumental music with bamboo flute and delicate plucked strings",
    ],
    "western_fantasy": [
        "medieval European fantasy music with lute harp and strings",
        "Western fantasy soundtrack, symphonic orchestra with brass horns and violins",
        "Celtic medieval instrumental music",
    ],
    "modern": [
        "contemporary urban instrumental music with electric guitar and drums",
        "modern pop rock music",
        "contemporary jazz piano music",
    ],
    "scifi": [
        "science fiction electronic synthesizer space soundtrack",
        "futuristic electronic music",
        "cosmic synthesizer science fiction music",
    ],
    "neutral": [
        "simple background music without a distinct cultural style",
        "generic instrumental background music",
        "minimal instrumental accompaniment",
    ],
}


class Clap:
    def __init__(self, root: Path):
        # Avoid transformers starting an unrelated remote model-conversion job/thread.
        os.environ["DISABLE_SAFETENSORS_CONVERSION"] = "true"
        import torch
        from transformers import ClapModel, ClapProcessor

        torch.set_num_threads(4)
        self.torch = torch
        self.processor = ClapProcessor.from_pretrained(MODEL, revision=REVISION)
        self.model = ClapModel.from_pretrained(MODEL, revision=REVISION).eval()
        self.directory = root / "embeddings"
        self.directory.mkdir(exist_ok=True)
        self.text_cache: dict[tuple[str, ...], npt.NDArray[Any]] = {}

    def text(self, texts: list[str]) -> npt.NDArray[Any]:
        key = tuple(texts)
        if key not in self.text_cache:
            inputs = self.processor(text=texts, return_tensors="pt", padding=True)
            with self.torch.inference_mode():
                vector = self.model.get_text_features(**inputs).cpu().numpy()
            self.text_cache[key] = vector / np.maximum(
                np.linalg.norm(vector, axis=1, keepdims=True), 1e-9
            )
        return self.text_cache[key]

    def audio(self, track: dict[str, Any]) -> npt.NDArray[Any]:
        path = self.directory / (track["hash"] + "-clap-v1.npy")
        if path.exists():
            return np.load(path, allow_pickle=False)
        duration = track["duration"]
        vectors = []
        for start in np.linspace(0, max(0.0, duration - 10), 3):
            audio = decode(Path(track["source_path"]), sr=48000, start=float(start), seconds=10)
            inputs = self.processor(audio=audio, sampling_rate=48000, return_tensors="pt")
            with self.torch.inference_mode():
                vectors.append(self.model.get_audio_features(**inputs).cpu().numpy()[0])
        vector = np.mean(vectors, axis=0)
        vector /= max(float(np.linalg.norm(vector)), 1e-9)
        temporary = path.with_suffix(".tmp")
        with temporary.open("wb") as stream:
            np.save(stream, vector, allow_pickle=False)
        temporary.replace(path)
        return vector

    def classify(self, vector: npt.NDArray[Any], prompts: dict[Any, Any]) -> dict[str, Any]:
        labels = list(prompts)
        scores = np.array(
            [
                float(np.mean(self.text([value] if isinstance(value, str) else value) @ vector))
                for value in prompts.values()
            ]
        )
        probabilities = np.exp((scores - scores.max()) * 10)
        probabilities /= probabilities.sum()
        winner = int(np.argmax(scores))
        return {
            "label": labels[winner],
            "confidence": float(probabilities[winner]),
            "scores": {
                str(label): float(score) for label, score in zip(labels, scores, strict=True)
            },
        }

    def propose(self, track: dict[str, Any]) -> dict[str, Any]:
        vector = self.audio(track)
        prompts: dict[str, dict[Any, Any]] = {
            "cue": {
                cue: [
                    description,
                    description
                    + ", Chinese wuxia xianxia soundtrack with guqin erhu pipa and dizi",
                ]
                for cue, description in CUES.items()
            },
            "setting": SETTINGS,
            "intensity": {
                1: "soft quiet calm low energy music",
                2: "moderately energetic music",
                3: "very intense energetic loud powerful music",
            },
            "vocals": {
                False: "instrumental music without singing or speech",
                True: "music with a person singing vocals",
            },
        }
        if track["kind"] == "ambient":
            prompts = {
                "ambient": {
                    label: "The sound of " + label.replace("_", " ") for label in get_args(Ambient)
                }
            }
            prompts["ambient"]["none"] = "silence or music without environmental sounds"
        evidence = {field: self.classify(vector, values) for field, values in prompts.items()}
        return {
            "tags": {field: item["label"] for field, item in evidence.items()},
            "field_confidence": {field: item["confidence"] for field, item in evidence.items()},
            "confidence": float(np.mean([item["confidence"] for item in evidence.values()])),
            "evidence": evidence,
        }

    def search(self, store: Store, query: str, limit: int = 10) -> list[dict[str, Any]]:
        query_vector = self.text([query])[0]
        scores = [
            {"id": t["id"], "title": t["title"], "score": float(self.audio(t) @ query_vector)}
            for t in store.tracks()
        ]
        return sorted(scores, key=lambda row: row["score"], reverse=True)[:limit]
