"""Closed taxonomy and schemas transcribed from docs/MUSIC_CONTRACT.md."""

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, RootModel, model_validator

Cue = Literal[
    "slice_of_life",
    "comedy",
    "mystery",
    "tension",
    "battle",
    "epic",
    "sorrow",
    "romance",
    "awe",
    "dread",
    "triumph",
    "aftermath",
    "travel",
]
Setting = Literal["eastern_fantasy", "western_fantasy", "modern", "scifi", "neutral"]
Ambient = Literal[
    "rain",
    "storm",
    "wind",
    "forest",
    "river",
    "sea",
    "cave",
    "night_insects",
    "campfire",
    "tavern",
    "crowd",
    "city",
    "market",
    "temple",
    "battlefield_distant",
    "none",
]
Intensity = Literal[1, 2, 3]
Confidence = Annotated[float, Field(ge=0, le=1)]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class MusicTags(StrictModel):
    cue: Cue
    intensity: Intensity
    setting: Setting
    vocals: bool


class AmbientTags(StrictModel):
    ambient: Ambient


class MusicProposal(MusicTags):
    confidence: Confidence


class AmbientProposal(AmbientTags):
    confidence: Confidence


class Playback(StrictModel):
    id: str = Field(pattern=r"^[ta][a-z0-9]+$")
    path: str
    loudness_lufs: float
    duration: float = Field(gt=0)
    loop: tuple[float, float] | None
    loop_confidence: Confidence = 0
    reviewed: bool
    rating: Literal[-1, 0, 1]

    @model_validator(mode="after")
    def valid_loop(self) -> "Playback":
        if self.loop is not None and not 0 <= self.loop[0] < self.loop[1] <= self.duration:
            raise ValueError("Loop must lie inside processed audio duration")
        if self.loop is not None and self.loop_confidence < 0.94:
            raise ValueError("Non-null loop requires confidence >= 0.94")
        return self


class MusicTrack(Playback, MusicTags):
    path: str = Field(pattern=r"^bgm/t[a-z0-9]+\.opus$")
    title: str
    album: str
    artist: str
    source: str
    license: str
    attribution: str | None
    bpm: float = Field(ge=0)
    mode: Literal["major", "minor"]
    intro_skip: float = Field(ge=0)
    tag_confidence: Confidence
    tag_sources: list[Literal["llm", "clap", "features"]]


class AmbientTrack(Playback, AmbientTags):
    path: str = Field(pattern=r"^ambient/a[a-z0-9]+\.opus$")


class MusicLibrary(RootModel[list[MusicTrack]]):
    pass


class AmbientLibrary(RootModel[list[AmbientTrack]]):
    pass


class Slot(StrictModel):
    cue: Cue
    setting: Setting
    intensity: Intensity
    count: int = Field(ge=1, le=40)


class Palette(StrictModel):
    slots: list[Slot]


class Leitmotif(StrictModel):
    kind: Literal["character", "location"]
    name: str
    chapters: int = Field(ge=0)


class Demand(StrictModel):
    bookId: str
    title: str
    scenes: int = Field(ge=0)
    chapters: int = Field(ge=0)
    cue: dict[Cue, Confidence]
    intensity: dict[Literal["1", "2", "3"], Confidence]
    setting: dict[Setting, Confidence]
    cue_by_setting: dict[Setting, dict[Cue, Confidence]] = Field(default_factory=dict)
    ambient: dict[Ambient, Confidence] = Field(default_factory=dict)
    leitmotif_candidates: list[Leitmotif] = Field(default_factory=list)
    suggested_palette: Palette | None = None


def validate_tags(tags: dict[str, Any], kind: str) -> dict[str, Any]:
    cls = AmbientTags if kind == "ambient" else MusicTags
    return cls.model_validate(tags).model_dump()
