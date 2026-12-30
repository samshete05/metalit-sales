"""Each contact must belong to the hotel it is shown for. All hotels here are made up."""
import asyncio

import httpx
import pytest

from app import crawl, pipeline, verify
from app.discover import Candidate

HTML = {"content-type": "text/html"}
CARD = "<div class=card><h3>{}</h3><p>{}</p><p>Phone: <a href='tel:{}'>{}</a></p><p>Email: <a href='mailto:{}'>{}</a></p></div>"


def card(title, address, phone, email):
    return CARD.format(title, address, phone, phone, email, email)


GROUP = {
    "/puducherry/": "<title>Zenda Puducherry</title><h1>Zenda Puducherry</h1><p>A luxury hotel with a rooftop terrace.</p>"
                    "<a href='/contact-us'>Contact</a><a href='/ooty/contact'>Zenda Ooty contact</a><a href='/about-us'>About</a>",
    "/ooty/contact": "<p>Zenda Ooty</p><p>ooty.direct@zendahotels.in</p>",
    "/about-us": "<p>Our lawns and gardens in Ooty host weddings. We are proud of our consistent expansion.</p>",
    "/contact-us": "<h1>Contact us</h1>"
        + card("Zenda Metropolitan", "35 Example Road, Chennai 600017", "+91 44 2816 1000", "sales.chennai@zendahotels.in")
        + card("Zenda Highland", "Hill Road, Ooty 643001", "+91 423 245 0021", "gm.highland@zendahotels.in")
        + card("Zenda Puducherry", "1 Sample Street, Puducherry 605001", "+91 413 220 4401", "gm.zp@zendahotels.in")
        + "<div><p>Central office</p><p>cs@zendahotels.in</p></div>",
}


@pytest.fixture
def read(monkeypatch):
    """Read a made-up website from its start page, as a search does."""
    async def mail(_):
        return True

    monkeypatch.setattr(verify, "mail_domain_ok", mail)
    monkeypatch.setattr(crawl, "lookup", lambda h: ["93.184.216.34"])

    def go(pages, name, city, start="/", host="zendahotels.in"):
        visits = []

        def answer(req):
            visits.append(req.url.path)
            text = pages.get(req.url.path)
            return httpx.Response(200, headers=HTML, text=text) if text else httpx.Response(404)

        async def run():
            async with httpx.AsyncClient(transport=httpx.MockTransport(answer)) as c:
                return await pipeline.examine(c, crawl.Crawler(c), "hotel", Candidate(name, f"https://{host}{start}", city, None), [])

        r = asyncio.run(run())
        r.__dict__["visits"] = visits
        return r

    return go


def emails(r):
    return [c.email for c in r.contacts if c.email]


def test_a_group_page_gives_only_this_hotels_contact(read):
    r = read(GROUP, "Zenda Puducherry", "Puducherry", "/puducherry/")
    best = r.contacts[0]
    assert (best.email, best.phone, best.role, best.belongs_to) == ("gm.zp@zendahotels.in", "+91 413 220 4401", "General manager", "hotel")
    assert emails(r) == ["gm.zp@zendahotels.in", "cs@zendahotels.in"]
    assert r.contacts[1].belongs_to == "group"


def test_another_citys_page_is_not_even_opened(read):
    assert "/ooty/contact" not in read(GROUP, "Zenda Puducherry", "Puducherry", "/puducherry/").__dict__["visits"]


def test_facts_come_from_this_hotels_own_pages(read):
    r = read(GROUP, "Zenda Puducherry", "Puducherry", "/puducherry/")
    assert r.confirmed("open_space") and "rooftop" in r.fact("open_space").source_sentence
    assert r.confirmed("weddings") is None and r.confirmed("buying_signal") is None


def test_a_group_without_a_contact_for_this_hotel_says_so(read):
    pages = {**GROUP, "/contact-us": GROUP["/contact-us"].replace("Puducherry", "Madurai").replace("gm.zp", "gm.zm")}
    r = read(pages, "Zenda Puducherry", "Puducherry", "/puducherry/")
    assert emails(r) == ["cs@zendahotels.in"] and r.contacts[0].belongs_to == "group"
    assert r.outcome == "review" and "group" in r.outcome_reason
    why = next(x for x in r.score_reasons if x.label == "Contact on the official website")
    assert why.points == 0 and "group" in why.why


