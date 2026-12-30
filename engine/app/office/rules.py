"""What is allowed, and what happens next. No function here talks to the internet, so the tests can run all of them.

The website's demo has the same rules in web/src/mocks/logic.ts.
"""
import re
import uuid
from datetime import datetime, timedelta, timezone

from .. import score as scoring
from ..config import settings as config
from ..models import Fact, Record
from ..pipeline import judge

IST = timezone(timedelta(hours=5, minutes=30))
STAGES = ("new", "approved", "contacted", "interested", "won", "lost")
LISTINGS = ("new", "shortlisted", "booked", "rejected")
AGAIN_AFTER = 30  # days before the same address may get a second first email
WINDOW = timedelta(hours=24)  # WhatsApp and Instagram allow a free answer only this long after their last message


class Fail(Exception):
    """A refusal that the user should read."""

    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def utc() -> datetime:
    return datetime.now(timezone.utc)


def iso(t: datetime | None = None) -> str:
    return (t or utc()).astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def when(text: str) -> datetime:
    t = datetime.fromisoformat(str(text).replace("Z", "+00:00"))
    return t if t.tzinfo else t.replace(tzinfo=IST)


def uid(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:12]}"


def find(rows: list[dict], key: str | None, what: str) -> dict:
    x = next((r for r in rows if r["id"] == key), None)
    if x is None:
        raise Fail(404, f"{what} not found")
    return x


def first(rows: list[dict], key: str | None) -> dict | None:
    return next((r for r in rows if key and r["id"] == key), None)


def need(value, message: str, longest: int = 10_000) -> str:
    s = str(value or "").strip()
    if not s:
        raise Fail(422, message)
    if len(s) > longest:
        raise Fail(422, f"This text is too long. The limit is {longest} letters.")
    return s


def choice(value, allowed, what: str) -> str:
    if value not in allowed:
        raise Fail(422, f"Choose a correct {what}")
    return value


def address(value, message: str) -> str:
    s = need(value, message, 200)
    if not re.fullmatch(r"[^\s@<>,;\"]+@[^\s@<>,;\"]+\.[^\s@<>,;\"]+", s):
        raise Fail(422, message)
    return s


def log(r: dict | None, kind: str, text: str, by: str) -> None:
    if r is not None:
        r["timeline"].insert(0, {"id": uid("t"), "type": kind, "text": text, "by": by, "at": iso()})


def notify(o, text: str, link: str) -> None:
    o.notices.insert(0, {"id": uid("n"), "text": text, "link": link, "at": iso(), "read": False})
    del o.notices[50:]


def number(o, what: str, prefix: str) -> str:
    n = o.counters.get(what, 0) + 1
    o.counters[what] = n
    return f"{prefix}-{n:04d}"


# ---------- Settings ----------

TEMPLATES = [
    {
        "kind": "hotel", "subject": "Fire pits for the outdoor space at {{name}}",
        "body": "Hello,\n\nI am {{sender}} from Metalit. We make fire pits and outdoor products in India.\n\n{{fact}} A fire pit could keep that space in use on cold evenings in {{city}}.\n\nMay I send you our catalogue and prices?\n\nRegards,\n{{sender}}\nMetalit\n\nIf you do not want emails from us, reply \"stop\".",
        "followUp": "Hello,\n\nI am writing again about fire pits for {{name}}. Shall I send photos and prices?\n\nRegards,\n{{sender}}, Metalit",
    },
    {
        "kind": "event", "subject": "Stall enquiry for {{name}}",
        "body": "Hello,\n\nI am {{sender}} from Metalit. We make fire pits and outdoor products and would like to exhibit at {{name}}.\n\nPlease share stall sizes, prices, the floor plan and the last booking date.\n\nRegards,\n{{sender}}\nMetalit",
        "followUp": "Hello,\n\nCould you please share the stall prices for {{name}}?\n\nRegards,\n{{sender}}, Metalit",
    },
    {
        "kind": "magazine", "subject": "Advertising in {{name}}",
        "body": "Hello,\n\nI am {{sender}} from Metalit. We make fire pits for hotels and homes, and are interested in advertising in {{name}}.\n\nPlease share your media kit, rates and the next closing date.\n\nRegards,\n{{sender}}\nMetalit",
        "followUp": "Hello,\n\nCould you please share the media kit for {{name}}?\n\nRegards,\n{{sender}}, Metalit",
    },
]
LATER = [
    (10, "Hello,\n\nI know you are busy. If somebody else looks after this at {{name}}, could you tell me who to write to?\n\nRegards,\n{{sender}}, Metalit"),
    (14, "Hello,\n\nThis is my last email about this. If it is not the right time, no reply is needed and I will not write again.\n\nRegards,\n{{sender}}, Metalit"),
]
COMPANY = {"name": "Metalit", "address": "", "gstin": "", "phone": "", "email": "", "bank": ""}
# Everything that costs money or contacts people by itself starts switched off.
AUTOMATION = {"leads": False, "leadCities": [], "citiesPerDay": 2, "events": True, "eventCities": [], "followUps": True, "autoReply": False, "orderUpdates": False}


def weights() -> dict[str, dict[str, int]]:
    """The points the engine gives when nobody has changed them."""
    empty = {
        "hotel": Record(id="x", kind="hotel", name="x", facts=[Fact(key="fire_dining", label="x")]),
        "event": Record(id="x", kind="event", name="x"), "magazine": Record(id="x", kind="magazine", name="x"),
    }
    return {k: {label: points for label, points, _, _ in scoring.rules(r)} for k, r in empty.items()}


def options(o) -> dict:
    """The saved settings. Anything nobody has set yet gets its normal value."""
    s = o.settings
    s.setdefault("templates", [dict(t) for t in TEMPLATES])
    s.setdefault("weights", weights())
    s.setdefault("products", [])
    s["company"] = {**COMPANY, **s.get("company", {})}
    s["automation"] = {**AUTOMATION, **s.get("automation", {})}
    return s


