"""The jobs that run by themselves, every half minute:

1. Read new emails. This is always first, so a follow-up never leaves after a reply came in.
2. Send what a person approved, and the follow-ups that are due.
3. Once a day: look for new hotels, and for events and magazines, when an admin switched it on.
"""
import asyncio
import logging
from datetime import datetime, timedelta

from .. import pipeline, store
from ..config import settings
from ..models import SearchRequest
from ..understand import DESTINATIONS
from . import connect, rules
from .box import box
from .rules import Fail, IST, first, iso, utc, when

log = logging.getLogger("engine")
EVERY = 30
READ_EVERY = timedelta(minutes=2)
FRESH = timedelta(minutes=15)  # follow-ups wait when the mailbox was not read for this long
DAY_STARTS, DAY_ENDS = 9, 18
SYSTEM = {"id": "system", "name": "System", "role": "admin"}


def recover() -> None:
    """After a start: an email that was just leaving may be out already, so it is never sent a second time by itself."""
    with box() as o:
        for c in o.conversations:
            for m in c["messages"]:
                if m["status"] == "sending":
                    unsure(o, c, m, "The engine stopped while sending. Check the Sent folder before you write again.")


def import_saved() -> None:
    """Bring every finished result of the research into Leads, and Events and magazines."""
    with box() as o:
        rules.import_records(o, [r for r in store.all_results() if r.outcome != "rejected"])


def import_search(search, records) -> None:
    """Called when a search ends."""
    with box() as o:
        added = rules.import_records(o, [r for r in records if r.outcome != "rejected"])
        if added:
            what, page = {"hotel": ("hotels", "/leads?stage=new"), "event": ("events", "/events"), "magazine": ("magazines", "/events?tab=magazine")}[search.kind]
            rules.notify(o, f"{added} new {what} found for {search.query}", page)


# ---------- Email ----------

def read_inbox() -> None:
    if not connect.ready()["email"]:
        return
    with box() as o:
        last, seen = dict(o.state.get("mailbox", {})), o.state.get("mailReadAt")
    if seen and utc() - when(seen) < READ_EVERY:
        return
    try:
        mails, now = connect.fetch_mail(last)
    except connect.TryLater as e:
        with box() as o:
            o.state["mailProblem"] = str(e)
        return
    with box() as o:
        for m in mails:
            kind = "opt_out" if m.kind == "human" and rules.wants_stop(m.text or m.subject) else m.kind
            text = m.text if kind == "delivery_failed" else rules.own_words(m.text) or m.text or m.subject
            if kind == "opt_out" and not any(c["channel"] == "email" and c["address"].lower() == m.sender for c in o.conversations):
                kind = "human"  # we never wrote to this person here, so somebody should read it
            rules.incoming(o, "email", m.sender, m.name, text, m.message_id, kind, m.subject, m.answers)
        o.state.update(mailbox=now, mailReadAt=iso(), mailProblem=None)


def office_hours(now: datetime | None = None) -> bool:
    t = (now or utc()).astimezone(IST)
    return t.weekday() < 6 and DAY_STARTS <= t.hour < DAY_ENDS


def may_follow_up(o) -> bool:
    """Only in office hours, and only when we would have seen a reply."""
    seen = o.state.get("mailReadAt")
    return bool(rules.options(o)["automation"]["followUps"] and office_hours() and seen and utc() - when(seen) <= FRESH)


def plan_follow_ups(o) -> None:
    """Turn a follow-up that is due into an email that is ready to leave."""
    good = {x["id"] for s in o.sequences if s["status"] == "active" for x in s["steps"] if x["status"] == "waiting"} if may_follow_up(o) else set()
    for c in o.conversations:  # one that waited here too long, for example because they replied, is taken back
        c["messages"][:] = [m for m in c["messages"] if m["status"] != "scheduled" or not m.get("stepId") or m["stepId"] in good]
    if not good:
        return
    for s in o.sequences:
        if s["status"] != "active":
            continue
        c, r = first(o.conversations, s["conversationId"]), first(o.records, s["recordId"])
        if not c or not r or r["doNotContact"] or c["optedOut"]:
            rules.stop_follow_ups(o, s["recordId"], "They must not be contacted")
            continue
        # The first email, or the last follow-up, has not left yet.
        if any(m["status"] in ("scheduled", "sending") for m in c["messages"]) or not any(m["status"] == "sent" for m in c["messages"]):
            continue
        x = next((x for x in s["steps"] if x["status"] == "waiting"), None)
        if x and when(x["dueAt"]) <= utc():
            late = utc() - when(x["dueAt"])
            for later in s["steps"]:  # after a long stop, the next ones move too, so two never leave together
                if later["status"] == "waiting" and later is not x:
                    later["dueAt"] = iso(when(later["dueAt"]) + late)
            rules.outgoing(c, x["body"], "scheduled", stepId=x["id"])


def next_email() -> tuple | None:
    """Take one email that must leave now, and mark it, so it can never be taken twice."""
    with box() as o:
        plan_follow_ups(o)
        for c in o.conversations:
            for m in c["messages"]:
                if c["channel"] != "email" or m["status"] != "scheduled" or when(m["sentAt"]) > utc():
                    continue
                r = first(o.records, c["recordId"])
                if c["optedOut"] or (r and r["doNotContact"]):
                    m["status"] = "cancelled"
                    continue
                if not store.take("office", "email", settings.emails_per_day):
                    o.state["mailProblem"] = f"Today's limit of {settings.emails_per_day} emails is used up. The rest leaves tomorrow."
                    return None
                refs = [x["externalId"] for x in c["messages"] if x.get("externalId")]
                m.update(status="sending", externalId=connect.new_message_id())
                subject = c["subject"] if not refs or c["subject"].lower().startswith("re:") else f"Re: {c['subject']}"
                return c["id"], m["id"], c["address"], subject, m["bodyText"], m["externalId"], refs
    return None