def test_two_hotels_of_a_group_in_one_city(read):
    pages = {
        "/metro-chennai/": "<title>Zenda Metropolitan Chennai</title><p>A luxury hotel in Chennai.</p><a href='/contact'>Contact</a>",
        "/contact": card("Zenda Metropolitan", "Example Road, Chennai", "+91 44 2816 1000", "info.one@zendahotels.in")
        + card("Zenda Chrome", "Sample Road, Chennai", "+91 44 4391 1000", "info.two@zendahotels.in"),
    }
    r = read(pages, "Zenda Metropolitan Chennai", "Chennai", "/metro-chennai/")
    assert [c.email for c in r.contacts if c.belongs_to == "hotel"] == ["info.one@zendahotels.in"]


@pytest.mark.parametrize("email,shown", [
    ("mumsales", False), ("resvpondy", False), ("sales1.mumbai", False), ("salesahmed", False), ("hhidelhi", False), ("ads.blr", False),
    ("goaresv", True), ("salesgoa", True), ("ahmed", True), ("info", True),
])
def test_city_words_inside_an_email(read, email, shown):
    page = {"/": f"<title>Palmtree Resort Goa</title><p>A resort in Goa.</p><p>{email}@palmtree.in</p><p>front@palmtree.in</p>"}
    r = read(page, "Palmtree Resort", "Goa", host="palmtree.in")
    c = next(c for c in r.contacts if c.email == f"{email}@palmtree.in")
    assert (c.belongs_to == "hotel") is shown


def test_a_phone_is_never_given_to_the_wrong_email(read):
    pages = {"/": "<title>Palmtree Resort</title><p>A resort in Goa.</p><p>0832 675 0000</p><div>"
             + card("Sales", "", "+91 98160 12345", "sales@palmtree.in") + card("Stay", "", "+91 98160 54321", "booking@palmtree.in")
             + "</div><p>owner@palmtree.in</p>"}
    got = {c.email: c.phone for c in read(pages, "Palmtree Resort", "Goa", host="palmtree.in").contacts if c.email}
    assert got == {"sales@palmtree.in": "+91 98160 12345", "booking@palmtree.in": "+91 98160 54321", "owner@palmtree.in": None}


def test_template_text_and_glued_words_are_not_contacts(read):
    pages = {"/": "<title>Palmtree Resort</title><p>A resort in Goa.</p><p>info@mysite.com 123-456-7890</p><p>+91 2345678910</p><p>careers@palmtree.in</p>"
             "<p>Email<a href='mailto:desk@palmtree.in'>desk@palmtree.in</a>Revenue Executive</p>"}
    r = read(pages, "Palmtree Resort", "Goa", host="palmtree.in")
    assert emails(r) == ["desk@palmtree.in"] and [c.phone for c in r.contacts if c.phone] == []


def test_names_are_read_with_their_title(read):
    pages = {"/": "<title>Palmtree Resort</title><p>A resort in Goa.</p><a href='/team'>Our team</a><p>info@palmtree.in</p>",
             "/team": "<h2>Our Team</h2><div><h4>Asha Rao</h4><p>General Manager</p><p>asha.rao@palmtree.in</p></div>"
                      "<div><p>Great stay!</p><h4>Dev Sen</h4><p>General Manager, Other Company</p></div><p>Vikram Nair - Purchase Manager</p>"}
    r = read(pages, "Palmtree Resort", "Goa", host="palmtree.in")
    assert (r.contacts[0].name, r.contacts[0].role, r.contacts[0].email) == ("Asha Rao", "General manager", "asha.rao@palmtree.in")
    assert "Asha Rao" in r.contacts[0].source_sentences[0]
    assert {c.name for c in r.contacts} == {"Asha Rao", "Vikram Nair", None}


def test_contact_details_in_the_hotels_own_page_data(read):
    pages = {"/": """<title>Palmtree Resort</title><p>A resort in Goa.</p><script type="application/ld+json">
      {"@type": "Hotel", "name": "Palmtree Resort", "telephone": "+91 832 675 0000", "email": "gm@palmtree.in", "address": {"addressLocality": "Goa"}}</script>"""}
    c = read(pages, "Palmtree Resort", "Goa", host="palmtree.in").contacts[0]
    assert (c.email, c.phone, c.belongs_to) == ("gm@palmtree.in", "+91 832 675 0000", "hotel")