def judged(o, doc: dict) -> dict:
    """Score a saved record again. The team's own fields stay as they are."""
    r = Record.model_validate(doc)
    older = r.kind == "hotel" and not r.fact("fire_dining")  # it has the older rules, with their own points
    r = judge(scoring.score(r, None if older else options(o)["weights"][r.kind]))
    doc.update(r.model_dump(by_alias=True))
    return doc


def save_weights(o, new: dict) -> None:
    normal = weights()
    for kind, rules in normal.items():
        mine = new.get(kind)
        if not isinstance(mine, dict) or mine.keys() != rules.keys():
            raise Fail(422, "The scoring rules do not match. Reload the page.")
        if any(type(v) is not int or v < 0 for v in mine.values()) or sum(mine.values()) != 100:
            raise Fail(422, f"The {kind} points must add up to 100")
    options(o)["weights"] = {k: dict(new[k]) for k in normal}
    for r in o.records:
        judged(o, r)


# ---------- Records and review ----------

def reviews_for(r: dict) -> list[dict]:
    base = {"recordId": r["id"], "recordName": r["name"], "kind": r["kind"], "city": r["city"], "status": "open"}
    out = []
    for f in r["facts"]:
        if f["status"] == "doubtful":
            v = f["value"]
            out.append({
                **base, "id": f"rv-{r['id']}-{f['key']}", "target": {"type": "fact", "key": f["key"]}, "label": f["label"],
                "value": "Yes" if v is True else "No" if v is False else str(v or ""), "sentence": f["sourceSentence"], "sourceUrl": f["sourceUrl"],
                "checkedAt": f["checkedAt"], "problem": f["problem"] or "Needs a person to check it",
            })
    for c in r["contacts"]:
        if c["status"] == "likely":
            out.append(contact_review(r, c, "The contact could not be fully confirmed"))
    return out


def contact_review(r: dict, c: dict, problem: str, sentence: str | None = None) -> dict:
    return {
        "id": f"rv-{c['id']}", "recordId": r["id"], "recordName": r["name"], "kind": r["kind"], "city": r["city"], "status": "open",
        "target": {"type": "contact", "key": c["id"]}, "label": "Contact", "value": c["email"] or c["phone"] or "",
        "sentence": sentence or " ".join(c.get("sourceSentences") or []) or None, "sourceUrl": c["sourceUrl"], "checkedAt": c["checkedAt"], "problem": problem,
    }


def import_records(o, incoming: list[Record]) -> int:
    """Save what the engine found. Finding the same place again refreshes its facts and keeps the team's own work."""
    added = 0
    for record in incoming:
        raw = record.model_dump(by_alias=True)
        old = first(o.records, raw["id"])
        if old and old["checkedAt"] == raw["checkedAt"]:
            continue
        if old:
            # A new check must not undo what a person already decided.
            done = {v["target"]["key"] for v in o.reviews if v["recordId"] == raw["id"] and v["status"] != "open"}
            facts, people = {f["key"]: f for f in old["facts"]}, {c["id"]: c for c in old["contacts"]}
            raw["facts"] = [facts.get(f["key"], f) if f["key"] in done and f["status"] == "doubtful" else f for f in raw["facts"]]
            for i, c in enumerate(raw["contacts"]):
                before = people.get(c["id"])
                if before and (before["email"], before["phone"]) == (c["email"], c["phone"]) and (c["id"] in done or before.get("confirmedByPerson")):
                    raw["contacts"][i] = before
            old.update(raw)
            r = judged(o, old)
            log(r, "check", f"Checked again. Score {r['score']}.", "Research engine")
        else:
            r = judged(o, {**raw, "stage": "new", "listing": "new", "rejectedReason": None, "ownerId": None, "doNotContact": False, "timeline": []})
            log(r, "check", f"Found and checked. Score {r['score']}.", "Research engine")
            o.records.insert(0, r)
            added += 1
        o.reviews[:] = [v for v in o.reviews if v["recordId"] != r["id"] or v["status"] != "open"]
        decided = {v["id"] for v in o.reviews}
        o.reviews.extend(v for v in reviews_for(r) if v["id"] not in decided)
    return added


def decide(o, review_id: str, d: dict, user: dict) -> None:
    v = find(o.reviews, review_id, "Review item")
    if v["status"] != "open":
        raise Fail(409, "Someone has already checked this")
    r = find(o.records, v["recordId"], "Record")
    action = choice(d.get("action"), ("accept", "correct", "reject"), "answer")
    value = need(d.get("value"), "Type the correct value", 500) if action == "correct" else ""
    reason = need(d.get("reason"), "Give a reason", 500) if action == "reject" else ""
    if v["target"]["type"] == "fact":
        f = next((x for x in r["facts"] if x["key"] == v["target"]["key"]), None)
        if f is None:
            raise Fail(409, "This fact is no longer there. Reload the page.")
        if action == "reject":
            f.update(status="not_found", value=None)
        else:
            if action == "correct":
                f["value"] = value.lower().startswith("y") if isinstance(f["value"], bool) else value
            f["status"] = "confirmed"
        f["problem"] = None
    else:
        c = next((x for x in r["contacts"] if x["id"] == v["target"]["key"]), None)
        if c is None:
            raise Fail(409, "This contact is no longer there. Reload the page.")
        if action == "reject":
            c["status"] = "unverified"
        else:
            if action == "correct":
                if "@" in value:
                    c["email"] = address(value, "Type a full email address or phone number")
                elif len(re.sub(r"\D", "", value)) < 10:
                    raise Fail(422, "Type a full email address or phone number")
                else:
                    c["phone"] = value
            # A person looked at it, so it is also this hotel's own contact.
            c.update(status="verified", confirmedByPerson=True, belongsTo="hotel" if r["kind"] == "hotel" else c.get("belongsTo"))
    v["status"] = {"accept": "accepted", "correct": "corrected", "reject": "rejected"}[action]
    judged(o, r)
    did = {"accept": "accepted", "correct": f'corrected to "{value}"', "reject": f"rejected: {reason}"}[action]
    log(r, "check", f"{v['label']} {did}. Score {r['score']}.", user["name"])


