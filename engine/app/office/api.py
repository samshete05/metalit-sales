"""The office's addresses. The website uses /office, and WhatsApp, Instagram and Plivo use /hooks.

Every /office address needs a login. Every /hooks address needs the signature of the service that calls it.
"""
import hmac
import json
import logging
from contextlib import contextmanager
from typing import Annotated
from urllib.parse import parse_qsl

from fastapi import APIRouter, BackgroundTasks, Body, Depends, HTTPException, Request, Response
from fastapi.responses import PlainTextResponse

from .. import store
from ..config import settings as config
from ..login import User, signed_in
from ..models import Record
from ..understand import DESTINATIONS
from . import connect, rules
from .box import box
from .rules import Fail, find, first, iso, need, utc

log = logging.getLogger("engine")
router = APIRouter()
hooks = APIRouter()
MAX_HOOK = 1_000_000


# ---------- Who is asking ----------

def person(user: Annotated[User, Depends(signed_in)]) -> dict:
    return {"id": user.member or user.id, "name": user.name or "Team member", "role": "admin" if user.admin else "sales"}


def boss(user: Annotated[dict, Depends(person)]) -> dict:
    if user["role"] != "admin":
        raise HTTPException(403, "Only an admin can do this")
    return user


Person = Annotated[dict, Depends(person)]
Admin = Annotated[dict, Depends(boss)]
Json = Annotated[dict, Body()]


@contextmanager
def desk(user: dict):
    with box() as o:
        me = first(o.team, user["id"])
        if not me:
            o.team.append(dict(user))
        elif me != user:
            me.update(user)
        yield o


OK = {"ok": True}
CONNECT = {
    "email": "Email is not connected yet. An admin must add the mailbox to the engine.",
    "whatsapp": "WhatsApp is not connected yet. An admin must add its keys to the engine.",
    "instagram": "Instagram is not connected yet. An admin must add its keys to the engine.",
    "plivo": "Calls are not connected yet. An admin must add the Plivo keys to the engine.",
}


def must(service: str) -> None:
    if not connect.ready()[service]:
        raise Fail(409, CONNECT[service])


def save_check(r: Record) -> None:
    """After "Check again"."""
    with box() as o:
        rules.import_records(o, [r])


# ---------- Home ----------

@router.get("/summary")
def summary(user: Person) -> dict:
    with desk(user) as o:
        return rules.summary(o, user)


@router.get("/connections")
def connections(user: Person) -> dict:
    """What works now. It never returns a key."""
    with desk(user) as o:
        return {**connect.ready(), "brave": bool(config.brave_key), "google": bool(config.google_key), "mailProblem": o.state.get("mailProblem"), "mailReadAt": o.state.get("mailReadAt"), "automation": rules.options(o)["automation"]}


@router.get("/team")
def team(user: Person) -> list[dict]:
    with desk(user) as o:
        return list(o.team)


@router.get("/notifications")
def notifications(user: Person) -> list[dict]:
    with desk(user) as o:
        return o.notices


@router.post("/notifications/read")
def read_all(user: Person) -> dict:
    with desk(user) as o:
        for n in o.notices:
            n["read"] = True
    return OK


@router.get("/find")
def search(user: Person, q: str = "") -> list[dict]:
    text = q.strip().lower()
    if len(text) < 2:
        return []
    has = lambda *v: any(text in (x or "").lower() for x in v)  # noqa: E731
    with desk(user) as o:
        return [
            *({"type": {"hotel": "Lead", "event": "Event", "magazine": "Magazine"}[r["kind"]], "label": r["name"], "detail": r["city"] or "", "link": f"/{'leads' if r['kind'] == 'hotel' else 'events'}/{r['id']}"} for r in o.records if has(r["name"], r["city"])),
            *({"type": "Customer", "label": c["name"], "detail": c["city"], "link": f"/customers/{c['id']}"} for c in o.customers if has(c["name"], c["city"])),
            *({"type": "Quote", "label": q["number"], "detail": q["customerName"], "link": f"/quotes/{q['id']}"} for q in o.quotes if has(q["number"], q["customerName"])),
            *({"type": "Order", "label": x["number"], "detail": x["customerName"], "link": f"/orders/{x['id']}"} for x in o.orders if has(x["number"], x["customerName"])),
            *({"type": "Issue", "label": t["subject"], "detail": t["customerName"], "link": f"/support/{t['id']}"} for t in o.tickets if has(t["number"], t["subject"])),
        ][:8]


