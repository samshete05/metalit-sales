"""Better search results: spelling, contacts with proof, scores with reasons, second tries and saved results."""
import asyncio

import httpx
import pytest
from fastapi.testclient import TestClient

from app import crawl, pipeline, store, verify
from app.config import settings
from app.crawl import Page
from app.extract import by_rules, people
from app.main import app
from app.models import Contact, Fact, Filters, PreviewRequest, Record, Search
from app.score import score
from app.understand import understand

HTML = {"content-type": "text/html"}


def ask(q):
    return understand(PreviewRequest(query=q))


@pytest.mark.parametrize("q,city", [
    ("Mussorie", "Mussoorie"), ("hotels in mussorie", "Mussoorie"), ("Simla", "Shimla"), ("darjeling resorts", "Darjeeling"),
    ("Nanital", "Nainital"), ("dharmshala", "Dharamshala"), ("luxury hotels manalli", "Manali"), ("Udiapur", "Udaipur"),
])
def test_spelling_mistakes_are_corrected_and_shown(q, city):
    p = ask(q)
    assert p.interpretation == "place" and [c.city for c in p.cities] == [city] and "We read" in p.message


@pytest.mark.parametrize("q", ["Raipur", "Kasol", "Snow Pine Resort", "Udaan Retreat"])
def test_other_names_are_not_corrected(q):
    p = ask(q)
    assert p.interpretation == "name" and "We read" not in p.message


@pytest.mark.parametrize("q", ["hilly areas", "peaks", "luxury resorts in hilly areas"])
def test_words_for_hills_and_mountains(q):
    p = ask(q)
    assert p.interpretation == "tag" and "Manali" in [c.city for c in p.cities]


def test_contacts_follow_the_order_and_keep_the_exact_line():
    page = Page("https://a.in/contact", "", "\n".join([
        "Write to info@a.in", "Sales: sales@a.in", "Purchase department: buy@a.in",
        "Owner: Mr Vikram Sen, vikram@a.in", "General Manager: Ms Asha Rao, asha@a.in, +91 98160 12345",
    ]))
    got = people([page])
    assert [p.role for p in got] == ["General manager", "Owner", "Purchase", "Sales", "General contact"]
    assert (got[0].name, got[0].email, got[0].phone) == ("Ms Asha Rao", "asha@a.in", "+91 98160 12345")
    assert got[0].sentence == "General Manager: Ms Asha Rao, asha@a.in, +91 98160 12345"
    assert got[1].phone is None


def test_a_line_about_two_people_gives_nobody_a_name():
    got = people([Page("u", "", "General Manager Mr Amit Roy gm@a.in, Owner Mr Dev Sen owner@a.in")])
    assert [(p.role, p.name) for p in got] == [("General manager", None), ("Owner", None)]
    assert people([Page("u", "", "Assistant General Manager: x@a.in")])[0].role == "General contact"


def checked(pages, monkeypatch):
    async def mail(_):
        return True

    monkeypatch.setattr(verify, "mail_domain_ok", mail)
    return asyncio.run(verify.check_people(people(pages), pages, True, "r"))


def test_a_contact_is_never_confirmed_by_a_person_on_its_own(monkeypatch):
    c = checked([Page("https://a.in/contact", "", "General Manager: Ms Asha Rao, asha@a.in")], monkeypatch)[0]
    assert (c.id, c.name, c.status, c.confirmed_by_person) == ("r-c1", "Ms Asha Rao", "verified", False)
    assert c.source_url == "https://a.in/contact" and c.source_sentences == ["General Manager: Ms Asha Rao, asha@a.in"]


def test_new_facts_are_found_with_their_sentence():
    lines = {
        "fire_dining": "Dine under the stars beside a bonfire.", "open_space": "Our rooftop has a view of the valley.",
        "weddings": "We host weddings for 200 guests.", "buying_signal": "Our newly renovated wing is ready.",
    }
    found = {f.key: f.sentence for f in by_rules("hotel", [Page("u", "", "\n".join(lines.values()))])}
    assert {k: found[k] for k in lines} == lines