def set_stage(r: dict, stage: str, by: str, reason: str | None = None) -> None:
    if r["stage"] == stage:
        return
    r["stage"] = stage
    if reason:
        r["rejectedReason"] = reason
    log(r, "stage", f"Stage changed to {stage}{f': {reason}' if reason else ''}", by)


def approve(r: dict, user: dict) -> None:
    if r["stage"] not in ("new", "lost"):
        raise Fail(409, "This lead is already approved")
    r["rejectedReason"] = None
    set_stage(r, "approved", user["name"])


def reject(o, r: dict, reason, user: dict) -> None:
    reason = need(reason, "Give a reason", 500)
    if r["stage"] == "won":
        raise Fail(409, "This lead is already a customer")
    set_stage(r, "lost", user["name"], reason)
    cancel_outreach(o, r["id"], "Lead rejected")


def cancel_outreach(o, record_id: str | None, reason: str) -> None:
    """Nothing more may leave for this record: no follow-up, no planned email and no old draft."""
    if not record_id:
        return
    stop_follow_ups(o, record_id, reason)
    for c in o.conversations:
        if c["recordId"] == record_id:
            for m in c["messages"]:
                if m["status"] == "scheduled":
                    m["status"] = "cancelled"
    o.drafts[:] = [d for d in o.drafts if d["recordId"] != record_id or d["status"] == "sent"]


# ---------- Outreach ----------

def blocked_reason(r: dict, contact_id: str | None) -> str | None:
    if r["doNotContact"]:
        return "They asked not to be contacted."
    if r["kind"] == "hotel" and r["stage"] == "lost":
        return "This lead was rejected."
    if r["kind"] == "hotel" and r["stage"] == "new":
        return "Approve the lead first."
    if r["kind"] != "hotel" and r["listing"] == "rejected":
        return "This one was rejected."
    c = next((x for x in r["contacts"] if x["id"] == contact_id), None)
    if not c or not c["email"]:
        return "Choose a contact with an email address."
    if c["status"] != "verified":
        return "This contact is not verified. Check it in Review first."
    if r["kind"] == "hotel" and not c.get("belongsTo"):
        return "Nobody checked yet if this contact belongs to this hotel. Press Check again first."
    return None


def show_draft(o, d: dict) -> dict:
    r = find(o.records, d["recordId"], "Record")
    return {**d, "recordName": r["name"], "blocked": blocked_reason(r, d["contactId"]) if d["status"] in ("draft", "waiting") else None}


def fill(text: str, values: dict) -> str:
    return re.sub(r"\{\{(\w+)\}\}", lambda m: values.get(m.group(1), ""), text)


PROOFS = ("fire_dining", "open_space", "outdoor_space")


def draft_for(o, record_id: str, user: dict) -> dict:
    old = next((d for d in o.drafts if d["recordId"] == record_id), None)
    if old:
        return old
    r = find(o.records, record_id, "Record")
    t = next(x for x in options(o)["templates"] if x["kind"] == r["kind"])
    proof = next((f["sourceSentence"] for key in PROOFS for f in r["facts"] if f["key"] == key and f["status"] == "confirmed" and f["value"] is True and f["sourceSentence"]), None)
    values = {
        "name": r["name"], "city": r["city"] or "your area", "sender": user["name"],
        "fact": f'On your website we read: "{proof}"' if proof else "We saw your property online.",
    }
    usable = [c for c in r["contacts"] if c["email"]]
    best = next((c for c in usable if c["status"] == "verified" and c.get("belongsTo") != "group"), None) or next(iter(usable), None)
    steps = [(7, t["followUp"]), *LATER]
    d = {
        "id": uid("d"), "recordId": record_id, "recordName": r["name"], "kind": r["kind"], "contactId": best["id"] if best else None,
        "subject": fill(t["subject"], values), "body": fill(t["body"], values),
        "followUps": [{"id": uid("f"), "day": day, "body": fill(body, values)} for day, body in steps],
        "status": "draft", "sendAt": None, "author": user["name"], "updatedAt": iso(), "blocked": None,
    }
    o.drafts.insert(0, d)
    return d


def edit_draft(d: dict, change: dict) -> None:
    if d["status"] in ("scheduled", "sent"):
        raise Fail(409, "This email has already been sent or scheduled")
    subject = " ".join(need(change.get("subject", d["subject"]), "Write a subject and a message", 200).split())
    body = need(change.get("body", d["body"]), "Write a subject and a message")
    steps = change.get("followUps", d["followUps"])
    if not isinstance(steps, list) or len(steps) > 5:
        raise Fail(422, "Plan five follow-ups at most")
    clean = []
    for s in steps:
        try:
            day = int(s["day"])
        except (KeyError, TypeError, ValueError):
            raise Fail(422, "Choose a day from 1 to 60 for each follow-up") from None
        if not 1 <= day <= 60:
            raise Fail(422, "Choose a day from 1 to 60 for each follow-up")
        clean.append({"id": str(s.get("id") or uid("f")), "day": day, "body": need(s.get("body"), "Write each follow-up, or remove it")})
    if len({s["day"] for s in clean}) != len(clean):
        raise Fail(422, "Two follow-ups cannot be on the same day")
    # An edit after "Send for approval" must be approved again.
    d.update(contactId=change.get("contactId", d["contactId"]), subject=subject, body=body, followUps=sorted(clean, key=lambda s: s["day"]), status="draft", updatedAt=iso())


def submit_draft(o, d: dict, user: dict) -> None:
    r = find(o.records, d["recordId"], "Record")
    why = blocked_reason(r, d["contactId"])
    if why:
        raise Fail(409, why)
    if d["status"] != "draft":
        raise Fail(409, "This email is not a draft")
    d["status"] = "waiting"
    log(r, "email", "Email sent for approval", user["name"])
    notify(o, f"Email to {r['name']} needs approval", f"/outreach?draft={d['recordId']}")


