"""A whole search against stand-in websites. No real key or website is used."""
import json
import time

import httpx
import pytest
from fastapi.testclient import TestClient

from app import crawl, pipeline, verify
from app.config import settings
from app.main import app

HTML = {"content-type": "text/html"}
SITES = {
    "snowpine.in": {
        "/": "<title>Snow Pine Resort</title><p>A luxury resort in Manali.</p><a href='/contact'>Contact</a><a href='/private'>x</a><a href='http://127.0.0.1/admin/contact'>y</a>",
        "/contact": "<p>Evening bonfire in our garden.</p><p>purchase@snowpine.in</p><p>+91 98160 12345</p>",
    },
    "riverview.in": {"/": "<title>River View Hotel</title><p>River View Hotel, Manali. Write to stay@riverview.in</p>"},
    "wrong.in": {"/": "<title>Some shop</title><p>We sell shoes in Manali.</p>"},
    "closed.in": {"/": "<title>Closed Gate Hotel</title><p>Manali</p>"},
    "expo.in": {"/": "<title>Hotel Expo 2090</title><p>12-14 March 2090, Bharat Mandapam, New Delhi</p><p>Meet hoteliers and trade buyers.</p><p>Stall price Rs 1,50,000</p><p>stall@expo.in</p>"},
    "oldexpo.in": {"/": "<title>Old Expo</title><p>12-14 March 2019, New Delhi. a@oldexpo.in</p>"},
}
PLACES = [("p1", "Snow Pine Resort", "https://snowpine.in/"), ("p2", "River View Hotel", "https://riverview.in/"),
          ("p3", "Lost Hotel", "https://wrong.in/"), ("p4", "Closed Gate Hotel", "https://closed.in/"), ("p5", "No Site Inn", None)]


def answer(req: httpx.Request) -> httpx.Response:
    host, path = req.url.host, req.url.path
    if host == "places.googleapis.com":
        assert req.headers["x-goog-api-key"] == "test" and "places.websiteUri" in req.headers["x-goog-fieldmask"]
        return httpx.Response(200, json={"places": [{"id": i, "displayName": {"text": n}, **({"websiteUri": w} if w else {})} for i, n, w in PLACES]})
    if host == "api.search.brave.com":
        rows = ["https://10times.com/expo", "https://expo.in/", "https://oldexpo.in/"]
        return httpx.Response(200, json={"web": {"results": [{"title": "x", "url": u} for u in rows]}})
    if path == "/robots.txt":
        if host == "closed.in":
            return httpx.Response(200, text="User-agent: *\nDisallow: /")
        return httpx.Response(404)
    assert host in SITES, f"must never be opened: {req.url}"
    body = SITES[host].get(path)
    return httpx.Response(200, text=body, headers=HTML) if body else httpx.Response(404)


@pytest.fixture
def web(monkeypatch):
    async def mail(_):
        return True

    monkeypatch.setattr(verify, "mail_domain_ok", mail)
    monkeypatch.setattr(crawl, "lookup", lambda h: [h if h[0].isdigit() else "93.184.216.34"])
    monkeypatch.setattr(pipeline, "make_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(answer)))
    with TestClient(app) as c:
        yield c


def finish(web, **body):
    r = web.post("/searches", json=body)
    assert r.status_code == 201, r.text
    for _ in range(100):
        s = web.get(f"/searches/{r.json()['id']}").json()
        if s["status"] != "running":
            return s, web.get(f"/searches/{s['id']}/results").json()
        time.sleep(0.05)
    raise AssertionError("search did not finish")


def test_hotel_search(web):
    s, rows = finish(web, query="Manali, luxury hotels", cities=["Manali"])
    assert s["status"] == "done" and s["counts"] == {"found": 5, "checked": 2, "skipped": 3, "suitable": 1, "review": 1}
    top = rows[0]
    assert (top["name"], top["score"], top["outcome"]) == ("Snow Pine Resort", 90, "suitable")
    outdoor = next(f for f in top["facts"] if f["key"] == "outdoor_space")
    assert outdoor["sourceSentence"] == "Evening bonfire in our garden." and outdoor["sourceUrl"] == "https://snowpine.in/contact"
    assert top["contacts"][0]["email"] == "purchase@snowpine.in" and top["contacts"][0]["status"] == "verified"
    assert any("does not allow" in n for n in s["notes"]) and any("another property" in n for n in s["notes"])
    again = web.post(f"/records/{top['id']}/check-again").json()
    assert again["id"] == top["id"] and again["score"] == 90
    assert web.get("/searches").json()[0]["id"] == s["id"]


def test_event_search_skips_directories_and_old_events(web):
    s, rows = finish(web, query="hotel expo", kind="event", cities=["New Delhi"])
    assert [r["website"] for r in rows] == ["https://expo.in/"]
    assert rows[0]["score"] == 100
    assert any("over" in n for n in s["notes"])


def test_errors_are_shown_not_hidden(web):
    settings.google_key = ""
    s, rows = finish(web, query="Manali", cities=["Manali"])
    assert s["status"] == "failed" and "GOOGLE_PLACES_KEY" in s["error"] and rows == []
    assert web.post("/searches", json={"query": "mountain", "cities": []}).status_code == 422
    assert web.post("/searches", json={"query": "xx", "cities": ["Atlantis"]}).status_code == 422
    assert web.get("/searches/none").status_code == 404
    assert "test" not in json.dumps(web.get("/health").json())


def test_language_model_answers_are_checked(web, monkeypatch):
    settings.llm_provider, settings.anthropic_key = "claude", "k"

    def with_model(req):
        if req.url.host != "api.anthropic.com":
            return answer(req)
        sent = json.loads(req.content)
        assert sent["output_config"]["format"]["type"] == "json_schema"
        out = {"facts": [{"key": "buying_signal", "value": "true", "sentence": "We are renovating next month.", "page": 0}],
               "people": [{"name": "Invented Person", "role": "Owner", "email": "boss@snowpine.in", "phone": None, "sentence": "Invented Person, Owner", "page": 0}]}
        return httpx.Response(200, json={"content": [{"type": "text", "text": json.dumps(out)}]})

    monkeypatch.setattr(pipeline, "make_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(with_model)))
    _, rows = finish(web, query="Manali", cities=["Manali"])
    pine = next(r for r in rows if r["name"] == "Snow Pine Resort")
    signal = next(f for f in pine["facts"] if f["key"] == "buying_signal")
    assert signal["status"] == "doubtful" and pine["score"] == 90
    assert all(c["name"] != "Invented Person" and c["email"] != "boss@snowpine.in" for c in pine["contacts"])
