from pathlib import Path

from fastapi.testclient import TestClient

from soundlib.db import Store
from soundlib.review import create_app, review_track


def test_review_persists_and_protects_writes(tmp_path: Path) -> None:
    store = Store(tmp_path)
    store.save(
        {
            "id": "t123",
            "hash": "abc",
            "kind": "bgm",
            "reviewed": False,
            "rating": 0,
            "tags": {
                "cue": "battle",
                "setting": "eastern_fantasy",
                "intensity": 3,
                "vocals": False,
            },
        }
    )
    client = TestClient(create_app(tmp_path), base_url="http://127.0.0.1")
    page = client.get("/")
    assert page.status_code == 200
    assert 'lang="ru"' in page.text
    assert client.get("/api/tracks").json()["tracks"][0]["id"] == "t123"
    assert client.post("/api/tracks/t123", json={"rating": 1}).status_code == 403
    token = page.text.split("token='")[1].split("'")[0]
    assert (
        client.post("/api/tracks/t123", json=[1], headers={"X-Review-Token": token}).status_code
        == 422
    )
    assert (
        client.post(
            "/api/tracks/t123", json={"rating": 8}, headers={"X-Review-Token": token}
        ).status_code
        == 422
    )
    assert (
        client.post(
            "/api/tracks/t123", json={"rating": 1}, headers={"X-Review-Token": token}
        ).status_code
        == 200
    )
    assert store.get("t123")["reviewed"] is True
    review_track(store, "t123", -1)
    assert store.get("t123")["rating"] == -1
    assert client.get("/", headers={"Host": "evil.example"}).status_code == 400
    store.close()