# ---------- Leads, events and review ----------

@router.get("/records/{rid}")
def record(rid: str, user: Person) -> dict:
    with desk(user) as o:
        return find(o.records, rid, "Record")


@router.post("/records/{rid}/notes")
def add_note(rid: str, body: Json, user: Person) -> dict:
    with desk(user) as o:
        rules.log(find(o.records, rid, "Record"), "note", need(body.get("text"), "Write a note", 2000), user["name"])
    return OK


@router.get("/leads")
def leads(user: Person) -> list[dict]:
    with desk(user) as o:
        return [r for r in o.records if r["kind"] == "hotel"]


@router.patch("/leads/assign")
def assign(body: Json, user: Person) -> dict:
    with desk(user) as o:
        owner = find(o.team, body["ownerId"], "Person") if body.get("ownerId") else None
        for rid in body.get("ids") or []:
            r = find(o.records, rid, "Record")
            r["ownerId"] = owner["id"] if owner else None
            rules.log(r, "note", f"Assigned to {owner['name'] if owner else 'nobody'}", user["name"])
    return OK


@router.post("/leads/{rid}/approve")
def approve(rid: str, user: Person) -> dict:
    with desk(user) as o:
        rules.approve(find(o.records, rid, "Record"), user)
    return OK


@router.post("/leads/{rid}/reject")
def reject(rid: str, body: Json, user: Person) -> dict:
    with desk(user) as o:
        rules.reject(o, find(o.records, rid, "Record"), body.get("reason"), user)
    return OK


@router.get("/events")
def events(user: Person) -> list[dict]:
    with desk(user) as o:
        return [r for r in o.records if r["kind"] != "hotel"]


@router.patch("/events/{rid}")
def listing(rid: str, body: Json, user: Person) -> dict:
    with desk(user) as o:
        r = find(o.records, rid, "Record")
        new = rules.choice(body.get("listing"), rules.LISTINGS, "status")
        reason = need(body.get("reason"), "Give a reason", 500) if new == "rejected" else ""
        r["listing"], r["rejectedReason"] = new, reason or None
        if new == "rejected":
            rules.cancel_outreach(o, rid, "Rejected")
        rules.log(r, "stage", f"Marked as {new}{f': {reason}' if reason else ''}", user["name"])
    return OK


@router.get("/reviews")
def reviews(user: Person) -> list[dict]:
    with desk(user) as o:
        return [v for v in o.reviews if v["status"] == "open"]


@router.post("/reviews/{vid}/decision")
def decide(vid: str, body: Json, user: Person) -> dict:
    with desk(user) as o:
        rules.decide(o, vid, body, user)
    return OK


# ---------- Outreach ----------

@router.get("/drafts")
def drafts(user: Person) -> list[dict]:
    with desk(user) as o:
        return [rules.show_draft(o, d) for d in o.drafts]


@router.get("/records/{rid}/draft")
def draft(rid: str, user: Person) -> dict:
    with desk(user) as o:
        return rules.show_draft(o, rules.draft_for(o, rid, user))


@router.put("/records/{rid}/draft")
def save_draft(rid: str, body: Json, user: Person) -> dict:
    with desk(user) as o:
        d = rules.draft_for(o, rid, user)
        rules.edit_draft(d, body)
        return rules.show_draft(o, d)


@router.post("/records/{rid}/draft/submit")
def submit(rid: str, user: Person) -> dict:
    with desk(user) as o:
        rules.submit_draft(o, rules.draft_for(o, rid, user), user)
    return OK


@router.post("/records/{rid}/draft/send")
def send(rid: str, user: Admin, body: Json = {}) -> dict:  # noqa: B006
    must("email")
    with desk(user) as o:
        rules.send_draft(o, rules.draft_for(o, rid, user), user, body.get("sendAt"))
    return OK


