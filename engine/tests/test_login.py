"""The engine's door: the login, the limits for each user, and the queue. Supabase and the backend are stand-ins."""
import asyncio
import logging
import time

import httpx
import pytest
from fastapi.testclient import TestClient

from app import login, pipeline, store
from app.config import settings
from app.main import app
from app.models import Filters, Record, Search

MANALI = {"query": "Manali", "cities": ["Manali"]}


class Doors:
    """Supabase and the Metalit backend. A token is "x.<person>.y"."""

    def __init__(self):
        self.asked: list[str] = []
        self.supabase = {"asha": 200, "ravi": 200, "boss": 200, "stranger": 200, "old": 401}
        self.backend = {"asha": "MEMBER", "ravi": "MEMBER", "boss": "ADMIN", "stranger": 403, "old": 401}
        self.down = False

    def __call__(self, req):
        if self.down:
            raise httpx.ConnectError("down")
        self.asked.append(req.url.host)
        person = req.headers["authorization"].split(".")[1]
        if req.url.host == "auth.test":
            assert req.url.path == "/auth/v1/user" and req.headers["apikey"] == "public"
            code = self.supabase.get(person, 401)
            return httpx.Response(code, json={"id": person} if code == 200 else {})
        assert str(req.url) == "https://backend.test/api/v1/me" and "apikey" not in req.headers
        role = self.backend.get(person, 401)
        return httpx.Response(role, json={}) if isinstance(role, int) else httpx.Response(200, json={"data": {"id": "x", "role": role}})