def test_every_point_has_its_reason():
    keys = ("fire_dining", "open_space", "cold_location", "luxury", "buying_signal", "weddings")
    facts = [Fact(key=k, label=k, value=True, status="confirmed", source_sentence=f"About {k}.", source_url="https://a.in/") for k in keys]
    good = Contact(id="c", email="a@a.in", status="verified", source_sentences=["Write to a@a.in"], source_url="https://a.in/contact")
    r = score(Record(id="1", kind="hotel", name="A", facts=facts, contacts=[good]))
    assert r.score == 100 == sum(x.max for x in r.score_reasons)
    assert all(x.why and x.source_url for x in r.score_reasons)
    facts[0].status, facts[0].problem = "doubtful", "The sentence was not found on the page"
    r = score(r)
    assert r.score == 80 and r.score_reasons[0].points == 0 and "Needs a check" in r.score_reasons[0].why


def test_saved_name_comes_from_the_hotels_own_website():
    page = Page("https://www.snowpine.in/", "SNOW PINE Resort & Spa | Manali", "Stay with us.")
    assert verify.own_name("Snow Pine Resort", [page], "Manali") == "SNOW PINE Resort"
    assert verify.own_name("Snow Pine Manali by Google", [page], "Manali") == "SNOW PINE Resort & Spa"
    assert verify.own_name("River View", [Page("https://www.river.in/", "Home", "Hello")]) == "river.in"


def test_searches_saved_before_this_change_still_open():
    old = {"id": "1", "kind": "hotel", "name": "A", "contacts": [{"id": "c", "email": "a@a.in", "status": "verified"}],
           "facts": [{"key": "outdoor_space", "label": "Outdoor space", "value": True, "status": "confirmed"}],
           "score_reasons": [{"label": "Outdoor space", "points": 30, "max": 30}]}
    r = Record.model_validate(old)
    assert r.contacts[0].source_sentences == [] and not r.contacts[0].confirmed_by_person and score(r).score == 60  # 40 outdoor space, 20 contact


# ---------- whole searches ----------

class Net:
    """A stand-in internet. It counts the visits, and can fail."""

    def __init__(self):
        self.visits: dict[str, int] = {}
        self.fail: dict[str, list[int]] = {}
        self.google = 0
        self.google_stops_after = 99

    def __call__(self, req):
        host, path = req.url.host, req.url.path
        if host == "places.googleapis.com":
            self.google += 1
            if self.google > self.google_stops_after:
                return httpx.Response(500)
            n = self.google
            return httpx.Response(200, json={"places": [{"id": f"p{n}", "displayName": {"text": f"Pine{n} Lodge"}, "websiteUri": f"https://pine{n}.in/"}]})
        if path == "/robots.txt":
            return httpx.Response(404)
        self.visits[host + path] = self.visits.get(host + path, 0) + 1
        codes = self.fail.get(host + path)
        if codes:
            code = codes.pop(0)
            if code:
                return httpx.Response(code)
        name = host.split(".")[0].title()
        return httpx.Response(200, headers=HTML, text=f"<title>{name} Lodge</title><p>Bonfire in Manali.</p><p>Write to gm@{host}</p>")


@pytest.fixture
def net(monkeypatch):
    async def mail(_):
        return True

    n = Net()
    monkeypatch.setattr(verify, "mail_domain_ok", mail)
    monkeypatch.setattr(crawl, "lookup", lambda h: ["93.184.216.34"])
    monkeypatch.setattr(pipeline, "make_client", lambda: httpx.AsyncClient(transport=httpx.MockTransport(n)))
    return n


def search(**more):
    return Search(**{"id": "s1", "query": "Manali", "kind": "hotel", "cities": ["Manali"], "filters": Filters(), "limit": 7, **more})