@router.get("/sequences")
def sequences(user: Person) -> list[dict]:
    with desk(user) as o:
        return o.sequences


@router.patch("/sequences/{sid}")
def pause(sid: str, body: Json, user: Person) -> dict:
    with desk(user) as o:
        s = find(o.sequences, sid, "Sequence")
        if s["status"] not in ("active", "paused"):
            raise Fail(409, "This sequence has ended")
        to = rules.choice(body.get("status"), ("active", "paused"), "status")
        s.update(status=to, reason="Paused by the team" if to == "paused" else None)
    return OK


# ---------- Calls ----------

@router.get("/calls")
def calls(user: Person) -> list[dict]:
    with desk(user) as o:
        return o.calls


@router.post("/calls")
def add_call(body: Json, user: Person) -> dict:
    with desk(user) as o:
        return rules.add_call(o, find(o.records, body.get("recordId"), "Record"))


@router.post("/calls/{cid}/outcome")
def outcome(cid: str, body: Json, user: Person) -> dict:
    with desk(user) as o:
        rules.outcome(o, find(o.calls, cid, "Call"), body, user)
    return OK


@router.post("/calls/{cid}/start")
def start_call(cid: str, user: Person) -> dict:
    """Ring the team's phone, then connect it to the hotel. A person always speaks."""
    must("plivo")
    with desk(user) as o:
        call = find(o.calls, cid, "Call")
        r = first(o.records, call["recordId"])
        if r and r["doNotContact"]:
            raise Fail(409, "They asked not to be contacted.")
        if not store.take("office", "call", config.calls_per_day):
            raise Fail(429, f"Today's limit of {config.calls_per_day} calls is used up.")
        call["last"] = {"at": iso(), "by": user["name"], "status": "ringing", "id": None}
    try:
        request_id, status = connect.start_call(cid), "ringing"
    except (connect.NotSent, connect.Unsure) as e:
        request_id, status, problem = None, "failed", str(e)
    with box() as o:
        call = find(o.calls, cid, "Call")
        # Plivo may already have told us more than this.
        if status == "failed" or call["last"]["status"] == "ringing":
            call["last"].update(status=status, id=request_id)
    if status == "failed":
        raise Fail(502, problem)
    return OK


# ---------- Inbox ----------

@router.get("/conversations")
def conversations(user: Person) -> list[dict]:
    with desk(user) as o:
        return sorted(o.conversations, key=lambda c: c["updatedAt"], reverse=True)


@router.patch("/conversations/{cid}")
def change_conversation(cid: str, body: Json, user: Person) -> dict:
    with desk(user) as o:
        c = find(o.conversations, cid, "Conversation")
        if body.get("unread") is False:
            c["unread"] = False
        if "assigneeId" in body:
            c["assigneeId"] = find(o.team, body["assigneeId"], "Person")["id"] if body["assigneeId"] else None
        if body.get("recordId"):
            r = find(o.records, body["recordId"], "Record")
            customer = next((x for x in o.customers if x["recordId"] == r["id"]), None)
            c.update(recordId=r["id"], recordName=r["name"], customerId=customer["id"] if customer else c["customerId"])
            if c["optedOut"]:
                r["doNotContact"] = True
                rules.cancel_outreach(o, r["id"], "They asked not to be contacted")
            if any(m["direction"] == "received" for m in c["messages"]):
                rules.stop_follow_ups(o, r["id"], "They replied")
            rules.log(r, "reply", f"Message from {c['contactName']} linked to this lead", user["name"])
        if body.get("interest"):
            yes = rules.choice(body["interest"], ("interested", "not_interested"), "answer") == "interested"
            c.update(interest=body["interest"], needsReply=c["needsReply"] and yes)
            r = first(o.records, c["recordId"])
            if r and r["kind"] == "hotel" and r["stage"] != "won":
                rules.set_stage(r, "interested" if yes else "lost", user["name"], None if yes else "Not interested")
            if not yes:
                rules.stop_follow_ups(o, c["recordId"], "Not interested")
    return OK


