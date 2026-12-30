"""Step 2. Find candidates with Google Places (hotels) and Brave Search (events, magazines)."""
from dataclasses import dataclass
from datetime import date
from urllib.parse import urlsplit

import httpx

from . import store
from .config import EngineError, settings

PLACES_URL = "https://places.googleapis.com/v1/places:searchText"
BRAVE_URL = "https://api.search.brave.com/res/v1/web/search"

# Directories, social and booking sites can never confirm a fact, and we do not read them.
NOT_OFFICIAL = {
    "10times.com", "tradeindia.com", "indiamart.com", "justdial.com", "eventbrite.com", "allevents.in", "wikipedia.org",
    "linkedin.com", "facebook.com", "instagram.com", "x.com", "twitter.com", "youtube.com", "pinterest.com", "reddit.com",
    "quora.com", "tripadvisor.com", "tripadvisor.in", "booking.com", "makemytrip.com", "agoda.com", "goibibo.com",
    "expedia.com", "airbnb.com", "airbnb.co.in", "google.com", "amazon.in", "amazon.com", "flipkart.com", "magzter.com",
    "medium.com", "trivago.in", "cleartrip.com", "yatra.com", "tradefairdates.com", "eventseye.com",
}


@dataclass
class Candidate:
    name: str
    website: str | None
    city: str | None
    place_id: str | None = None


def domain(url: str | None) -> str:
    host = (urlsplit(url or "").hostname or "").lower()
    return host.removeprefix("www.")


def is_official(url: str | None) -> bool:
    d = domain(url)
    return bool(d) and not any(d == n or d.endswith("." + n) for n in NOT_OFFICIAL)


def _check(r: httpx.Response, service: str) -> dict:
    if r.status_code in (401, 403):
        raise EngineError(f"{service} refused the key. Check the key and that the API is enabled.")
    if r.status_code == 429:
        raise EngineError(f"{service} says too many requests were sent. Wait and try again.")
    if r.status_code >= 400:
        raise EngineError(f"{service} returned an error ({r.status_code}).")
    return r.json()


async def find_hotels(client: httpx.AsyncClient, text: str, city: str | None) -> list[Candidate]:
    if not settings.google_key:
        raise EngineError("GOOGLE_PLACES_KEY is missing. Add it to engine/.env and restart the engine.")
    store.spend("google")
    r = await client.post(
        PLACES_URL,
        headers={
            "X-Goog-Api-Key": settings.google_key,
            "X-Goog-FieldMask": "places.id,places.displayName,places.websiteUri,places.businessStatus",
        },
        json={"textQuery": text, "pageSize": 20, "regionCode": "IN", "languageCode": "en"},
        timeout=20,
    )
    return [
        Candidate(name=p.get("displayName", {}).get("text", ""), website=p.get("websiteUri"), city=city, place_id=p["id"])
        for p in _check(r, "Google Places").get("places", [])
        if p.get("businessStatus", "OPERATIONAL") == "OPERATIONAL"
    ]


async def web_search(client: httpx.AsyncClient, text: str, city: str | None) -> list[Candidate]:
    if not settings.brave_key:
        raise EngineError("Event and magazine search is not switched on yet. It needs BRAVE_SEARCH_KEY in engine/.env. Hotel search works without it.")
    store.spend("brave")
    r = await client.get(
        BRAVE_URL,
        headers={"X-Subscription-Token": settings.brave_key, "Accept": "application/json"},
        params={"q": text, "count": 20, "country": "IN", "search_lang": "en"},
        timeout=20,
    )
    rows = _check(r, "Brave Search").get("web", {}).get("results", [])
    return [Candidate(name=x.get("title", ""), website=x["url"], city=city) for x in rows if x.get("url")]


def queries(kind: str, query: str, interpretation: str, cities: list[str], property_type: str | None) -> list[tuple[str, str | None]]:
    """The searches to run, each with the city it belongs to."""
    if kind == "magazine":
        return [
            ("luxury hospitality magazine India advertise contact", None),
            ("hotel design architecture magazine India media kit advertise", None),
            ("home decor outdoor living magazine India advertise with us", None),
            ("in-room hotel guest magazine India publisher advertise", None),
            (f"new luxury lifestyle magazine launch India {date.today().year} advertise", None),
        ]
    if kind == "event":
        this = date.today()
        years = f"{this.year + 1}" if this.month >= 10 else f"{this.year}"
        return [
            q for c in cities for q in (
                (f"hospitality hotel exhibition {c} {years} exhibitors book stall", c),
                (f"home decor outdoor living expo {c} {years} exhibitors", c),
                (f"luxury lifestyle pop-up exhibition {c} {years} participate stall", c),
            )
        ]
    if interpretation == "name":
        return [(f"{query} {c}, India", c) for c in cities] or [(f"{query}, India", None)]
    first = {"villa": "luxury villas", "boutique": "boutique hotel", "heritage": "heritage hotel"}.get(property_type or "", "luxury resort")
    return [q for c in cities for q in ((f"{first} in {c}, India", c), (f"hotel with garden or bonfire in {c}, India", c))]


async def discover(client, kind, query, interpretation, cities, property_type, notes: list[str] | None = None) -> list[Candidate]:
    find = find_hotels if kind == "hotel" else web_search
    seen: set[str] = set()
    out: list[Candidate] = []
    for text, city in queries(kind, query, interpretation, cities, property_type):
        try:
            rows = await find(client, text, city)
        except (EngineError, httpx.HTTPError) as e:
            if not out or notes is None:
                raise
            # Keep what the earlier questions found, such as when the daily limit ends halfway.
            notes.append(f"Not every city was searched. {e if isinstance(e, EngineError) else 'The search service did not answer.'}")
            break
        for c in rows:
            if kind != "hotel" and not is_official(c.website):
                continue
            # Hotel chains share a domain, so hotels compare the full address as well.
            address = (c.website or "").split("?")[0].rstrip("/")
            keys = {k for k in (c.place_id, address if kind == "hotel" else domain(c.website)) if k}
            if keys & seen:
                continue
            seen |= keys
            out.append(c)
    return out