def test_a_failed_website_is_tried_once_more(net):
    net.fail = {"pine1.in/": [503, 0], "pine2.in/": [503, 503, 0]}
    s = asyncio.run(pipeline.run(search()))
    assert [r.name for r in store.results("s1")] == ["Pine1 Lodge"] and s.counts.skipped == 1
    assert net.visits == {"pine1.in/": 2, "pine2.in/": 2}


def test_a_refusal_is_not_tried_again(net):
    net.fail = {"pine1.in/": [403, 0]}
    asyncio.run(pipeline.run(search()))
    assert net.visits["pine1.in/"] == 1


def test_results_are_kept_when_google_stops_halfway(net):
    net.google_stops_after = 1
    s = asyncio.run(pipeline.run(search()))
    assert s.status == "done" and len(store.results("s1")) == 1 and any("Not every city" in n for n in s.notes)


def test_finished_results_survive_a_crash(net, monkeypatch):
    def broken(*_):
        raise RuntimeError("boom")

    real = pipeline.wrap_up
    calls = []
    monkeypatch.setattr(pipeline, "wrap_up", lambda *a: real(*a) if calls else (calls.append(1), broken()))
    s = asyncio.run(pipeline.run(search()))
    assert s.status == "stopped" and s.error is None and len(store.results("s1")) == 2


def test_finished_results_survive_a_restart():
    store.save_search(search())
    store.save_record(Record(id="r1", kind="hotel", name="A", outcome="review"), "s1")
    store.save_search(search(id="s2"))
    with TestClient(app) as web:
        kept, empty = web.get("/searches/s1").json(), web.get("/searches/s2").json()
        assert len(web.get("/searches/s1/results").json()) == 1
    assert (kept["status"], kept["counts"]["review"]) == ("stopped", 1) and "restarted" in kept["notes"][-1]
    assert empty["status"] == "failed" and "restarted" in empty["error"]


def test_only_the_best_results_stay(net):
    asyncio.run(pipeline.run(search(limit=1)))
    assert len(store.results("s1")) == 1


def test_without_brave_hotels_work_and_events_say_why(net):
    settings.brave_key = ""
    assert asyncio.run(pipeline.run(search())).status == "done"
    for kind in ("event", "magazine"):
        s = asyncio.run(pipeline.run(search(id=kind, kind=kind)))
        assert s.status == "failed" and "not switched on yet" in s.error and "Hotel search works without it" in s.error


def test_missing_points_say_the_true_reason():
    facts = [Fact(key="fire_dining", label="x"), Fact(key="cold_location", label="x", value=False, status="confirmed")]
    why = {x.label: x.why for x in score(Record(id="1", kind="hotel", name="A", facts=facts)).score_reasons}
    assert why["Cold location"] == "Evenings are not cold here, says Metalit's list"
    assert why["Bonfire or outdoor dining"] == "Not found on the website"
    assert why["Contact on the official website"] == "No email that can receive mail was found"
    dear = Record(id="2", kind="event", name="E", facts=[Fact(key="cost", label="x", value="₹90,00,000", status="confirmed")])
    assert {x.label: x.why for x in score(dear).score_reasons}["Cost within budget"] == "₹90,00,000 is above the budget, or is not for a whole stall"


@pytest.mark.parametrize("facts, garden", [(("fire_dining", "open_space", "luxury", "buying_signal", "weddings"), 25), (("outdoor_space", "luxury", "buying_signal"), 40)])
def test_a_warm_city_loses_only_ten_points(facts, garden):
    from app.models import Contact, Fact, Record
    made = [Fact(key=k, label=k, value=True, status="confirmed") for k in facts] + [Fact(key="cold_location", label="Cold location", value=False, status="confirmed")]
    r = score(Record(id="hotel-w", kind="hotel", name="Warm Test Hotel", facts=made, contacts=[Contact(id="c", role="Sales", email="a@example.com", status="verified")]))
    assert r.score == 90 and sum(x.max for x in r.score_reasons) == 100
    assert {x.label: x.max for x in r.score_reasons}["Cold location"] == 10
    assert max(x.max for x in r.score_reasons) == garden