def deliver(cid: str, mid: str) -> str | None:
    """Send one WhatsApp or Instagram message. Returns the problem, if there is one."""
    with box() as o:
        c = find(o.conversations, cid, "Conversation")
        channel, to, text = c["channel"], c["address"], first(c["messages"], mid)["bodyText"]
    external, problem = None, None
    try:
        external = connect.SEND[channel](to, text)
    except (connect.NotSent, connect.Unsure) as e:
        problem = str(e)
    with box() as o:
        c = find(o.conversations, cid, "Conversation")
        first(c["messages"], mid).update(status="failed" if problem else "sent", externalId=external, problem=problem, sentAt=iso())
        if problem:
            c["needsReply"] = True
    return problem


@router.post("/conversations/{cid}/replies")
def answer(cid: str, body: Json, user: Person) -> dict:
    with desk(user) as o:
        c = find(o.conversations, cid, "Conversation")
        channel = c["channel"]
        must(channel)
        m = rules.reply(o, c, body.get("text"), user)
    if channel != "email" and (problem := deliver(cid, m["id"])):
        raise Fail(502, problem)
    return OK


@router.post("/conversations/{cid}/notes")
def conversation_note(cid: str, body: Json, user: Person) -> dict:
    with desk(user) as o:
        find(o.conversations, cid, "Conversation")["notes"].append({"id": rules.uid("nt"), "text": need(body.get("text"), "Write a note", 2000), "by": user["name"], "at": iso()})
    return OK


# ---------- Customers, quotes and orders ----------

@router.get("/customers")
def customers(user: Person) -> list[dict]:
    with desk(user) as o:
        return o.customers


def customer_fields(body: dict) -> dict:
    text = lambda k, n=200: str(body.get(k) or "").strip()[:n]  # noqa: E731
    return {
        "name": need(body.get("name"), "Type a name", 200), "email": rules.address(body.get("email"), "Type a full email"), "city": text("city"),
        "contactName": text("contactName"), "phone": text("phone", 40), "address": text("address", 1000), "gstin": text("gstin", 20).upper(),
    }


@router.post("/customers", status_code=201)
def new_customer(body: Json, user: Person) -> dict:
    """A customer who did not come from a lead, for example from a phone call."""
    with desk(user) as o:
        c = {"id": rules.uid("cu"), **customer_fields(body), "recordId": None, "createdAt": iso()}
        if any(x["email"].lower() == c["email"].lower() for x in o.customers):
            raise Fail(409, "A customer with this email is already saved")
        o.customers.insert(0, c)
        return c


@router.get("/customers/{cid}")
def customer(cid: str, user: Person) -> dict:
    with desk(user) as o:
        c = find(o.customers, cid, "Customer")
        mine = lambda rows: [x for x in rows if x["customerId"] == cid]  # noqa: E731
        return {
            "customer": c, "orders": mine(o.orders), "tickets": mine(o.tickets), "quotes": mine(o.quotes),
            "conversations": [x for x in o.conversations if x["customerId"] == cid or (x["recordId"] and x["recordId"] == c["recordId"])],
        }


@router.patch("/customers/{cid}")
def change_customer(cid: str, body: Json, user: Person) -> dict:
    with desk(user) as o:
        c = find(o.customers, cid, "Customer")
        c.update(customer_fields({**c, **body}))
        for x in [*o.orders, *o.tickets]:
            if x["customerId"] == cid:
                x["customerName"] = c["name"]
    return OK


@router.get("/products")
def products(user: Person) -> list[dict]:
    with desk(user) as o:
        return rules.options(o)["products"]


@router.get("/quotes")
def quotes(user: Person) -> list[dict]:
    with desk(user) as o:
        return o.quotes[:]


@router.get("/quotes/{qid}")
def quote(qid: str, user: Person) -> dict:
    with desk(user) as o:
        return find(o.quotes, qid, "Quote")


@router.post("/quotes", status_code=201)
def new_quote(body: Json, user: Person) -> dict:
    with desk(user) as o:
        return rules.new_quote(o, body, user)


@router.patch("/quotes/{qid}")
def quote_status(qid: str, body: Json, user: Person) -> dict:
    with desk(user) as o:
        rules.quote_status(o, find(o.quotes, qid, "Quote"), body.get("status"), user)
    return OK


