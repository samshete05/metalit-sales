"""Runs the steps in order and saves progress after each website."""
import asyncio
import hashlib
import logging
import uuid

import httpx

from . import llm, store
from .config import EngineError
from .crawl import Blocked, Crawler
from .discover import Candidate, discover
from .extract import by_rules, people
from .models import Fact, Filters, PreviewRequest, Record, Search, SearchRequest, now
from .score import rank, score
from .understand import destination, understand
from .verify import check_facts, check_people, city_matches, name_matches

log = logging.getLogger("engine")
AT_ONCE = 3
stopping: set[str] = set()
running: dict[str, asyncio.Task] = {}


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
        pages = await crawler.site(c.website, kind)
    except (Blocked, httpx.HTTPError) as e:
        raise Skip(str(e) if isinstance(e, Blocked) else "website did not answer") from e
    if not sum(len(p.text) for p in pages):
        raise Skip("website has no readable text")

    if kind == "hotel":
        if not name_matches(c.name, pages, c.city):
            raise Skip("website belongs to another property")
        name = c.name
    else:
        name = pages[0].title or c.name  # the organiser's own title, not the search result
    in_city = city_matches(c.city, pages)
    rid = rid or record_id(kind, c)

    found, folk = by_rules(kind, pages), people(pages)
    try:
        more, named = await llm.read(client, kind, pages)
        found, folk = [*more, *found], [*named, *folk]
    except (EngineError, httpx.HTTPError) as e:
        message = str(e) if isinstance(e, EngineError) else "The language model did not answer."
        if message not in notes:
            notes.append(f"{message} Used the built-in rules instead.")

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
        place_id=c.place_id, facts=facts, contacts=await check_people(folk, pages, in_city, rid),
    )
    return judge(score(r))


def judge(r: Record) -> Record:
    doubtful = [f for f in r.facts if f.status == "doubtful"]
    start = r.fact("start_date")
    if r.kind == "event" and (not start or start.status == "not_found"):
        r.outcome, r.outcome_reason = "review", "No date found on the organiser's website"
    elif r.kind == "event" and start.problem == "This date has passed":
        r.outcome, r.outcome_reason = "rejected", "The event is over"
    elif not any(c.status == "verified" for c in r.contacts):
        r.outcome, r.outcome_reason = "review", "No verified contact"
    elif doubtful:
        r.outcome, r.outcome_reason = "review", f"Check: {', '.join(f.label.lower() for f in doubtful)}"
    elif r.score < 50:
        r.outcome, r.outcome_reason = "review", "Low score"
    else:
        r.outcome, r.outcome_reason = "suitable", None
    return r


async def run(search: Search, client: httpx.AsyncClient | None = None) -> Search:
    s = search
    client = client or make_client()
    try:
        async with client:
            meaning = understand(PreviewRequest(query=s.query, kind=s.kind, filters=s.filters)).interpretation
            candidates = await discover(client, s.kind, s.query, meaning, s.cities, s.filters.property_type)
            s.counts.found = len(candidates)
            s.step = "reading"
            store.save_search(s)

            crawler, gate, records, reasons = Crawler(client), asyncio.Semaphore(AT_ONCE), [], {}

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
            best = rank(records, s.limit)
            for r in best:
                store.save_record(r, s.id)
            s.counts.suitable = sum(r.outcome == "suitable" for r in best)
            s.counts.review = sum(r.outcome == "review" for r in best)
            s.notes += [f"{n} skipped: {why}" for why, n in sorted(reasons.items(), key=lambda x: -x[1])]
            if len(records) > len(best):
                s.notes.append(f"{len(records) - len(best)} more scored lower and are not shown")
            s.status = "stopped" if s.id in stopping else "done"
    except EngineError as e:
        s.status, s.error = "failed", str(e)
    except httpx.HTTPError:
        s.status, s.error = "failed", "A search service did not answer. Check the internet connection and try again."
    except Exception:
        log.exception("Search failed")
        s.status, s.error = "failed", "Something went wrong in the engine. See its log."
    stopping.discard(s.id)
    s.step, s.finished_at = "finished", now()
    store.save_search(s)
    return s


def start(req: SearchRequest) -> Search:
    s = Search(id=f"s-{uuid.uuid4().hex[:10]}", query=req.query, kind=req.kind, cities=req.cities, filters=req.filters, limit=req.limit)
    store.save_search(s)
    task = asyncio.create_task(run(s))
    running[s.id] = task
    task.add_done_callback(lambda _: running.pop(s.id, None))
    return s


async def check_again(old: Record, client: httpx.AsyncClient | None = None) -> Record:
    async with client or make_client() as c:
        candidate = Candidate(old.name, old.website, old.city, old.place_id)
        try:
            r = await examine(c, Crawler(c), old.kind, candidate, [], old.id)
        except Skip as e:
            raise EngineError(f"Could not check it again: {e}. The old details are unchanged.") from e
    store.save_record(r)
    return r