def send_emails() -> None:
    if not connect.ready()["email"]:
        return
    while job := next_email():
        cid, mid, to, subject, body, message_id, refs = job
        problem, how = None, "sent"
        try:
            connect.send_email(to, subject, body, message_id, refs)
        except connect.TryLater as e:
            problem, how = str(e), "later"
        except connect.NotSent as e:
            problem, how = str(e), "refused"
        except connect.Unsure as e:
            problem, how = str(e), "unsure"
        except Exception as e:
            log.exception("An email could not be sent")
            problem, how = f"Something went wrong while sending ({type(e).__name__}).", "unsure"
        with box() as o:
            c = first(o.conversations, cid)
            m = first(c["messages"], mid)
            o.state["mailProblem"] = problem if how == "later" else None
            if how == "sent":
                sent(o, c, m)
            elif how == "later":
                m.update(status="scheduled", externalId=None, sentAt=iso(utc() + timedelta(minutes=10)), problem=problem)
            elif how == "refused":
                m.update(status="failed", problem=problem)
                step(o, m, "cancelled")
                rules.receive(o, c, "delivery_failed", problem)
                for d in o.drafts:
                    if m.get("cold") and d["recordId"] == c["recordId"] and d["status"] == "scheduled":
                        d["status"] = "draft"
            else:
                unsure(o, c, m, problem)
        if how == "later":
            return


def step(o, m: dict, status: str) -> None:
    if m.get("stepId"):
        for s in o.sequences:
            for x in s["steps"]:
                if x["id"] == m["stepId"]:
                    x["status"] = status


def sent(o, c: dict, m: dict) -> None:
    m.update(status="sent", sentAt=iso(), problem=None)
    c["updatedAt"] = m["sentAt"]
    r = first(o.records, c["recordId"])
    step(o, m, "sent")
    if m.get("cold"):
        for d in o.drafts:
            if d["recordId"] == c["recordId"] and d["status"] == "scheduled":
                d["status"] = "sent"
        if r and r["kind"] == "hotel" and r["stage"] == "approved":
            rules.set_stage(r, "contacted", "System")
    rules.log(r, "email", f"{'Follow-up' if m.get('stepId') else 'Email'} sent to {m['to']}", "System")
    for s in o.sequences:
        if s["conversationId"] == c["id"] and s["status"] == "active" and all(x["status"] == "sent" for x in s["steps"]):
            s.update(status="finished", reason="All follow-ups sent")
            # Nobody answered, so a person should call. The computer never calls a hotel by itself.
            if r and any(x["phone"] for x in r["contacts"]):
                rules.add_call(o, r, "No reply to any email", iso(utc() + timedelta(days=2)))


def unsure(o, c: dict, m: dict, problem: str) -> None:
    m.update(status="failed", problem=problem)
    for d in o.drafts:  # it stays closed, so nobody sends it twice by mistake
        if m.get("cold") and d["recordId"] == c["recordId"] and d["status"] == "scheduled":
            d["status"] = "sent"
    for s in o.sequences:
        if s["conversationId"] == c["id"] and s["status"] == "active":
            s.update(status="paused", reason="Check if the last email left")
    rules.notify(o, f"Check the message to {c['recordName'] or c['contactName']}. It may not have left.", f"/inbox?id={c['id']}")


# ---------- Once a day ----------

def cold_cities() -> list[str]:
    return [d["city"] for d in DESTINATIONS if d["coldEvenings"]]


def big_cities() -> list[str]:
    known = [d["city"] for d in DESTINATIONS]
    return [c for c in ("Delhi", "New Delhi", "Mumbai", "Jaipur", "Bengaluru", "Goa", "Hyderabad", "Chandigarh", "Udaipur", "Kolkata") if c in known]


async def daily() -> None:
    """Start today's searches. Each one is started at most once a day, also after a restart."""
    now = utc().astimezone(IST)
    if not 7 <= now.hour < 20:
        return
    today, todo = now.date().isoformat(), []
    with box() as o:
        auto, done = rules.options(o)["automation"], o.state.setdefault("daily", {})
        if auto["leads"] and settings.google_key and done.get("leads") != today:
            cities = [c for c in auto["leadCities"] if c in {d["city"] for d in DESTINATIONS}] or cold_cities()
            at = done.get("nextCity", 0) % len(cities)
            chosen = [cities[(at + i) % len(cities)] for i in range(min(auto["citiesPerDay"], len(cities)))]
            todo += [("hotel", c, [c]) for c in chosen]
            done.update(leads=today, nextCity=(at + len(chosen)) % len(cities))
        if auto["events"] and settings.brave_key and done.get("events") != today:
            cities = [c for c in auto["eventCities"] if c in {d["city"] for d in DESTINATIONS}] or big_cities()
            todo.append(("event", "Daily event search", cities[:10]))
            if now.weekday() == 0:  # new magazines are rare, so once a week is enough
                todo.append(("magazine", "luxury hospitality magazines", []))
            done["events"] = today
    for kind, query, cities in todo:
        s = pipeline.start(SearchRequest(query=query[:200], kind=kind, cities=cities, limit=7))
        store.set_owner(s.id, "office")


async def once() -> None:
    await asyncio.to_thread(read_inbox)
    await asyncio.to_thread(send_emails)
    await daily()


async def forever() -> None:
    while True:
        try:
            await once()
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("An office job had a problem. It tries again.")
        await asyncio.sleep(EVERY)


__all__ = ["Fail", "SYSTEM", "forever", "import_saved", "import_search", "once", "recover"]