def sign_off(o, user: dict) -> str:
    company = rules.options(o)["company"]
    return "\n".join(x for x in ("Regards,", user["name"], company["name"], company["phone"]) if x)


@router.post("/quotes/{qid}/email")
def email_quote(qid: str, user: Person) -> dict:
    must("email")
    with desk(user) as o:
        q = find(o.quotes, qid, "Quote")
        if q["status"] not in ("draft", "sent"):
            raise Fail(409, f"This quote is already {q['status']}")
        extra = f"\n\n{q['notes']}" if q["notes"] else ""
        body = f"Hello,\n\nHere is your quote {q['number']}, valid until {rules.long_date(q['validUntil'])}.\n\n{rules.price_text(q)}{extra}\n\nReply to this email to accept it or to ask a question.\n\n{sign_off(o, user)}"
        r = first(o.records, q["recordId"])
        rules.letter(o, first(o.customers, q["customerId"]), q["email"], q["customerName"], f"Quote {q['number']}", body, r)
        if q["status"] == "draft":
            rules.quote_status(o, q, "sent", user)
    return OK


@router.post("/quotes/{qid}/order")
def order_from_quote(qid: str, user: Person) -> dict:
    with desk(user) as o:
        return rules.order_from_quote(o, find(o.quotes, qid, "Quote"), user)


@router.get("/orders")
def orders(user: Person) -> list[dict]:
    with desk(user) as o:
        return o.orders


@router.get("/orders/{oid}")
def order(oid: str, user: Person) -> dict:
    with desk(user) as o:
        x = find(o.orders, oid, "Order")
        return {"order": x, "customer": find(o.customers, x["customerId"], "Customer")}


@router.patch("/orders/{oid}")
def change_order(oid: str, body: Json, user: Person) -> dict:
    with desk(user) as o:
        x = find(o.orders, oid, "Order")
        tell = rules.update_order(o, x, body, user)
        if tell and rules.options(o)["automation"]["orderUpdates"] and connect.ready()["email"]:
            c = find(o.customers, x["customerId"], "Customer")
            try:
                rules.letter(o, c, c["email"], c["contactName"] or c["name"], f"Your order {x['number']}", f"Hello,\n\n{rules.order_line(x)}\n\n{sign_off(o, user)}")
                rules.note(x, f"Email about this sent to {c['email']}", "System")
            except Fail:
                rules.note(x, "No email was sent, because they asked not to be contacted", "System")
    return OK


@router.post("/orders/{oid}/invoice")
def invoice(oid: str, user: Person) -> dict:
    with desk(user) as o:
        rules.make_invoice(o, find(o.orders, oid, "Order"), user)
    return OK


@router.post("/orders/{oid}/invoice/email")
def email_invoice(oid: str, user: Person) -> dict:
    must("email")
    with desk(user) as o:
        x = find(o.orders, oid, "Order")
        if not x["invoice"]:
            raise Fail(409, "Create the invoice first")
        c, v = find(o.customers, x["customerId"], "Customer"), x["invoice"]
        seller = v["seller"]
        pay = f"\n\nPayment details:\n{seller['bank']}" if seller["bank"] else ""
        body = (
            f"Hello,\n\nHere is invoice {v['number']} for order {x['number']}.\n\nFrom: {seller['name']}, {seller['address']}\nGST number: {seller['gstin']}\n\n"
            f"{rules.price_text(x)}{pay}\n\n{sign_off(o, user)}"
        )
        rules.letter(o, c, c["email"], c["contactName"] or c["name"], f"Invoice {v['number']}", body)
        rules.note(x, f"Invoice emailed to {c['email']}", user["name"])
    return OK


# ---------- Support ----------

@router.get("/tickets")
def tickets(user: Person) -> list[dict]:
    with desk(user) as o:
        return o.tickets


@router.get("/tickets/{tid}")
def ticket(tid: str, user: Person) -> dict:
    with desk(user) as o:
        return find(o.tickets, tid, "Issue")


PRIORITY = ("low", "normal", "high")


