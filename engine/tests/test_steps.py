"""Each step on its own."""
import asyncio
from datetime import date

import pytest

from app import crawl, store, verify
from app.config import EngineError, settings
from app.crawl import Blocked, Page, check_address, parse
from app.extract import Found, Person, by_rules, dates_in, people
from app.models import Contact, Fact, PreviewRequest, Record
from app.score import rank, rupees, score
from app.understand import DESTINATIONS, understand


def ask(q, kind="hotel", **filters):
    return understand(PreviewRequest(query=q, kind=kind, filters=filters))


def cities(p):
    return [c.city for c in p.cities]


def test_destinations():
    assert len(DESTINATIONS) >= 30


@pytest.mark.parametrize("q,kind,city", [
    ("Manali, luxury hotels", "place", "Manali"), ("hotels in delhi", "place", "New Delhi"), ("mountain", "tag", "Manali"),
    ("snow", "tag", "Manali"), ("hot areas", "tag", "Kolkata"), ("Snow Pine Resort", "name", None),
    ("Snow Pine Resort Manali", "name", "Manali"), ("mountain resorts in Himachal", "place", "Manali"),
])
def test_understand(q, kind, city):
    p = ask(q)
    assert p.interpretation == kind
    assert (city in cities(p)) if city else not p.cities


def test_understand_unclear_and_filters():
    p = ask("summer vacation")
    assert p.interpretation == "unclear" and len(p.choices) == 2
    assert ask(p.choices[0].query).cities and ask(p.choices[1].query).cities
    assert set(cities(ask("mountain", region="South"))) <= {"Ooty", "Kodaikanal", "Munnar", "Chikmagalur"}
    assert ask("snow", region="South").interpretation == "unclear"
    assert ask("luxury expo", "event").cities[0].city == "New Delhi"


def test_dates():
    assert dates_in("12-14 March 2027 at the hall") == (date(2027, 3, 12), date(2027, 3, 14))
    assert dates_in("March 12 to 14, 2027") == (date(2027, 3, 12), date(2027, 3, 14))
    assert dates_in("28th Feb – 2nd Mar 2027") == (date(2027, 2, 28), date(2027, 3, 2))
    assert dates_in("30 Dec to 2 Jan 2028") == (date(2027, 12, 30), date(2028, 1, 2))
    assert dates_in("Open on 5 April 2027") == (date(2027, 4, 5), date(2027, 4, 5))
    assert dates_in("31 February 2027") is None and dates_in("since 1998") is None


def test_parse_and_contacts():
    p = parse("https://a.in/", "<title>A</title><script>x@bad.com</script><p>Our\n <b>garden</b>\n is open.</p>"
              "<a href='mailto:purchase@a.in?subject=x'>Write</a><p>Call +91 98160 12345</p><a href='/contact'>c</a>")
    assert "Our garden is open." in p.text.split("\n")
    assert p.links == ["https://a.in/contact"]
    c = people([p])
    assert (c[0].email, c[0].role, c[0].phone) == ("purchase@a.in", "Purchase", "+91 98160 12345")
    assert not any("bad" in (x.email or "") for x in c)


def test_rules_ignore_negative_sentences():
    p = Page("u", "", "There is no garden here.\nEnjoy a bonfire each evening.")
    f = by_rules("hotel", [p])
    assert [x.sentence for x in f if x.key == "outdoor_space"] == ["Enjoy a bonfire each evening."]


def test_facts_need_proof():
    pages = [Page("u", "", "We have a large garden.\nJoin us 12-14 March 2027.")]
    assert verify.check_fact("hotel", Found("outdoor_space", True, "We have a  LARGE garden.", "u"), pages).status == "confirmed"
    assert verify.check_fact("hotel", Found("outdoor_space", True, "We have a rooftop lawn.", "u"), pages).status == "doubtful"
    ok = Found("start_date", "2027-03-12", "Join us 12-14 March 2027.", "u")
    assert verify.check_fact("event", ok, pages, date(2027, 1, 1)).status == "confirmed"
    assert verify.check_fact("event", ok, pages, date(2028, 1, 1)).problem == "This date has passed"
    wrong = Found("start_date", "2027-05-12", "Join us 12-14 March 2027.", "u")
    assert verify.check_fact("event", wrong, pages, date(2027, 1, 1)).status == "doubtful"