def conversation(channel: str, name: str, to: str, subject: str, r: dict | None = None, customer: dict | None = None, assignee: str | None = None) -> dict:
    return {
        "id": uid("cv"), "channel": channel, "contactName": name, "address": to, "subject": subject, "recordId": r["id"] if r else None,
        "recordName": r["name"] if r else None, "customerId": customer["id"] if customer else None, "assigneeId": assignee, "unread": False,
        "needsReply": False, "interest": None, "optedOut": False, "notes": [], "messages": [], "updatedAt": iso(),
    }


def outgoing(c: dict, body: str, status: str, at: str | None = None, **more) -> dict:
    m = {"id": uid("m"), "direction": "sent", "kind": "human", "from": "Metalit", "to": c["address"], "bodyText": body, "sentAt": at or iso(), "status": status, "externalId": None, "problem": None, **more}
    c["messages"].append(m)
    c["updatedAt"] = iso()
    return m


def send_draft(o, d: dict, user: dict, send_at: str | None = None) -> None:
    """An admin's "yes". The email leaves with the next run of work.py."""
    if user["role"] != "admin":
        raise Fail(403, "An admin must approve this email")
    if d["status"] in ("scheduled", "sent"):
        raise Fail(409, "This email has already been sent or scheduled")
    r = find(o.records, d["recordId"], "Record")
    why = blocked_reason(r, d["contactId"])
    if why:
        raise Fail(409, why)
    contact = next(c for c in r["contacts"] if c["id"] == d["contactId"])
    same = contact["email"].lower()
    for c in o.conversations:
        if c["channel"] != "email" or c["address"].lower() != same:
            continue
        if c["optedOut"]:
            raise Fail(409, "This address asked not to be contacted.")
        if any(m.get("cold") and m["status"] in ("scheduled", "sending", "sent") and utc() - when(m["sentAt"]) < timedelta(days=AGAIN_AFTER) for m in c["messages"]):
            raise Fail(409, f"{contact['email']} already got a first email in the last {AGAIN_AFTER} days, for {c['recordName']}.")
    try:
        at = when(send_at) if send_at else utc()
    except ValueError:
        raise Fail(422, "Choose a time in the future") from None
    if send_at and at < utc():
        raise Fail(422, "Choose a time in the future")
    d.update(status="scheduled", sendAt=iso(at))
    c = conversation("email", contact["name"] or contact["role"], contact["email"], d["subject"], r, assignee=r["ownerId"] or user["id"])
    outgoing(c, d["body"], "scheduled", iso(at), cold=True)
    o.conversations.insert(0, c)
    if d["followUps"]:
        o.sequences.insert(0, {
            "id": uid("sq"), "recordId": r["id"], "recordName": r["name"], "conversationId": c["id"], "status": "active", "reason": None,
            "steps": [{"id": f["id"], "body": f["body"], "dueAt": iso(at + timedelta(days=f["day"])), "status": "waiting"} for f in d["followUps"]],
        })
    log(r, "email", f"Email to {contact['email']} approved", user["name"])


def stop_follow_ups(o, record_id: str | None, reason: str) -> None:
    if not record_id:
        return
    for s in o.sequences:
        if s["recordId"] == record_id and s["status"] in ("active", "paused"):
            s.update(status="stopped", reason=reason)
            for x in s["steps"]:
                if x["status"] == "waiting":
                    x["status"] = "cancelled"


# ---------- Messages that come in ----------

STOP = re.compile(
    r"^\W*(stop|unsubscribe|remove me|opt out)\W*$"
    r"|\b(do not|don'?t|stop|never) (contact|e-?mail|messag|mail|writ)(e|ing|e to|ing to|ting|ting to)? (me|us|again|any ?more)\b"
    r"|\bstop (contacting|e-?mailing|messaging|mailing|writing)\b"
    r"|\b(do not|don'?t|stop) send(ing)? (me |us )?(any |any more |more |these |such )?(e-?mails|messages|mails)\b"
    r"|\bunsubscribe (me|us)\b|\b(remove|delete) (me|us|our|my)\b.{0,40}\b(list|mail)", re.I)


def own_words(text: str) -> str:
    """The new part of an email, without the old email quoted below it."""
    out = []
    for line in text.replace("\r", "").split("\n"):
        if re.match(r"\s*(>|-{2,}\s*(original|forwarded) message|on .{5,120} wrote:\s*$|from:\s.+@)", line, re.I):
            break
        if re.match(r"\s*on .{5,}(,|\d)\s*$", line, re.I) and len(line) > 20:  # "On Mon, 4 Jan 2027 at 10:00, Asha" with "wrote:" on the next line
            break
        out.append(line)
    return "\n".join(out).strip()


def wants_stop(text: str) -> bool:
    words = own_words(text)
    return any(STOP.search(line.strip()) for line in words.split("\n")[:12])


def digits(phone: str | None) -> str:
    return re.sub(r"\D", "", phone or "")[-10:]


def who_is(o, channel: str, sender: str) -> tuple[dict | None, dict | None]:
    """(record, customer) for a sender. Only an exact email or phone number counts."""
    if channel == "email":
        same = lambda c: (c.get("email") or "").lower() == sender.lower()  # noqa: E731
    elif channel == "whatsapp" and len(digits(sender)) == 10:
        same = lambda c: digits(c.get("phone")) == digits(sender)  # noqa: E731
    else:
        return None, None
    customer = next((c for c in o.customers if same(c)), None)
    record = first(o.records, customer["recordId"]) if customer else None
    if not record:
        # A group's shared address may be on several hotels. Then a person must choose.
        hits = [r for r in o.records if any(same(c) for c in r["contacts"])]
        record = hits[0] if len(hits) == 1 else None
    return record, customer