@router.post("/tickets", status_code=201)
def new_ticket(body: Json, user: Person) -> dict:
    with desk(user) as o:
        c = find(o.customers, body.get("customerId"), "Customer")
        x = find(o.orders, body["orderId"], "Order") if body.get("orderId") else None
        if x and x["customerId"] != c["id"]:
            raise Fail(422, "This order belongs to another customer")
        return rules.new_ticket(o, c, x, need(body.get("subject"), "Type a subject", 200), rules.choice(body.get("priority", "normal"), PRIORITY, "priority"), need(body.get("text"), "Describe the problem"))


@router.patch("/tickets/{tid}")
def change_ticket(tid: str, body: Json, user: Person) -> dict:
    with desk(user) as o:
        t = find(o.tickets, tid, "Issue")
        if body.get("priority"):
            t["priority"] = rules.choice(body["priority"], PRIORITY, "priority")
        if body.get("status"):
            t["status"] = rules.choice(body["status"], ("open", "closed"), "status")
        if "assigneeId" in body:
            t["assigneeId"] = find(o.team, body["assigneeId"], "Person")["id"] if body["assigneeId"] else None
    return OK


@router.post("/tickets/{tid}/replies")
def ticket_reply(tid: str, body: Json, user: Person) -> dict:
    """Save an answer. With "email": true it also goes to the customer."""
    if body.get("email"):
        must("email")
    with desk(user) as o:
        t = find(o.tickets, tid, "Issue")
        text = need(body.get("text"), "Write a reply")
        if body.get("email"):
            c = find(o.customers, t["customerId"], "Customer")
            rules.letter(o, c, c["email"], c["contactName"] or c["name"], f"{t['subject']} ({t['number']})", f"{text}\n\n{sign_off(o, user)}")
        t["messages"].append({"id": rules.uid("tm"), "from": "team", "author": user["name"], "text": text, "at": iso(), "emailed": bool(body.get("email"))})
    return OK


# ---------- Settings ----------

@router.get("/settings")
def get_settings(user: Admin) -> dict:
    with desk(user) as o:
        s, on = rules.options(o), connect.ready()
        note = lambda k, yes: yes if on[k] else "Not connected. Its keys are not in the engine's settings yet."  # noqa: E731
        hook = f"{config.public_url}/hooks" if config.public_url else ""
        return {
            **s, "users": [{**t, "email": "", "active": True} for t in o.team], "cities": [d["city"] for d in DESTINATIONS],
            "hooks": {"meta": f"{hook}/meta", "plivo": f"{hook}/plivo/incoming"} if hook else None,
            "integrations": [
                {"name": "Email", "connected": on["email"], "note": o.state.get("mailProblem") or note("email", f"Sends and reads {config.email_address}, {config.emails_per_day} emails a day at most")},
                {"name": "Calls (Plivo)", "connected": on["plivo"], "note": note("plivo", "Rings the team's phone first, then the hotel")},
                {"name": "WhatsApp", "connected": on["whatsapp"], "note": note("whatsapp", "Messages arrive in Inbox")},
                {"name": "Instagram", "connected": on["instagram"], "note": note("instagram", "Messages arrive in Inbox")},
                {"name": "Hotel search (Google)", "connected": bool(config.google_key), "note": "Finds hotels" if config.google_key else "Not connected. Add GOOGLE_PLACES_KEY to the engine."},
                {"name": "Event and magazine search (Brave)", "connected": bool(config.brave_key), "note": "Finds events and magazines" if config.brave_key else "Waiting for the key. Add BRAVE_SEARCH_KEY to the engine. Nothing else is needed."},
            ],
        }


@router.put("/settings/templates/{kind}")
def template(kind: str, body: Json, user: Admin) -> dict:
    with desk(user) as o:
        t = next((t for t in rules.options(o)["templates"] if t["kind"] == kind), None)
        if not t:
            raise Fail(404, "Template not found")
        t.update(subject=need(body.get("subject"), "Write a subject", 200), body=need(body.get("body"), "Write a message"), followUp=need(body.get("followUp"), "Write a follow-up"))
    return OK


@router.put("/settings/weights")
def weights(body: Json, user: Admin) -> dict:
    with desk(user) as o:
        rules.save_weights(o, body)
    return OK


