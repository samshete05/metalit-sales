"""Runs the steps in order and saves progress after each website."""
import asyncio
import hashlib
import logging
import re
import uuid
from urllib.parse import urlsplit

import httpx

from . import llm, store
from .belongs import Hotel, fact_pages, places_in, sort_out
from .config import EngineError, settings
from .crawl import Blocked, Crawler
from .discover import Candidate, discover
from .extract import by_rules, people
from .models import Fact, Filters, PreviewRequest, Record, Search, SearchRequest, now
from .score import rank, score
from .understand import destination, understand
from .verify import check_facts, check_people, city_matches, name_matches, own_name

log = logging.getLogger("engine")
AT_ONCE = 3
stopping: set[str] = set()
running: dict[str, asyncio.Task] = {}
waiting: list[Search] = []
closing = False
# The office saves the results of a finished search. See main.py.
after_search = None


class Skip(Exception):
    """This candidate cannot be used. The text says why."""


def make_client() -> httpx.AsyncClient:
    return httpx.AsyncClient(limits=httpx.Limits(max_connections=20))


def record_id(kind: str, c: Candidate) -> str:
    return f"{kind}-{hashlib.sha1((c.place_id or c.website or c.name).encode()).hexdigest()[:12]}"


async def examine(client: httpx.AsyncClient, crawler: Crawler, kind: str, c: Candidate, notes: list[str], rid: str | None = None) -> Record:
    """Read, extract, verify and score one website."""
    if not c.website:
        raise Skip("no website")
    try:
        pages = await crawler.site(c.website, kind, link_rank(c) if kind == "hotel" else None)
    except (Blocked, httpx.HTTPError) as e:
        raise Skip(str(e) if isinstance(e, Blocked) else "website did not answer") from e
    if not sum(len(p.text) for p in pages):
        raise Skip("website has no readable text")

    if kind == "hotel":
        if not name_matches(c.name, pages, c.city):
            raise Skip("website belongs to another property")
        name = own_name(c.name, pages, c.city)
    else:
        name = pages[0].title or c.name  # the organiser's own title, not the search result
    in_city = city_matches(c.city, pages)
    rid = rid or record_id(kind, c)

    hotel = Hotel.of(c.name, c.city, pages[0].url) if kind == "hotel" else None
    about = fact_pages(pages, hotel) if hotel else pages
    found, folk = by_rules(kind, about, c.name if hotel else ""), people(pages, kind, None if hotel else 6)
    try:
        more, named = await llm.read(client, kind, about)
        found, folk = [*more, *found], [*named, *folk]
    except (EngineError, httpx.HTTPError) as e:
        message = str(e) if isinstance(e, EngineError) else "The language model did not answer."
        if message not in notes:
            notes.append(f"{message} Used the built-in rules instead.")

    if hotel:
        folk = sort_out(folk, pages, hotel)
    facts = check_facts(kind, found, pages)
    place = destination(c.city) if c.city else None
    if kind == "hotel" and place:
        facts.insert(1, Fact(
            key="cold_location", label="Cold location", value=place["coldEvenings"], status="confirmed" if in_city else "doubtful",
            source_sentence="From Metalit's destinations list", problem=None if in_city else f"The website does not mention {c.city}",
        ))
    if kind == "event" and c.city:
        facts.append(Fact(
            key="target_city", label="Target city", value=in_city, status="confirmed" if in_city else "doubtful",
            source_url=pages[0].url, problem=None if in_city else f"The website does not mention {c.city}",
        ))
    r = Record(
        id=rid, kind=kind, name=name[:120], city=c.city, state=place["state"] if place else None, website=pages[0].url,
        place_id=c.place_id, facts=facts, contacts=(await check_people(folk, pages, in_city, rid, kind))[:6],
    )
    return judge(score(r))


def link_rank(c: Candidate):
    """On a group's website: this hotel's own pages first, and never the page of a hotel in another city."""
    def rank(start: str, link: str) -> int | None:
        hotel = Hotel.of(c.name, c.city, start)
        if not hotel.shared:
            return 0
        there = places_in(re.sub(r"[-_/.]", " ", urlsplit(link).path))
        if hotel.own_page(link):
            return 100
        return None if there and hotel.city not in there else 200 if "contact" in link.lower() else 0
    return rank


def judge(r: Record) -> Record:
    doubtful = [f for f in r.facts if f.status == "doubtful"]
    start = r.fact("start_date")
    if r.kind == "event" and (not start or start.status == "not_found"):
        r.outcome, r.outcome_reason = "review", "No date found on the organiser's website"
    elif r.kind == "event" and start.problem == "This date has passed":
        r.outcome, r.outcome_reason = "rejected", "The event is over"
    elif r.contacts and all(c.belongs_to == "group" for c in r.contacts):
        r.outcome, r.outcome_reason = "review", "The website shows only contacts of the group, not of this hotel"
    elif not any(c.status == "verified" and c.belongs_to != "group" for c in r.contacts):
        r.outcome, r.outcome_reason = "review", "No working email or phone number was found on the official website"
    elif doubtful:
        r.outcome, r.outcome_reason = "review", f"Check: {', '.join(f.label.lower() for f in doubtful)}"
    elif r.score < 50:
        r.outcome, r.outcome_reason = "review", "Low score"
    else:
        r.outcome, r.outcome_reason = "suitable", None
    return r