def incoming(o, channel: str, sender: str, name: str, text: str, external_id: str | None = None, kind: str = "human", subject: str = "", answers: list[str] | None = None, at: str | None = None) -> dict | None:
    """Put a message in the inbox. Returns its conversation, or None when we already have it."""
    if external_id and any(m.get("externalId") == external_id for c in o.conversations for m in c["messages"]):
        return None
    refs = set(answers or [])
    c = next((c for c in o.conversations if refs and any(m.get("externalId") in refs for m in c["messages"])), None)
    if not c and kind != "delivery_failed":
        c = next((c for c in o.conversations if c["channel"] == channel and c["address"].lower() == sender.lower()), None)
    if not c:
        if kind != "human":
            return None  # nothing of ours: somebody else's automatic email
        r, customer = who_is(o, channel, sender)
        c = conversation(channel, name or sender, sender, subject or f"Message on {'WhatsApp' if channel == 'whatsapp' else channel.capitalize()}", r, customer, r["ownerId"] if r else None)
        o.conversations.insert(0, c)
    receive(o, c, kind, text, external_id, at)
    return c


def receive(o, c: dict, kind: str, text: str, external_id: str | None = None, at: str | None = None) -> None:
    c["messages"].append({"id": uid("m"), "direction": "received", "kind": kind, "from": c["address"], "to": "Metalit", "bodyText": text[:20_000], "sentAt": at or iso(), "status": "received", "externalId": external_id, "problem": None})
    c.update(updatedAt=iso(), unread=True, needsReply=kind == "human" or (c["needsReply"] and kind != "opt_out"))
    r, name = first(o.records, c["recordId"]), c["recordName"] or c["contactName"]
    if kind == "human":
        stop_follow_ups(o, c["recordId"], "They replied")
        for d in o.drafts:  # they wrote first, so a planned first email no longer fits
            if d["recordId"] == c["recordId"] and d["status"] == "scheduled":
                d["status"] = "draft"
                for m in (m for x in o.conversations if x["recordId"] == c["recordId"] for m in x["messages"] if m["status"] == "scheduled" and m.get("cold")):
                    m["status"] = "cancelled"
        log(r, "reply", f"Reply received from {c['contactName']}. Follow-ups stopped.", c["contactName"])
        notify(o, f"{name} sent a message", f"/inbox?id={c['id']}")
    elif kind == "auto_reply":
        for s in o.sequences:
            if s["recordId"] and s["recordId"] == c["recordId"] and s["status"] == "active":
                s.update(status="paused", reason="Automatic reply received")
        log(r, "reply", "Automatic reply received. Follow-ups paused.", c["contactName"])
        notify(o, f"{name} sent an automatic reply. Follow-ups are paused.", f"/inbox?id={c['id']}")
    elif kind == "delivery_failed":
        not_delivered(o, c, text)
    else:
        c["optedOut"] = True
        if r:
            r["doNotContact"] = True
            cancel_outreach(o, r["id"], "They asked not to be contacted")
            log(r, "reply", "They asked not to be contacted. All outreach is blocked.", c["contactName"])
        notify(o, f"{name} asked not to be contacted", f"/inbox?id={c['id']}")


def not_delivered(o, c: dict, text: str) -> None:
    stop_follow_ups(o, c["recordId"], "Email not delivered")
    r = first(o.records, c["recordId"])
    contact = next((x for x in r["contacts"] if (x["email"] or "").lower() == c["address"].lower()), None) if r else None
    if contact:
        contact["status"] = "unverified"
        judged(o, r)
        review = contact_review(r, contact, "The email was not delivered", text[:500])
        o.reviews[:] = [v for v in o.reviews if v["id"] != review["id"]]
        o.reviews.insert(0, review)
        log(r, "reply", "Email not delivered. The contact was sent to Review.", "System")
    notify(o, f"Email to {c['recordName'] or c['contactName']} was not delivered", "/review" if contact else f"/inbox?id={c['id']}")


def reply(o, c: dict, text, user: dict) -> dict:
    """An answer written by a person. WhatsApp and Instagram allow it only within 24 hours."""
    body = need(text, "Write a message", 4000 if c["channel"] == "whatsapp" else 10_000)
    if c["channel"] == "instagram" and len(body.encode()) > 1000:
        raise Fail(422, "Instagram allows about 1,000 letters. Make it shorter.")
    if c["optedOut"]:
        raise Fail(409, "They asked not to be contacted.")
    if c["channel"] != "email":
        got = [when(m["sentAt"]) for m in c["messages"] if m["direction"] == "received"]
        if not got or utc() - max(got) > WINDOW:
            raise Fail(409, f"{c['channel'].replace('whatsapp', 'WhatsApp').replace('instagram', 'Instagram')} allows an answer only within 24 hours of their last message. Send an email or call them.")
    m = outgoing(c, body, "scheduled" if c["channel"] == "email" else "sending")
    c.update(unread=False, needsReply=False)
    if c["channel"] == "email":
        stop_follow_ups(o, c["recordId"], "A person is answering")
    log(first(o.records, c["recordId"]), "email", f"Reply to {c['contactName']}", user["name"])
    return m


PROBLEM = re.compile(r"\b(broken?|damaged?|crack(ed)?|leak(s|ing)?|defect(ive)?|not working|doesn'?t work|missing (part|piece)|wrong (item|product|size)|rust(ed|y)?|complaint|refund)\b", re.I)
WHERE = re.compile(r"\b(where is|track(ing)?|deliver(y|ed)|dispatch(ed)?|shipp(ed|ing)|order status|status of|when will)\b", re.I)
SAY = {"confirmed": "is confirmed", "in_production": "is being made", "dispatched": "has been sent", "delivered": "was delivered", "cancelled": "was cancelled"}


def order_line(x: dict) -> str:
    track = f" Courier: {x['courier']}. Tracking number: {x['tracking']}." if x["status"] == "dispatched" and x["courier"] else ""
    return f"Your order {x['number']} {SAY[x['status']]}.{track}"