@router.put("/settings/company")
def company(body: Json, user: Admin) -> dict:
    with desk(user) as o:
        new = {k: str(body.get(k) or "").strip()[:1000] for k in rules.COMPANY}
        need(new["name"], "Type the business name")
        new["gstin"] = new["gstin"].upper().replace(" ", "")
        if new["gstin"] and (len(new["gstin"]) != 15 or not new["gstin"].isalnum()):
            raise Fail(422, "A GST number has 15 letters and numbers")
        rules.options(o)["company"] = new
    return OK


@router.put("/settings/products")
def save_products(body: Json, user: Admin) -> dict:
    rows = body.get("products")
    if not isinstance(rows, list) or len(rows) > 300:
        raise Fail(422, "Check the product list")
    clean = [{"name": need(p.get("name"), "Name each product", 200), "price": rules.priced({"items": [{"product": "x", "quantity": 1, "unitPrice": p.get("price")}], "discountPct": 0, "taxPct": 0, "delivery": 0})["items"][0]["unitPrice"]} for p in rows]
    with desk(user) as o:
        rules.options(o)["products"] = clean
    return OK


@router.put("/settings/automation")
def automation(body: Json, user: Admin) -> dict:
    known = {d["city"] for d in DESTINATIONS}
    with desk(user) as o:
        now = dict(rules.options(o)["automation"])
        for k, old in rules.AUTOMATION.items():
            if k not in body:
                continue
            v = body[k]
            if isinstance(old, bool) and not isinstance(v, bool):
                raise Fail(422, "Choose on or off")
            if isinstance(old, list) and (not isinstance(v, list) or any(c not in known for c in v)):
                raise Fail(422, "Choose cities from the list")
            if k == "citiesPerDay" and (type(v) is not int or not 1 <= v <= 5):
                raise Fail(422, "Choose 1 to 5 cities a day")
            now[k] = v
        rules.options(o)["automation"] = now
    return OK


# ---------- WhatsApp and Instagram ----------

async def raw_body(request: Request) -> bytes:
    data = b""
    async for part in request.stream():
        data += part
        if len(data) > MAX_HOOK:
            raise HTTPException(413, "Too large")
    return data


Raw = Annotated[bytes, Depends(raw_body)]


@hooks.get("/meta")
def meta_hello(request: Request) -> Response:
    """Meta asks this once, when the webhook is added."""
    q = request.query_params
    given = q.get("hub.verify_token", "")
    if q.get("hub.mode") != "subscribe" or not config.meta_verify or not hmac.compare_digest(given.encode(), config.meta_verify.encode()):
        raise HTTPException(403, "Wrong verify token")
    return PlainTextResponse(q.get("hub.challenge", ""))


@hooks.post("/meta")
def meta_message(raw: Raw, request: Request, later: BackgroundTasks) -> dict:
    signature = request.headers.get("X-Hub-Signature-256", "")
    whatsapp = connect.meta_signed(raw, signature, config.whatsapp_secret)
    if not whatsapp and not connect.meta_signed(raw, signature, config.instagram_secret):
        raise HTTPException(403, "Wrong signature")
    try:
        body = json.loads(raw)
    except ValueError:
        raise HTTPException(400, "Not JSON") from None
    chats, failed = connect.read_meta(body if isinstance(body, dict) else {})
    owners = {rules.digits(p) for p in config.owner_phones if len(rules.digits(p)) == 10}
    with box() as o:
        for chat in chats:
            if chat.channel == "whatsapp" and rules.digits(chat.sender) in owners:
                done = o.state.setdefault("ownerMessages", [])
                if chat.id not in done:
                    o.state["ownerMessages"] = [*done, chat.id][-100:]
                    later.add_task(tell_owner, chat.sender, rules.owner_answer(o, chat.text))
                continue
            known = any(c["channel"] == chat.channel and c["address"] == chat.sender for c in o.conversations)
            kind = "opt_out" if known and rules.wants_stop(chat.text) else "human"
            c = rules.incoming(o, chat.channel, chat.sender, chat.name, chat.text, chat.id, kind)
            if not c or kind != "human":
                continue
            words = rules.care(o, c, chat.text)
            if words and rules.options(o)["automation"]["autoReply"] and connect.ready()[chat.channel] and not c["optedOut"]:
                m = rules.outgoing(c, words, "sending", auto=True)
                later.add_task(deliver, c["id"], m["id"])
        for external, why in failed:
            for c in o.conversations:
                for m in c["messages"]:
                    if m.get("externalId") == external and m["status"] != "failed":
                        m.update(status="failed", problem=f"WhatsApp could not deliver it: {why}")
                        c["needsReply"] = True
                        rules.notify(o, f"A message to {c['recordName'] or c['contactName']} was not delivered", f"/inbox?id={c['id']}")
    return OK


