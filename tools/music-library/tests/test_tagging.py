from soundlib.tagging import llm_metadata, merge


def test_weighted_merge_and_abstention() -> None:
    result = merge(
        {
            "clap": {"tags": {"cue": "battle", "setting": "eastern_fantasy"}, "confidence": 0.8},
            "llm": {"tags": {"cue": "comedy"}, "confidence": 0.9},
            "features": {"tags": {"intensity": 3, "vocals": False}, "confidence": 0.5},
        },
        "bgm",
    )
    assert result["sources"] == ["clap", "features"]
    assert result["tags"]["cue"] == "battle"
    assert result["tags"]["intensity"] == 3
    assert 0 < result["confidence"] < 1
    assert merge({}, "bgm")["confidence"] == 0


def test_blind_metadata_has_no_path() -> None:
    track = {
        "title": "test",
        "album": "ost",
        "artist": "artist",
        "source_path": "SECRET_GROUND_TRUTH/file.mp3",
    }
    assert "SECRET" not in str(llm_metadata(track, True))
    assert "SECRET" in str(llm_metadata(track, False))


def test_ambient_merge() -> None:
    assert merge({"clap": {"tags": {"ambient": "rain"}, "confidence": 0.7}}, "ambient")["tags"] == {
        "ambient": "rain"
    }