def care(o, c: dict, text: str) -> str | None:
    """Customer care. Opens an issue for a problem, and says what an automatic answer may say. Only saved facts are used."""
    customer = first(o.customers, c["customerId"])
    if customer and PROBLEM.search(text):
        already = next((t for t in o.tickets if t["customerId"] == customer["id"] and t["status"] == "open" and t.get("conversationId") == c["id"]), None)
        if already:
            already["messages"].append({"id": uid("tm"), "from": "customer", "author": c["contactName"], "text": text, "at": iso()})
            return None
        t = new_ticket(o, customer, None, "Problem reported in a message", "high", text)
        t["conversationId"] = c["id"]
        return f"We are sorry about this. Your issue number is {t['number']}. Our team will contact you soon."
    if sum(bool(m.get("auto")) and utc() - when(m["sentAt"]) < WINDOW for m in c["messages"]) >= 5:
        return None  # perhaps another machine is answering us
    # Order details go only to the phone number that is saved for this customer.
    if customer and c["channel"] == "whatsapp" and WHERE.search(text):
        mine = [x for x in o.orders if x["customerId"] == customer["id"] and x["status"] != "cancelled"][:3]
        if mine:
            return " ".join(order_line(x) for x in mine)
    said = [m for m in c["messages"] if m["direction"] == "sent" and utc() - when(m["sentAt"]) < timedelta(hours=12)]
    return None if said else "Thank you for your message to Metalit. Our team will answer you soon."


OWNER_HELP = "Send one word: today, leads, events, replies, orders or issues."


def owner_answer(o, text: str) -> str:
    """The owner asks from her own phone. It only reads. Changes are made on the website."""
    s, word = summary(o, {"role": "admin"}), text.strip().lower().split()[0] if text.strip() else ""
    b = s["badges"]
    if word in ("today", "hi", "hello", "status"):
        return f"Leads to approve: {b['leads']}\nEmails to approve: {b['outreach']}\nReplies waiting: {b['inbox']}\nFollow-ups due: {s['followUpsDue']}\nOpen issues: {b['support']}\n\n{OWNER_HELP}"
    if word in ("leads", "lead"):
        rows = sorted((r for r in o.records if r["kind"] == "hotel" and r["stage"] == "new"), key=lambda r: -r["score"])[:5]
        return "\n".join(f"{r['name']}, {r['city']}: score {r['score']}" for r in rows) or "No new leads."
    if word in ("events", "event"):
        return "\n".join(f"{r['name']}, {r['city'] or 'India'}, {fact(r, 'start_date')}" for r in s["topEvents"]) or "No coming events are saved."
    if word in ("replies", "reply", "inbox"):
        rows = [c for c in o.conversations if c["needsReply"]][:5]
        return "\n".join(f"{c['recordName'] or c['contactName']}: {c['messages'][-1]['bodyText'][:120]}" for c in rows) or "Nobody is waiting for a reply."
    if word in ("orders", "order"):
        rows = [x for x in o.orders if x["status"] not in ("delivered", "cancelled")][:5]
        return "\n".join(f"{x['number']}, {x['customerName']}: {x['status'].replace('_', ' ')}, {x['payment'].replace('_', ' ')}" for x in rows) or "No open orders."
    if word in ("issues", "issue", "support"):
        rows = [t for t in o.tickets if t["status"] == "open"][:5]
        return "\n".join(f"{t['number']}, {t['customerName']}: {t['subject']}" for t in rows) or "No open issues."
    return OWNER_HELP


# ---------- Calls ----------

OUTCOMES = ("no_answer", "call_back", "interested", "not_interested", "wrong_number")


def add_call(o, r: dict, note: str = "", at: str | None = None) -> dict | None:
    if r["doNotContact"]:
        raise Fail(409, "They asked not to be contacted.")
    own = [c for c in r["contacts"] if c["phone"]]
    c = next((c for c in own if c.get("belongsTo") != "group"), None) or next(iter(own), None)
    if not c:
        raise Fail(409, "No phone number was found")
    old = next((x for x in o.calls if x["recordId"] == r["id"] and x["nextCallAt"]), None)
    if old:
        return old
    call = {"id": uid("cl"), "recordId": r["id"], "recordName": r["name"], "contactName": c["name"] or c["role"], "phone": c["phone"], "nextCallAt": at or iso(), "log": [], "reason": note, "last": None}
    o.calls.insert(0, call)
    return call


def outcome(o, call: dict, body: dict, user: dict) -> None:
    what = choice(body.get("outcome"), OUTCOMES, "answer")
    note = str(body.get("note") or "")[:2000]
    following = body.get("nextCallAt")
    try:
        following = iso(when(following)) if following else None
    except ValueError:
        raise Fail(422, "Choose a correct time for the next call") from None
    call["log"].insert(0, {"at": iso(), "by": user["name"], "outcome": what, "note": note})
    call["nextCallAt"] = following
    r = first(o.records, call["recordId"])
    log(r, "call", f"Call: {what.replace('_', ' ')}{f'. {note}' if note else ''}", user["name"])
    if not r:
        return
    if what in ("interested", "not_interested"):
        stop_follow_ups(o, r["id"], "Interested on a call" if what == "interested" else "Not interested")
        if r["kind"] == "hotel" and r["stage"] != "won":
            set_stage(r, "interested" if what == "interested" else "lost", user["name"], None if what == "interested" else "Not interested")


# ---------- Customers, quotes and orders ----------

def priced(b: dict) -> dict:
    def amount(v, most: float) -> float:
        try:
            n = float(v)
        except (TypeError, ValueError):
            n = -1.0
        if not 0 <= n <= most:
            raise Fail(422, "Check the price, discount, tax and delivery charge")
        return round(n, 2)

    items = b.get("items")
    if not isinstance(items, list) or not 0 < len(items) <= 100:
        raise Fail(422, "Add at least one product")
    out = []
    for i in items:
        q = i.get("quantity")
        if type(q) is not int or not 1 <= q <= 100_000:
            raise Fail(422, "Check the quantity of each product")
        out.append({"product": need(i.get("product"), "Name each product", 200), "quantity": q, "unitPrice": amount(i.get("unitPrice"), 1e9)})
    return {"items": out, "discountPct": amount(b.get("discountPct"), 100), "taxPct": amount(b.get("taxPct"), 100), "delivery": amount(b.get("delivery"), 1e8)}