@pytest.fixture
def doors(monkeypatch):
    app.dependency_overrides.clear()
    d = Doors()
    settings.supabase_url, settings.supabase_key, settings.backend_url = "https://auth.test", "public", "https://backend.test/api/v1"
    monkeypatch.setattr(login, "make_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(d)))
    yield d
    settings.supabase_url = settings.supabase_key = settings.backend_url = ""


@pytest.fixture
def hold(monkeypatch):
    """Searches that go on until they are stopped."""
    async def run(s):
        while s.id not in pipeline.stopping:
            await asyncio.sleep(0.005)
        pipeline.stopping.discard(s.id)
        s.status, s.step = "stopped", "finished"
        store.save_search(s)

    monkeypatch.setattr(pipeline, "run", run)


def as_(person):
    return {"Authorization": f"Bearer x.{person}.y"}


def wait_for(web, search_id, status):
    for _ in range(200):
        s = web.get(f"/searches/{search_id}", headers=as_("asha")).json()
        if s["status"] == status:
            return s
        time.sleep(0.01)
    raise AssertionError(f"still {s['status']}")


def test_every_address_needs_a_login_except_health(doors):
    opened = {"/health", "/docs", "/openapi.json", "/docs/oauth2-redirect"}
    paths = [(m, r.path) for r in app.routes for m in getattr(r, "methods", []) or [] if r.path not in opened and m in ("GET", "POST")]
    assert len(paths) >= 8
    with TestClient(app) as web:
        for method, path in paths:
            r = web.request(method, path.format(search_id="s", record_id="r"), json=MANALI if method == "POST" else None)
            assert r.status_code == 401, (method, path)
        assert web.get("/health").json() == {"ok": True}
    assert doors.asked == []


@pytest.mark.parametrize("header", ["", "Bearer", "Bearer abc", "Basic x.asha.y", "Bearer x.asha.y z", "Bearer " + "a.b.c" * 3000])
def test_rubbish_never_reaches_supabase(doors, header):
    with TestClient(app) as web:
        assert web.get("/searches", headers={"Authorization": header}).status_code == 401
    assert doors.asked == []


def test_only_active_team_members_come_in(doors):
    with TestClient(app) as web:
        assert web.get("/searches", headers=as_("asha")).status_code == 200
        assert web.get("/searches", headers=as_("old")).status_code == 401
        assert web.get("/searches", headers=as_("nobody")).status_code == 401
        assert web.get("/searches", headers=as_("stranger")).status_code == 403  # a real Supabase account, not in the team
        doors.supabase["ravi"] = 401  # the session was closed
        assert web.get("/searches", headers=as_("ravi")).status_code == 401


def test_the_answer_is_remembered_for_a_short_time(doors, monkeypatch):
    with TestClient(app) as web:
        for _ in range(3):
            web.get("/searches", headers=as_("asha"))
        assert len(doors.asked) == 2
        doors.supabase["asha"] = 401
        later = time.monotonic() + login.REMEMBER + 1
        monkeypatch.setattr(login.time, "monotonic", lambda: later)
        assert web.get("/searches", headers=as_("asha")).status_code == 401
    assert not any("asha" in k for k in login._known)


def test_a_problem_never_opens_the_door(doors):
    with TestClient(app) as web:
        doors.backend["asha"] = 500
        assert web.get("/searches", headers=as_("asha")).status_code == 503
        doors.backend["asha"] = "SOMETHING_NEW"
        assert web.get("/searches", headers=as_("asha")).status_code == 403
        doors.down = True
        assert web.get("/searches", headers=as_("ravi")).status_code == 503
        settings.backend_url = ""
        r = web.get("/searches", headers=as_("boss"))
        assert r.status_code == 503 and "not set up" in r.json()["detail"]


def test_the_token_is_never_logged(doors, caplog):
    caplog.set_level(logging.DEBUG)
    with TestClient(app) as web:
        web.get("/searches", headers=as_("asha"))
        doors.down = True
        web.get("/searches", headers=as_("ravi"))
    assert "x.asha.y" not in caplog.text and "x.ravi.y" not in caplog.text


def test_queue_runs_one_after_another(doors, hold):
    settings.at_once = 1
    with TestClient(app) as web:
        ids = [web.post("/searches", json=MANALI, headers=as_(p)).json() for p in ("asha", "asha", "ravi")]
        assert [(s["status"], s["ahead"]) for s in ids] == [("running", 0), ("queued", 1), ("queued", 2)]
        a, b, c = (s["id"] for s in ids)
        assert {s["id"]: s["ahead"] for s in web.get("/searches", headers=as_("ravi")).json()} == {a: 0, b: 1, c: 2}
        web.post(f"/searches/{a}/stop", headers=as_("asha"))
        wait_for(web, b, "running")
        assert web.get(f"/searches/{c}", headers=as_("ravi")).json()["ahead"] == 1
        gone = web.post(f"/searches/{c}/stop", headers=as_("ravi")).json()
        assert gone["status"] == "stopped" and pipeline.waiting == []


def test_only_the_owner_or_an_admin_stops_a_search(doors, hold):
    with TestClient(app) as web:
        s = web.post("/searches", json=MANALI, headers=as_("asha")).json()
        assert web.post(f"/searches/{s['id']}/stop", headers=as_("ravi")).status_code == 403
        assert web.post(f"/searches/{s['id']}/stop", headers=as_("boss")).status_code == 200
        wait_for(web, s["id"], "stopped")


def test_limits_for_each_user(doors, hold):
    settings.at_once, settings.open_per_user, settings.searches_per_day = 1, 2, 3
    with TestClient(app) as web:
        go = lambda who, body=MANALI: web.post("/searches", json=body, headers=as_(who))  # noqa: E731
        assert go("asha", {"query": "Manali", "cities": ["Atlantis"]}).status_code == 422  # a refused search costs nothing
        first, second = go("asha").json(), go("asha").json()
        third = go("asha")
        assert third.status_code == 429 and "waiting or running" in third.json()["detail"]
        assert go("ravi").status_code == 201
        web.post(f"/searches/{second['id']}/stop", headers=as_("asha"))
        assert go("asha").status_code == 201
        web.post(f"/searches/{first['id']}/stop", headers=as_("asha"))
        wait_for(web, first["id"], "stopped")
        fourth = go("asha")
        assert fourth.status_code == 429 and "for today" in fourth.json()["detail"]
        assert web.get("/status", headers=as_("asha")).json()["searches"] == {"used": 3, "limit": 3}
        assert web.get("/status", headers=as_("ravi")).json()["searches"]["used"] == 1


def test_a_full_queue_and_too_many_checks(doors, hold):
    settings.at_once, settings.max_waiting, settings.checks_per_day = 1, 1, 0
    store.save_record(Record(id="r1", kind="hotel", name="A"))
    with TestClient(app) as web:
        codes = [web.post("/searches", json=MANALI, headers=as_(p)).status_code for p in ("asha", "ravi", "boss")]
        assert codes == [201, 201, 429]
        assert store.used_today("boss", "search") == 0
        assert web.post("/records/r1/check-again", headers=as_("asha")).status_code == 429


def test_the_queue_survives_a_restart(doors, hold):
    settings.at_once = 1
    with TestClient(app) as web:
        a = web.post("/searches", json=MANALI, headers=as_("asha")).json()["id"]
        b = web.post("/searches", json=MANALI, headers=as_("asha")).json()["id"]
    assert (store.get_search(a).status, store.get_search(b).status) == ("running", "queued")
    with TestClient(app) as web:
        assert web.get(f"/searches/{a}", headers=as_("asha")).json()["status"] == "failed"
        assert wait_for(web, b, "running")["ahead"] == 0


def test_open_searches_are_found_behind_many_others():
    store.save_search(Search(id="old", query="q", kind="hotel", cities=[], filters=Filters(), limit=5, created_at="2020-01-01T00:00:00Z"))
    for i in range(60):
        store.save_search(Search(id=f"n{i}", query="q", kind="hotel", cities=[], filters=Filters(), limit=5, status="done"))
    assert [s.id for s in store.open_searches()] == ["old"]