def test_contact_status(monkeypatch):
    answers = {"good.in": True, "dead.in": False, "slow.in": None}

    async def mail(e):
        return answers[e.split("@")[1]]

    monkeypatch.setattr(verify, "mail_domain_ok", mail)
    pages = [Page("u", "", "a@good.in b@dead.in c@slow.in\nAsha Rao, General Manager")]
    folk = [Person(e, None, "Sales", "u") for e in ("a@good.in", "b@dead.in", "c@slow.in", "guess@good.in")]
    folk.append(Person("a@good.in", None, "General Manager", "u", "Asha Rao", "Asha Rao, General Manager"))
    folk.append(Person("c@slow.in", None, "Owner", "u", "Fake Name", "Fake Name, Owner"))
    got = {c.email: c for c in asyncio.run(verify.check_people(folk, pages, True, "r"))}
    assert {k: v.status for k, v in got.items()} == {"a@good.in": "verified", "b@dead.in": "unverified", "c@slow.in": "likely"}
    assert got["a@good.in"].name == "Asha Rao" and got["c@slow.in"].name is None
    wrong_city = asyncio.run(verify.check_people(folk[:1], pages, False, "r"))
    assert wrong_city[0].status == "unverified"


def test_name_and_city():
    pages = [Page("u", "Snow Pine Resort", "Stay with us in Manali.")]
    assert verify.name_matches("Snow Pine Resort Manali", pages, "Manali")
    assert not verify.name_matches("River View Hotel", pages)
    assert verify.city_matches("Manali", pages) and not verify.city_matches("Shimla", pages)


def fact(key, value=True, status="confirmed"):
    return Fact(key=key, label=key, value=value, status=status)


def test_score_adds_up_and_ranks():
    good = Contact(id="c", email="a@b.in", status="verified")
    full = score(Record(id="1", kind="hotel", name="A", city="Manali", contacts=[good],
                        facts=[fact(k) for k in ("outdoor_space", "cold_location", "luxury", "buying_signal")]))
    assert full.score == 100 == sum(r.points for r in full.score_reasons)
    doubt = score(Record(id="2", kind="hotel", name="B", city="Manali", facts=[fact("outdoor_space", status="doubtful"), fact("luxury")]))
    assert doubt.score == 20
    assert [r.id for r in rank([doubt, full], 5)] == ["1", "2"] and len(rank([doubt, full], 1)) == 1
    ev = Record(id="3", kind="event", name="E", contacts=[good],
                facts=[fact("audience_fit"), fact("buyers"), fact("cost", "₹1,20,000"), fact("target_city"), fact("start_date", "2027-01-01"), fact("venue", "X")])
    assert score(ev).score == 100
    ev.facts[2].value = "₹12,000 per sqm"
    assert score(ev).score == 80
    mag = score(Record(id="4", kind="magazine", name="M", contacts=[good], facts=[fact("reader_fit"), fact("issue_date", "May 2027")]))
    assert mag.score == 100


def test_rupees():
    assert rupees("₹1,20,000") == 120000 and rupees("Rs 1.5 lakh") == 150000 and rupees(None) is None


@pytest.mark.parametrize("url", [
    "http://127.0.0.1/", "http://localhost/", "http://169.254.169.254/latest", "http://10.0.0.5/", "http://[::1]/", "ftp://a.in/", "http://8.8.8.8:6379/",
])
def test_private_addresses_are_blocked(url):
    with pytest.raises(Blocked):
        asyncio.run(check_address(url))


def test_daily_limit():
    settings.daily_limits["google"] = 2
    store.spend("google"), store.spend("google")
    with pytest.raises(EngineError, match="limit"):
        store.spend("google")