def tell_owner(to: str, text: str) -> None:
    if not connect.ready()["whatsapp"]:
        return
    try:
        connect.send_whatsapp(to, text)
    except (connect.NotSent, connect.Unsure) as e:
        log.warning("The owner's question could not be answered: %s", e)


# ---------- Plivo ----------

def plivo(raw: Raw, request: Request) -> dict[str, str]:
    params = dict(parse_qsl(raw.decode("utf-8", "replace"), keep_blank_values=True))
    if not connect.ready()["plivo"] or not connect.plivo_signed(request.url.path, params, request.headers):
        raise HTTPException(403, "Wrong signature")
    return params


Plivo = Annotated[dict, Depends(plivo)]


def xml(text: str) -> Response:
    return Response(text, media_type="application/xml")


@hooks.post("/plivo/connect/{cid}")
def connect_call(cid: str, _: Plivo) -> Response:
    """The team's phone was answered. Now ring the hotel."""
    with box() as o:
        call = first(o.calls, cid)
        r = first(o.records, call["recordId"]) if call else None
        if not call or not call.get("last") or (r and r["doNotContact"]):
            return xml(connect.say("This call cannot be made."))
        call["last"]["status"] = "connecting"
        return xml(connect.dial(call["phone"], f"/hooks/plivo/done/{cid}"))


@hooks.post("/plivo/done/{cid}")
def call_done(cid: str, p: Plivo) -> Response:
    with box() as o:
        call = first(o.calls, cid)
        if call and call.get("last"):
            call["last"]["status"] = "talked" if p.get("DialStatus") == "completed" else "no_answer"
    return xml('<?xml version="1.0" encoding="UTF-8"?><Response></Response>')


@hooks.post("/plivo/ended/{cid}")
def call_ended(cid: str, _: Plivo) -> dict:
    with box() as o:
        call = first(o.calls, cid)
        if call and call.get("last") and call["last"]["status"] == "ringing":
            call["last"]["status"] = "team_no_answer"
    return OK


@hooks.post("/plivo/incoming")
def call_in(_: Plivo) -> Response:
    """Somebody calls the Metalit number. It rings on the team's phone."""
    return xml(connect.dial(config.team_phone, "/hooks/plivo/missed"))


@hooks.post("/plivo/missed")
def missed(p: Plivo) -> Response:
    if p.get("DialStatus") == "completed":
        return xml('<?xml version="1.0" encoding="UTF-8"?><Response></Response>')
    number = "+" + rules.re.sub(r"\D", "", p.get("From", ""))
    with box() as o:
        # A second message about the same call must not add it twice.
        if p.get("CallUUID") and any(c.get("externalId") == p["CallUUID"] for c in o.calls):
            return xml(connect.say("Thank you for calling Metalit. We will call you back."))
        r, customer = rules.who_is(o, "whatsapp", number)
        name = (customer or {}).get("contactName") or (r or {}).get("name") or "Unknown caller"
        o.calls.insert(0, {
            "id": rules.uid("cl"), "recordId": r["id"] if r else None, "recordName": r["name"] if r else (customer or {}).get("name") or number, "contactName": name,
            "phone": number, "nextCallAt": iso(utc()), "log": [], "reason": "Missed call. They called Metalit.", "last": None, "externalId": p.get("CallUUID"),
        })
        rules.stop_follow_ups(o, r["id"] if r else None, "They called")
        rules.notify(o, f"Missed call from {r['name'] if r else number}", "/outreach?tab=calls")
    return xml(connect.say("Thank you for calling Metalit. We will call you back."))