def totals(p: dict) -> dict:
    cents = lambda n: int(n * 100 + 0.5) / 100  # noqa: E731  the website rounds in the same way
    sub = cents(sum(i["quantity"] * i["unitPrice"] for i in p["items"]))
    off = cents(sub * p["discountPct"] / 100)
    taxable = cents(sub - off + p["delivery"])
    tax = cents(taxable * p["taxPct"] / 100)
    return {"subtotal": sub, "discount": off, "taxable": taxable, "tax": tax, "total": cents(taxable + tax)}


def rupees(n: float) -> str:
    whole, _, part = f"{n:.2f}".partition(".")
    head, tail = whole[:-3], whole[-3:]
    head = re.sub(r"(?<=\d)(?=(\d\d)+$)", ",", head)
    return f"₹{head + ',' if head else ''}{tail}{'' if part == '00' else '.' + part}"


def long_date(day: str) -> str:
    """2027-01-29 as 29 January 2027."""
    d = datetime.fromisoformat(day)
    return f"{d.day} {d:%B %Y}"


def price_text(p: dict) -> str:
    t = totals(p)
    rows = [f"{i['product']}: {i['quantity']} x {rupees(i['unitPrice'])} = {rupees(i['quantity'] * i['unitPrice'])}" for i in p["items"]]
    if t["discount"]:
        rows.append(f"Discount {p['discountPct']:g}%: -{rupees(t['discount'])}")
    if p["delivery"]:
        rows.append(f"Delivery: {rupees(p['delivery'])}")
    return "\n".join([*rows, f"Tax {p['taxPct']:g}%: {rupees(t['tax'])}", f"Total: {rupees(t['total'])}"])


def new_quote(o, b: dict, user: dict) -> dict:
    until = str(b.get("validUntil") or "")
    if not re.fullmatch(r"\d{4}-\d\d-\d\d", until) or until < datetime.now(IST).date().isoformat():
        raise Fail(422, "Choose a date in the future")
    r = find(o.records, b["recordId"], "Lead") if b.get("recordId") else None
    customer = find(o.customers, b["customerId"], "Customer") if b.get("customerId") else None
    q = {
        **priced(b), "id": uid("q"), "number": "", "recordId": r["id"] if r else None, "customerId": customer["id"] if customer else None,
        "customerName": need(b.get("customerName"), "Type the customer name", 200), "email": address(b.get("email"), "Type a full email"),
        "validUntil": until, "notes": str(b.get("notes") or "")[:2000], "status": "draft", "orderId": None, "createdAt": iso(),
    }
    q["number"] = number(o, "quote", "Q")
    o.quotes.insert(0, q)
    log(r, "note", f"Quote {q['number']} created", user["name"])
    return q


NEXT = {"draft": ("sent",), "sent": ("accepted", "declined", "expired")}


def quote_status(o, q: dict, status, user: dict) -> None:
    if status not in NEXT.get(q["status"], ()):
        raise Fail(409, f"A quote that is {q['status']} cannot become {status}")
    q["status"] = status
    log(first(o.records, q["recordId"]), "note", f"Quote {q['number']} {status}", user["name"])


def order_from_quote(o, q: dict, user: dict) -> dict:
    if q["status"] != "accepted":
        raise Fail(409, "Only an accepted quote can become an order")
    if q["orderId"]:
        raise Fail(409, "This quote already has an order")
    r = first(o.records, q["recordId"])
    c = first(o.customers, q["customerId"]) or next((x for x in o.customers if q["recordId"] and x["recordId"] == q["recordId"]), None)
    if not c:
        contact = next((x for x in r["contacts"] if x["email"] == q["email"]), None) if r else None
        c = {
            "id": uid("cu"), "name": q["customerName"], "city": (r["city"] or "") if r else "", "contactName": (contact["name"] or contact["role"]) if contact else "",
            "email": q["email"], "phone": (contact["phone"] or "") if contact else "", "address": "", "gstin": "", "recordId": q["recordId"], "createdAt": iso(),
        }
        o.customers.insert(0, c)
    q["customerId"] = c["id"]
    for v in o.conversations:
        if v["recordId"] and v["recordId"] == q["recordId"]:
            v["customerId"] = c["id"]
    x = {
        "id": uid("o"), "number": number(o, "order", "O"), "quoteId": q["id"], "quoteNumber": q["number"], "customerId": c["id"], "customerName": c["name"],
        "items": [dict(i) for i in q["items"]], "discountPct": q["discountPct"], "taxPct": q["taxPct"], "delivery": q["delivery"], "status": "confirmed",
        "payment": "unpaid", "invoice": None, "courier": "", "tracking": "", "createdAt": iso(), "history": [],
    }
    note(x, f"Order created from {q['number']}", user["name"])
    o.orders.insert(0, x)
    q["orderId"] = x["id"]
    if r:
        stop_follow_ups(o, r["id"], "They ordered")
        if r["kind"] == "hotel":
            set_stage(r, "won", user["name"])
        log(r, "note", f"Order {x['number']} created. Total {rupees(totals(x)['total'])}.", user["name"])
    return x


def note(x: dict, text: str, by: str) -> None:
    x["history"].insert(0, {"text": text, "by": by, "at": iso()})


LADDER = ("confirmed", "in_production", "dispatched", "delivered")