def test_a_sister_hotels_email_on_a_single_website(read):
    pages = {"/": "<title>Palmtree Resort</title><p>A resort in Goa.</p><p>info@palmtree.in</p><p>info@otherinn.in</p>"}
    r = read(pages, "Palmtree Resort", "Goa", host="palmtree.in")
    assert [(c.email, c.belongs_to) for c in r.contacts] == [("info@palmtree.in", "hotel"), ("info@otherinn.in", "group")]


def test_company_inboxes_are_not_this_hotels(read):
    shared = "".join(card("Zenda Puducherry", "Sample Street, Puducherry", "", f"{x}@zendahotels.in") for x in ("cs", "rso.zp", "investorrelations", "reservations"))
    pages = {**GROUP, "/contact-us": shared + card("Zenda Puducherry", "Sample Street, Puducherry", "", "duty.zp@zendahotels.in")}
    r = read(pages, "Zenda Puducherry", "Puducherry", "/puducherry/")
    assert [c.email for c in r.contacts if c.belongs_to == "hotel"] == ["duty.zp@zendahotels.in"]


def test_a_tagline_is_not_part_of_the_hotels_name(read):
    pages = {"/red-bungalow-kochi/": "<title>Red Bungalow | Heritage Hotel in Fort Kochi</title><p>In Kochi.</p><a href='/contact'>Contact</a>",
             "/contact": card("Blue Courthouse", "Heritage hotel, Fort Kochi", "", "blue@zendahotels.in") + card("Red Bungalow", "Fort Kochi", "", "red@zendahotels.in")}
    r = read(pages, "Red Bungalow | Heritage Hotel in Fort Kochi", "Kochi", "/red-bungalow-kochi/")
    assert [c.email for c in r.contacts if c.belongs_to == "hotel"] == ["red@zendahotels.in"]


def test_a_sister_hotel_in_the_same_city_and_a_split_link(read):
    pages = {"/": "<title>Palmtree Resort</title><p>A resort in Goa.</p><p>info@goasunset.in</p><p>R<a href='mailto:reservation@palmtree.in'>eservation@palmtree.in</a></p>"
             + "".join(f"<p>+91 98160 1230{i}</p>" for i in range(5))}
    r = read(pages, "Palmtree Resort", "Goa", host="palmtree.in")
    assert {c.email: c.belongs_to for c in r.contacts if c.email} == {"reservation@palmtree.in": "hotel", "info@goasunset.in": "group"}
    assert sum(c.email is None for c in r.contacts) == 2


@pytest.mark.parametrize("line, own", [
    ("Luxurious houseboats with views from the shoreline of Mughal gardens, such as Shalimar Bagh.", False),
    ("Hotel near Eden Gardens", False),
    ("Near Mughal Shalimar Garden, Srinagar", False),
    ("A short distance from the hotel, the memorial stands amidst expansive gardens.", False),
    ("The park has reptiles, while the Besant Gardens let you take a pleasant stroll.", False),
    ("Hotel Zenda Garden welcomes you", False),
    ("ZENDA GARDEN", False),
    ("Just five minutes from the airport, a sanctuary within 11 acres of landscaped gardens.", True),
    ("Close to the Mughal Gardens, our hotel has a rooftop terrace.", True),
    ("Since 1962 we are the centre of attraction, with wide lawns.", True),
    ("Private Garden and Non-Smoking Rooms", True),
    ("Garden/Lawn", True),
])
def test_only_the_hotels_own_outdoor_space_counts(line, own):
    from app.crawl import Page
    from app.extract import by_rules
    page = Page("https://zenda.example.in/", "", line, [])
    assert ("open_space" in [f.key for f in by_rules("hotel", [page], "Hotel Zenda Garden")]) is own


@pytest.mark.parametrize("line, key, counts", [
    ("And the bonfire was missing because it should be complimentary.", "fire_dining", False),
    ("The rooftop dining is currently unavailable.", "fire_dining", False),
    ("Join our bonfire every evening.", "fire_dining", True),
    ("There are also wedding boats that are similar to houseboats.", "weddings", False),
    ("We host weddings for 200 guests.", "weddings", True),
])
def test_a_complaint_or_another_meaning_is_not_proof(line, key, counts):
    from app.crawl import Page
    from app.extract import by_rules
    assert (key in [f.key for f in by_rules("hotel", [Page("https://zenda.example.in/", "", line)])]) is counts