def wrap_up(s: Search, records: list[Record]) -> None:
    """Keep the best finished results. Also used when a search ends early."""
    best = rank(records, s.limit)
    store.keep_results(s.id, [r.id for r in best])
    s.counts.checked = len(records)
    s.counts.suitable = sum(r.outcome == "suitable" for r in best)
    s.counts.review = sum(r.outcome == "review" for r in best)
    if len(records) > len(best):
        s.notes.append(f"{len(records) - len(best)} more scored lower and are not shown")


def end_early(s: Search, records: list[Record], why: str) -> None:
    """A problem in the middle must not throw away the work that is done."""
    if records:
        wrap_up(s, records)
        s.status = "stopped"
        s.notes.append(f"{why} These are the results that were finished before that.")
    else:
        s.status, s.error = "failed", why


async def run(search: Search, client: httpx.AsyncClient | None = None) -> Search:
    s = search
    records: list[Record] = []
    client = client or make_client()
    try:
        async with client:
            meaning = understand(PreviewRequest(query=s.query, kind=s.kind, filters=s.filters)).interpretation
            candidates = await discover(client, s.kind, s.query, meaning, s.cities, s.filters.property_type, s.notes)
            s.counts.found = len(candidates)
            s.step = "reading"
            store.save_search(s)

            crawler, gate, reasons = Crawler(client), asyncio.Semaphore(AT_ONCE), {}

            async def one(c: Candidate) -> None:
                async with gate:
                    if s.id in stopping:
                        return
                    try:
                        r = await examine(client, crawler, s.kind, c, s.notes)
                        if s.filters.outdoor_only and r.confirmed("outdoor_space") is not True:
                            raise Skip("no outdoor space found")
                        if r.outcome == "rejected":
                            raise Skip((r.outcome_reason or "not suitable").lower())
                        store.save_record(r, s.id)  # saved at once, so a stop or restart does not lose it
                        records.append(r)
                        s.counts.checked += 1
                        s.counts.suitable += r.outcome == "suitable"
                        s.counts.review += r.outcome == "review"
                        s.step = "checking"
                    except Skip as e:
                        s.counts.skipped += 1
                        reasons[str(e)] = reasons.get(str(e), 0) + 1
                    except Exception:
                        log.exception("Could not check a website")
                        s.counts.skipped += 1
                        reasons["unexpected problem"] = reasons.get("unexpected problem", 0) + 1
                    store.save_search(s)

            await asyncio.gather(*(one(c) for c in candidates))
            s.step = "ranking"
            s.notes += [f"{n} skipped: {why}" for why, n in sorted(reasons.items(), key=lambda x: -x[1])]
            wrap_up(s, records)
            s.status = "stopped" if s.id in stopping else "done"
    except EngineError as e:
        end_early(s, records, str(e))
    except httpx.HTTPError:
        end_early(s, records, "A search service did not answer. Check the internet connection and try again.")
    except Exception:
        log.exception("Search failed")
        end_early(s, records, "Something went wrong in the engine. See its log.")
    stopping.discard(s.id)
    s.step, s.finished_at = "finished", now()
    store.save_search(s)
    if after_search:
        try:
            after_search(s, store.results(s.id))
        except Exception:
            log.exception("The results are safe, but they could not be copied to the office. The next start tries again.")
    return s


def start(req: SearchRequest) -> Search:
    """Run it now, or put it in the queue when enough searches are running."""
    s = Search(id=f"s-{uuid.uuid4().hex[:10]}", query=req.query, kind=req.kind, cities=req.cities, filters=req.filters, limit=req.limit)
    if len(running) < settings.at_once and not waiting:
        _launch(s)
    else:
        s.status = "queued"
        store.save_search(s)
        waiting.append(s)
    return with_place(s)


def _launch(s: Search) -> None:
    s.status = "running"
    store.save_search(s)
    task = asyncio.create_task(run(s))
    running[s.id] = task
    task.add_done_callback(lambda _: _finished(s.id))


def _finished(search_id: str) -> None:
    running.pop(search_id, None)
    _next()


def _next() -> None:
    while waiting and not closing and len(running) < settings.at_once:
        _launch(waiting.pop(0))


def with_place(s: Search) -> Search:
    """Fill in how many searches must finish before this one starts."""
    place = next((i for i, w in enumerate(waiting) if w.id == s.id), None)
    return s if place is None else s.model_copy(update={"ahead": place + len(running)})


def stop(s: Search) -> Search:
    if s.status == "queued":
        waiting[:] = [w for w in waiting if w.id != s.id]
        s.status, s.step, s.finished_at = "stopped", "finished", now()
        s.notes.append("Stopped before it started")
        store.save_search(s)
    elif s.status == "running":
        stopping.add(s.id)
    return s


def open_up() -> None:
    """After a start of the engine: end what was cut off, and continue the queue."""
    global closing
    closing = False
    waiting.clear(), running.clear(), stopping.clear()
    for s in store.open_searches():
        if s.status == "running":
            end_early(s, store.results(s.id), "The engine was restarted. Run the search again to check the rest.")
            s.step, s.finished_at = "finished", now()
            store.save_search(s)
        else:
            waiting.append(s)
    _next()


async def close_down() -> None:
    """Before a stop of the engine: start nothing new. What was running is ended by the next open_up()."""
    global closing
    closing = True
    tasks = list(running.values())
    for t in tasks:
        t.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)


async def check_again(old: Record, client: httpx.AsyncClient | None = None) -> Record:
    async with client or make_client() as c:
        candidate = Candidate(old.name, old.website, old.city, old.place_id)
        try:
            r = await examine(c, Crawler(c), old.kind, candidate, [], old.id)
        except Skip as e:
            raise EngineError(f"Could not check it again: {e}. The old details are unchanged.") from e
    store.save_record(r)
    return r