def update_order(o, x: dict, change: dict, user: dict) -> bool:
    """Returns True when the customer may be told about it."""
    tell = False
    status, payment = change.get("status"), change.get("payment")
    if status and status != x["status"]:
        choice(status, (*LADDER, "cancelled"), "status")
        if x["status"] in ("cancelled", "delivered"):
            raise Fail(409, f"This order is already {x['status']}")
        if status != "cancelled" and LADDER.index(status) < LADDER.index(x["status"]):
            raise Fail(409, "An order cannot move backwards")
        x["status"] = status
        note(x, f"Status changed to {status.replace('_', ' ')}", user["name"])
        tell = status in ("dispatched", "delivered")
    if payment and payment != x["payment"]:
        x["payment"] = choice(payment, ("unpaid", "partly_paid", "paid"), "payment")
        note(x, f"Payment changed to {payment.replace('_', ' ')}", user["name"])
    if "courier" in change:
        courier, tracking = str(change["courier"] or "").strip()[:100], str(change.get("tracking") or "").strip()[:100]
        if (courier, tracking) != (x["courier"], x["tracking"]):
            x.update(courier=courier, tracking=tracking)
            note(x, f"Tracking added: {courier} {tracking}", user["name"])
            tell = tell or x["status"] == "dispatched"
    return tell


def make_invoice(o, x: dict, user: dict) -> None:
    if x["status"] == "cancelled":
        raise Fail(409, "A cancelled order cannot have an invoice")
    if x["invoice"]:
        raise Fail(409, "This order already has an invoice")
    company = options(o)["company"]
    if not company["address"].strip() or not company["gstin"].strip():
        raise Fail(409, "First add Metalit's address and GST number in Settings, Business.")
    customer = find(o.customers, x["customerId"], "Customer")
    # The seller and the buyer are copied, so a later change never changes an old invoice.
    x["invoice"] = {"number": number(o, "invoice", "INV"), "date": iso(), "seller": dict(company), "buyer": {k: customer.get(k, "") for k in ("name", "contactName", "address", "email", "gstin")}}
    note(x, f"Invoice {x['invoice']['number']} created", user["name"])


def letter(o, customer: dict | None, to: str, name: str, subject: str, body: str, r: dict | None = None) -> dict:
    """Queue a business email: a quote, an invoice or news about an order."""
    if any(c["channel"] == "email" and c["address"].lower() == to.lower() and c["optedOut"] for c in o.conversations):
        raise Fail(409, "This address asked not to be contacted.")
    c = conversation("email", name, to, subject, r, customer)
    o.conversations.insert(0, c)
    return outgoing(c, body, "scheduled")


def new_ticket(o, customer: dict, order: dict | None, subject: str, priority: str, text: str) -> dict:
    t = {
        "id": uid("tk"), "number": number(o, "ticket", "S"), "customerId": customer["id"], "customerName": customer["name"], "orderId": order["id"] if order else None,
        "orderNumber": order["number"] if order else None, "subject": subject, "priority": priority, "status": "open", "assigneeId": None, "createdAt": iso(),
        "messages": [{"id": uid("tm"), "from": "customer", "author": customer["contactName"] or customer["name"], "text": text, "at": iso()}],
    }
    o.tickets.insert(0, t)
    if priority == "high":
        notify(o, f"{customer['name']}: {subject}", f"/support/{t['id']}")
    return t


# ---------- Home ----------

def fact(r: dict, key: str):
    return next((f["value"] for f in r["facts"] if f["key"] == key and f["status"] == "confirmed"), None)


def top_events(o, most: int = 5) -> list[dict]:
    """The best coming events. Same score: the cheaper stall first, then the earlier date."""
    today = datetime.now(IST).date().isoformat()

    def usable(r: dict) -> bool:
        last_day = str(fact(r, "deadline") or "9999")
        return r["kind"] == "event" and r["listing"] not in ("rejected", "booked") and str(fact(r, "start_date") or "") >= today and last_day >= today

    def order(r: dict):
        cost = scoring.rupees(fact(r, "cost"))
        return -r["score"], cost if cost is not None else config.event_budget * 100, str(fact(r, "start_date"))

    return sorted((r for r in o.records if usable(r)), key=order)[:most]


def summary(o, user: dict) -> dict:
    leads = [r for r in o.records if r["kind"] == "hotel"]
    fresh = sorted((r for r in leads if r["stage"] == "new"), key=lambda r: -r["score"])
    waiting = [d for d in o.drafts if d["status"] == "waiting"]
    inbox = [c for c in o.conversations if c["needsReply"]]
    tickets = [t for t in o.tickets if t["status"] == "open"]
    limit = iso(utc() + timedelta(days=1))
    calls = [c for c in o.calls if c["nextCallAt"] and c["nextCallAt"] <= limit]
    due = [x for s in o.sequences if s["status"] == "active" for x in s["steps"] if x["status"] == "waiting" and x["dueAt"] <= limit]
    return {
        "badges": {"review": sum(v["status"] == "open" for v in o.reviews), "leads": len(fresh), "outreach": len(waiting), "inbox": len(inbox), "support": len(tickets)},
        "followUpsDue": len(due) + len(calls),
        "stages": [{"stage": s, "count": sum(r["stage"] == s for r in leads)} for s in STAGES],
        "topEvents": top_events(o),
        "attention": [
            *({"id": c["id"], "text": f"{c['recordName'] or c['contactName']} is waiting for a reply", "detail": c["messages"][-1]["bodyText"][:200], "link": f"/inbox?id={c['id']}", "action": "Reply"} for c in inbox[:2]),
            *({"id": d["id"], "text": f"Email to {d['recordName']}", "detail": f"Written by {d['author']}", "link": f"/outreach?draft={d['recordId']}", "action": "Check email"} for d in waiting[:2]),
            *({"id": t["id"], "text": t["subject"], "detail": f"{t['customerName']}, high priority", "link": f"/support/{t['id']}", "action": "Open issue"} for t in tickets if t["priority"] == "high"),
            *({"id": r["id"], "text": f"{r['name']}, {r['city'] or 'India'}", "detail": f"Score {r['score']}, waiting for approval", "link": f"/leads/{r['id']}", "action": "Open lead"} for r in fresh[:2]),
        ][:5],
    }
