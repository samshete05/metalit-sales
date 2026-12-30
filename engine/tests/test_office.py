"""The office: every rule about contacting people, money and automatic work. Nothing here reaches a real service."""
import base64
import hashlib
import hmac
import json
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode

import pytest
from fastapi.testclient import TestClient

from app import login, pipeline, store
from app.config import settings
from app.main import app
from app.models import Contact, Fact, Record, Search, SearchRequest
from app.office import api, connect, rules, work
from app.office.box import box

ADMIN = login.User("s-admin", True, "Test Admin", "admin-1")
SALES = login.User("s-sales", False, "Test Sales", "sales-1")
MONDAY = datetime(2027, 1, 4, 6, 0, tzinfo=timezone.utc)  # 11:30 in India


class Clock:
    now = MONDAY

    def go(self, **more):
        self.now += timedelta(**more)


@pytest.fixture
def clock(monkeypatch):
    c = Clock()
    for m in (rules, work, api):
        monkeypatch.setattr(m, "utc", lambda: c.now)
    return c


@pytest.fixture(autouse=True)
def keys(monkeypatch):
    for k, v in {
        "email_address": "sales@metalit.test", "email_password": "x", "smtp_host": "smtp.test", "imap_host": "imap.test", "emails_per_day": 40,
        "whatsapp_id": "111", "whatsapp_token": "x", "whatsapp_secret": "wa-secret", "meta_verify": "hello-meta", "instagram_id": "222", "instagram_token": "x",
        "instagram_secret": "ig-secret", "plivo_id": "p", "plivo_token": "plivo-secret", "plivo_number": "+91 80000 00001", "team_phone": "+91 80000 00002",
        "public_url": "https://engine.test", "calls_per_day": 50, "owner_phones": ["+91 90000 00009"],
    }.items():
        monkeypatch.setattr(settings, k, v)


@pytest.fixture
def mail(monkeypatch):
    """A pretend mail server: `out` is what left, `new` is what waits in the mailbox."""
    class Box:
        out, new, problem = [], [], None

        def send(self, *a):
            if self.problem:
                raise self.problem
            self.out.append(a)

        def read(self, last):
            new, self.new = self.new, []
            return new, {"valid": "1", "uid": 1}
    b = Box()
    b.out, b.new = [], []
    monkeypatch.setattr(connect, "send_email", b.send)
    monkeypatch.setattr(connect, "fetch_mail", b.read)
    return b


def hotel(n=1, **more):
    r = Record(
        id=f"hotel-{n}", kind="hotel", name=f"Made-up Hotel {n}", city="Manali", website=f"https://hotel{n}.example.com",
        facts=[Fact(key="fire_dining", label="Bonfire", status="not_found"), Fact(key="open_space", label="Lawn", value=True, status="confirmed", source_sentence="Our lawn is large.")],
        contacts=[Contact(id=f"c{n}", role="Sales", email=f"sales@hotel{n}.example.com", phone=f"+9198000000{n:02d}", status="verified", belongs_to="hotel")],
    )
    return pipeline.judge(rules.scoring.score(r.model_copy(update=more)))


def web(user=ADMIN):
    app.dependency_overrides[login.signed_in] = lambda: user
    return TestClient(app)


def ok(r):
    assert r.status_code < 300, r.text
    return r.json()


def save(*records):
    with box() as o:
        rules.import_records(o, list(records))


def approved_email(n=1):
    save(hotel(n))
    w = web()
    ok(w.post(f"/office/leads/hotel-{n}/approve"))
    ok(w.post(f"/office/records/hotel-{n}/draft/send", json={}))
    return w


def tick():
    work.read_inbox()
    work.send_emails()


def lead(n=1):
    with box() as o:
        return rules.find(o.records, f"hotel-{n}", "Record")


def reply(text="Please send prices.", n=1, **more):
    return connect.Mail(f"sales@hotel{n}.example.com", "Asha", "Re: Fire pits", text, f"<in-{n}-{text[:5]}@x>", **more)


# ---------- Saving ----------

def test_a_change_is_saved_completely_or_not_at_all():
    save(hotel())
    with pytest.raises(ZeroDivisionError), box() as o:
        o.records[0]["name"] = "Changed"
        1 / 0  # noqa: B018
    assert lead()["name"] == "Made-up Hotel 1"


def test_the_order_and_the_numbers_stay_after_a_restart():
    save(hotel(1), hotel(2))
    with box() as o:
        assert [rules.number(o, "quote", "Q") for _ in range(2)] == ["Q-0001", "Q-0002"]
    store.reset(settings.db_path)
    with box() as o:
        assert [r["id"] for r in o.records] == ["hotel-2", "hotel-1"]
        assert rules.number(o, "quote", "Q") == "Q-0003"


# ---------- Login ----------

def test_the_rule_itself_refuses_a_first_email_from_sales():
    """Not only the address: any new code that calls this rule is stopped too."""
    save(hotel())
    with pytest.raises(rules.Fail, match="admin"), box() as o:
        rules.send_draft(o, {"status": "draft", "recordId": "hotel-1", "contactId": "c1"}, {"role": "sales", "name": "Test Sales"})


def test_every_office_address_needs_a_login():
    app.dependency_overrides.clear()
    w = TestClient(app)
    paths = app.openapi()["paths"]
    office = [(m, p) for p, ms in paths.items() if p.startswith("/office") for m in ms]
    assert len(office) > 40
    for method, path in office:
        assert w.request(method, path.replace("{", "").replace("}", ""), json={}).status_code in (401, 503), (method, path)


def test_only_an_admin_sends_the_first_email_and_changes_settings(mail):
    save(hotel())
    w = web(SALES)
    ok(w.post("/office/leads/hotel-1/approve"))
    assert w.post("/office/records/hotel-1/draft/send", json={}).status_code == 403
    assert w.get("/office/settings").status_code == 403
    assert w.put("/office/settings/automation", json={"leads": True}).status_code == 403
    tick()
    assert mail.out == []


# ---------- Leads ----------

def test_a_finished_search_arrives_in_leads_and_a_second_one_keeps_the_teams_work():
    s = Search(id="s1", query="Manali", kind="hotel", cities=["Manali"], filters={}, limit=7)
    work.import_search(s, [hotel(checked_at="2027-01-01T00:00:00Z")])
    w = web()
    ok(w.post("/office/leads/hotel-1/approve"))
    ok(w.post("/office/records/hotel-1/notes", json={"text": "Call in spring"}))
    work.import_search(s, [hotel(checked_at="2027-01-02T00:00:00Z", name="New Name")])
    r = lead()
    assert (r["name"], r["stage"]) == ("New Name", "approved")
    assert any(t["text"] == "Call in spring" for t in r["timeline"])
    assert len(ok(w.get("/office/leads"))) == 1


def test_a_search_really_brings_its_results(monkeypatch):
    seen = []
    monkeypatch.setattr(pipeline, "after_search", lambda s, r: seen.append((s.status, r)))
    monkeypatch.setattr(pipeline, "discover", _nothing)
    import asyncio
    asyncio.run(pipeline.run(Search(id="s2", query="Manali", kind="hotel", cities=["Manali"], filters={}, limit=7)))
    assert seen == [("done", [])]


async def _nothing(*_):
    return []


def test_a_persons_decision_is_kept_and_a_wrong_contact_is_never_used():
    c = Contact(id="c1", email="gm@hotel1.example.com", status="likely", belongs_to="hotel")
    save(hotel(contacts=[c], checked_at="2027-01-01T00:00:00Z"))
    w = web()
    v = ok(w.get("/office/reviews"))[0]
    assert ok(w.get("/office/records/hotel-1/draft"))["blocked"] == "Approve the lead first."
    ok(w.post(f"/office/reviews/{v['id']}/decision", json={"action": "accept"}))
    assert w.post(f"/office/reviews/{v['id']}/decision", json={"action": "accept"}).status_code == 409
    save(hotel(contacts=[c], checked_at="2027-01-03T00:00:00Z"))
    assert lead()["contacts"][0]["confirmedByPerson"] is True
    assert ok(w.get("/office/reviews")) == []


def test_a_contact_that_nobody_matched_to_the_hotel_is_blocked():
    save(hotel(contacts=[Contact(id="c1", email="a@hotel1.example.com", status="verified")]))
    w = web()
    ok(w.post("/office/leads/hotel-1/approve"))
    r = w.post("/office/records/hotel-1/draft/send", json={})
    assert r.status_code == 409 and "Check again" in r.text


def test_new_points_change_the_scores_and_must_add_up():
    save(hotel())
    w = web()
    before, points = lead()["score"], ok(w.get("/office/settings"))["weights"]
    points["hotel"]["Lawn, terrace, rooftop or garden"] += 5
    assert w.put("/office/settings/weights", json=points).status_code == 422
    points["hotel"]["Bonfire or outdoor dining"] -= 5
    ok(w.put("/office/settings/weights", json=points))
    assert lead()["score"] == before + 5


# ---------- Emails ----------

def test_the_first_email_and_the_follow_ups(clock, mail):
    w = approved_email()
    assert mail.out == []
    tick()
    assert [m[0] for m in mail.out] == ["sales@hotel1.example.com"]
    assert "Our lawn is large." in mail.out[0][2] and lead()["stage"] == "contacted"
    tick()
    clock.go(days=6)
    tick()
    assert len(mail.out) == 1
    for day, count in ((1, 2), (3, 3), (4, 4)):  # Monday the 11th, Thursday the 14th, Monday the 18th
        clock.go(days=day)
        tick()
        tick()
        assert len(mail.out) == count
    assert mail.out[1][1].startswith("Re: ") and mail.out[1][4] == [mail.out[0][3]]
    assert len({m[2] for m in mail.out}) == 4  # every text is different
    assert ok(w.get("/office/sequences"))[0]["status"] == "finished"
    assert ok(w.get("/office/calls"))[0]["reason"] == "No reply to any email"
    clock.go(days=30)
    tick()
    assert len(mail.out) == 4


@pytest.mark.parametrize("hours", [-6, 10, 24 * 6])  # 5:30, 21:30 and Sunday
def test_no_follow_up_at_night_or_on_sunday(clock, mail, hours):
    approved_email()
    tick()
    clock.go(days=7, hours=hours)
    if hours < 0:
        clock.go(days=1)
    tick()
    assert len(mail.out) == 1


def test_no_follow_up_when_the_mailbox_cannot_be_read(clock, mail, monkeypatch):
    approved_email()
    tick()

    def broken(_):
        raise connect.TryLater("The mailbox did not answer.")
    monkeypatch.setattr(connect, "fetch_mail", broken)
    clock.go(days=8)
    tick()
    assert len(mail.out) == 1
    assert ok(web().get("/office/connections"))["mailProblem"]


def test_after_a_long_stop_two_follow_ups_never_leave_together(clock, mail):
    approved_email()
    tick()
    clock.go(days=28)
    tick()
    tick()
    assert len(mail.out) == 2
    clock.go(days=3)
    tick()
    assert len(mail.out) == 3


@pytest.mark.parametrize("kind", ["reply", "stop", "auto", "bounce"])
def test_an_answer_stops_the_follow_ups(clock, mail, kind):
    w = approved_email()
    tick()
    mail.new = [{
        "reply": reply(), "stop": reply("Please stop emailing us.\n\n> May I send you our catalogue?"), "auto": reply("I am away.", kind="auto_reply"),
        "bounce": connect.Mail("mailer-daemon@x.test", "", "Failed", "No such user", "<b@x>", "delivery_failed", [mail.out[0][3]]),
    }[kind]]
    clock.go(days=7)
    tick()
    clock.go(days=7)
    tick()
    assert len(mail.out) == 1
    c, s = ok(w.get("/office/conversations"))[0], ok(w.get("/office/sequences"))[0]
    assert len(c["messages"]) == 2 and s["status"] == ("paused" if kind == "auto" else "stopped")
    assert c["needsReply"] is (kind == "reply")
    if kind == "stop":
        assert lead()["doNotContact"] and w.post(f"/office/conversations/{c['id']}/replies", json={"text": "Hi"}).status_code == 409
    if kind == "bounce":
        assert lead()["contacts"][0]["status"] == "unverified" and ok(w.get("/office/reviews"))[0]["problem"] == "The email was not delivered"


def test_a_follow_up_that_waits_to_be_tried_again_does_not_leave_after_a_reply(clock, mail):
    approved_email()
    tick()
    mail.problem = connect.TryLater("Busy")
    clock.go(days=7)
    tick()
    mail.problem, mail.new = None, [reply()]
    clock.go(minutes=11)
    tick()
    clock.go(days=1)
    tick()
    assert len(mail.out) == 1


def test_an_email_is_never_sent_twice(clock, mail):
    w = approved_email()
    mail.problem = connect.Unsure("The connection broke")
    tick()
    mail.problem = None
    clock.go(days=8)
    tick()
    m = ok(w.get("/office/conversations"))[0]["messages"][0]
    assert mail.out == [] and m["status"] == "failed" and ok(w.get("/office/sequences"))[0]["status"] == "paused"
    # The engine stopped in the middle of sending.
    with box() as o:
        o.conversations[0]["messages"][0]["status"] = "sending"
    work.recover()
    tick()
    assert mail.out == []


def test_a_mail_server_that_is_busy_is_tried_again(clock, mail):
    approved_email()
    mail.problem = connect.TryLater("Busy")
    tick()
    mail.problem = None
    tick()
    assert mail.out == []
    clock.go(minutes=11)
    tick()
    assert len(mail.out) == 1


def test_an_address_that_does_not_exist(clock, mail):
    w = approved_email()
    mail.problem = connect.NotSent("No such address")
    tick()
    d = ok(w.get("/office/records/hotel-1/draft"))
    assert d["status"] == "draft" and "not verified" in d["blocked"]


def test_the_same_address_gets_one_first_email(clock, mail):
    approved_email()
    twin = hotel(2, contacts=[Contact(id="c2", email="SALES@hotel1.example.com", status="verified", belongs_to="hotel")])
    save(twin)
    w = web()
    ok(w.post("/office/leads/hotel-2/approve"))
    r = w.post("/office/records/hotel-2/draft/send", json={})
    assert r.status_code == 409 and "already got a first email" in r.text


def test_the_daily_limit_and_a_later_time(clock, mail, monkeypatch):
    monkeypatch.setattr(settings, "emails_per_day", 1)
    approved_email(1)
    approved_email(2)
    tick()
    assert len(mail.out) == 1
    monkeypatch.setattr(settings, "emails_per_day", 40)
    save(hotel(3))
    w = web()
    ok(w.post("/office/leads/hotel-3/approve"))
    assert w.post("/office/records/hotel-3/draft/send", json={"sendAt": "2020-01-01T10:00:00Z"}).status_code == 422
    ok(w.post("/office/records/hotel-3/draft/send", json={"sendAt": "2027-01-05T06:00:00Z"}))
    tick()
    assert len(mail.out) == 2
    clock.go(days=1, minutes=1)
    tick()
    assert len(mail.out) == 3


def test_rejecting_a_lead_takes_back_its_planned_email(clock, mail):
    w = approved_email()
    ok(w.post("/office/leads/hotel-1/reject", json={"reason": "Closed"}))
    tick()
    assert mail.out == []


def test_not_connected_says_so(monkeypatch):
    monkeypatch.setattr(settings, "email_password", "")
    monkeypatch.setattr(settings, "plivo_token", "")
    save(hotel())
    w = web()
    ok(w.post("/office/leads/hotel-1/approve"))
    r = w.post("/office/records/hotel-1/draft/send", json={})
    assert r.status_code == 409 and "not connected" in r.text
    assert ok(w.get("/office/conversations")) == []
    call = ok(w.post("/office/calls", json={"recordId": "hotel-1"}))
    assert "not connected" in w.post(f"/office/calls/{call['id']}/start").text


@pytest.mark.parametrize("text,stop", [
    ("STOP", True), ("Unsubscribe.", True), ("Please do not contact us again", True), ("remove us from your mailing list", True), ("Don't send us any more emails", True), ("stop emailing", True),
    ("Please don't call before 10, send prices", False), ("We never stop! Send the catalogue", False), ("Don't send photos by post, use email", False), ("Yes\n\n> reply \"stop\".\n> stop", False),
    ("Thanks\nOn Mon, 4 Jan 2027 at 10:00, Metalit <a@b.test> wrote:\nstop", False), ("Can you stop by our hotel?", False), ("We are not interested in this now", False),
])
def test_who_asks_to_stop(text, stop):
    assert rules.wants_stop(text) is stop


def test_reading_real_shapes_of_email():
    def raw(more="", body="Hello", sender="Asha <Asha@Hotel.test>"):
        return f"From: {sender}\r\nSubject: Hi\r\nMessage-ID: <1@x>\r\n{more}\r\n{body}".encode()
    m = connect.read_mail(raw("In-Reply-To: <ours@metalit.test>\r\n"))
    assert (m.sender, m.kind, m.answers) == ("asha@hotel.test", "human", ["<ours@metalit.test>"])
    assert connect.read_mail(raw("Auto-Submitted: auto-replied\r\n")).kind == "auto_reply"
    assert connect.read_mail(raw("List-Unsubscribe: <mailto:x@y.test>\r\n")) is None
    assert connect.read_mail(raw(sender="sales@metalit.test")) is None
    assert connect.read_mail(raw("Content-Type: text/html\r\n", "<p>Send <b>prices</b></p>")).text.split() == ["Send", "prices"]
    report = 'Content-Type: multipart/report; boundary="b"\r\n'
    part = "--b\r\nContent-Type: text/plain\r\n\r\nFailed\r\n--b\r\nContent-Type: message/delivery-status\r\n\r\nReporting-MTA: dns; x\r\n\r\nAction: {}\r\n--b\r\nContent-Type: message/rfc822\r\n\r\nMessage-ID: <ours@metalit.test>\r\n\r\nx\r\n--b--"
    failed = connect.read_mail(raw(report, part.format("failed"), "MAILER-DAEMON@x.test"))
    assert failed.kind == "delivery_failed" and "<ours@metalit.test>" in failed.answers
    assert connect.read_mail(raw(report, part.format("delayed"), "MAILER-DAEMON@x.test")) is None


# ---------- WhatsApp and Instagram ----------

def whatsapp(text, sender="919800000001", mid="wamid.1", status=None):
    value = {"metadata": {"phone_number_id": "111"}, "contacts": [{"wa_id": sender, "profile": {"name": "Asha"}}]}
    value |= {"statuses": [status]} if status else {"messages": [{"from": sender, "id": mid, "type": "text", "text": {"body": text}}]}
    return {"object": "whatsapp_business_account", "entry": [{"changes": [{"value": value}]}]}


def meta(body, secret="wa-secret"):
    raw = json.dumps(body).encode()
    sign = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return web().post("/hooks/meta", content=raw, headers={"X-Hub-Signature-256": f"sha256={sign}"})


@pytest.fixture
def chat(monkeypatch):
    out = []
    monkeypatch.setitem(connect.SEND, "whatsapp", lambda to, t: out.append((to, t)) or f"wamid.out{len(out)}")
    monkeypatch.setitem(connect.SEND, "instagram", lambda to, t: out.append((to, t)) or f"ig.out{len(out)}")
    monkeypatch.setattr(connect, "send_whatsapp", lambda to, t: out.append((to, t)))
    return out


def test_only_meta_can_put_a_message_in_the_inbox(chat):
    assert meta(whatsapp("Hi"), "wrong").status_code == 403
    assert web().post("/hooks/meta", json=whatsapp("Hi")).status_code == 403
    w = web()
    assert w.get("/hooks/meta?hub.mode=subscribe&hub.verify_token=hello-meta&hub.challenge=42").text == "42"
    assert w.get("/hooks/meta?hub.mode=subscribe&hub.verify_token=no&hub.challenge=42").status_code == 403
    assert ok(w.get("/office/conversations")) == []


def test_a_whatsapp_message_finds_its_hotel_and_can_be_answered(clock, mail, chat):
    w = approved_email()
    tick()
    ok(meta(whatsapp("Do you have photos?")))
    ok(meta(whatsapp("Do you have photos?")))  # Meta sends the same one again
    c = next(c for c in ok(w.get("/office/conversations")) if c["channel"] == "whatsapp")
    assert c["recordId"] == "hotel-1" and len(c["messages"]) == 1 and chat == []
    assert ok(w.get("/office/sequences"))[0]["status"] == "stopped"
    ok(w.post(f"/office/conversations/{c['id']}/replies", json={"text": "Yes, here."}))
    assert chat == [("919800000001", "Yes, here.")]
    ok(meta(whatsapp("", status={"id": "wamid.out1", "status": "failed", "errors": [{"code": 1, "title": "Not reachable"}]})))
    c = next(c for c in ok(w.get("/office/conversations")) if c["channel"] == "whatsapp")
    assert c["messages"][-1]["status"] == "failed" and "Not reachable" in c["messages"][-1]["problem"]
    clock.go(hours=25)
    r = w.post(f"/office/conversations/{c['id']}/replies", json={"text": "Hello?"})
    assert r.status_code == 409 and "24 hours" in r.text


def test_an_instagram_message(chat):
    body = {"object": "instagram", "entry": [{"messaging": [
        {"sender": {"id": "77"}, "message": {"mid": "m1", "text": "Price?"}}, {"sender": {"id": "222"}, "message": {"mid": "m2", "text": "ours", "is_echo": True}},
    ]}]}
    ok(meta(body, "ig-secret"))
    c = ok(web().get("/office/conversations"))
    assert len(c) == 1 and c[0]["channel"] == "instagram" and c[0]["recordId"] is None


def buyer(phone="+91 98000 00001"):
    """A customer with an order that is on its way."""
    w = web()
    c = ok(w.post("/office/customers", json={"name": "Test Villa", "email": "a@villa.test", "phone": phone}))
    q = ok(w.post("/office/quotes", json={
        "customerId": c["id"], "customerName": "Test Villa", "email": "a@villa.test", "validUntil": "2099-01-01", "discountPct": 10, "taxPct": 18, "delivery": 500,
        "items": [{"product": "Fire pit", "quantity": 2, "unitPrice": 45000}],
    }))
    assert w.post(f"/office/quotes/{q['id']}/order").status_code == 409
    for s in ("sent", "accepted"):
        ok(w.patch(f"/office/quotes/{q['id']}", json={"status": s}))
    x = ok(w.post(f"/office/quotes/{q['id']}/order"))
    assert w.post(f"/office/quotes/{q['id']}/order").status_code == 409
    return w, c, x


def test_a_quote_can_be_found_again():
    w, _, x = buyer()
    assert [(q["number"], q["status"]) for q in ok(w.get("/office/quotes"))] == [(x["quoteNumber"], "accepted")]
    assert f"/quotes/{x['quoteId']}" in [f["link"] for f in ok(w.get(f"/office/find?q={x['quoteNumber']}"))]


def test_automatic_answers_use_only_saved_facts_and_open_issues(chat):
    w, c, x = buyer()
    ok(meta(whatsapp("Where is my order?", mid="1")))
    assert chat == []  # it is off until an admin switches it on
    ok(w.put("/office/settings/automation", json={"autoReply": True}))
    ok(w.patch(f"/office/orders/{x['id']}", json={"status": "dispatched", "courier": "Test Courier", "tracking": "T1"}))
    ok(meta(whatsapp("Where is my order?", mid="2")))
    assert "Test Courier" in chat[0][1] and x["number"] in chat[0][1]
    ok(meta(whatsapp("The bowl arrived cracked", mid="3")))
    t = ok(w.get("/office/tickets"))
    assert len(t) == 1 and t[0]["priority"] == "high" and t[0]["number"] in chat[1][1]
    # A stranger learns nothing about orders.
    ok(meta(whatsapp("Where is my order?", sender="919811111111", mid="4")))
    assert "Test Courier" not in chat[2][1] and x["number"] not in chat[2][1]
    ok(meta(whatsapp("Hello again", sender="919811111111", mid="5")))
    assert len(chat) == 3  # one thank-you is enough


def test_two_machines_do_not_talk_for_ever(chat):
    w, *_ = buyer()
    ok(w.put("/office/settings/automation", json={"autoReply": True}))
    for n in range(12):
        ok(meta(whatsapp("track my order", mid=f"x{n}")))
    assert len(chat) == 5


def test_the_owner_can_ask_from_her_own_phone(chat):
    save(hotel())
    ok(meta(whatsapp("leads", sender="919000000009", mid="o1")))
    ok(meta(whatsapp("leads", sender="919000000009", mid="o1")))
    assert len(chat) == 1 and "Made-up Hotel 1" in chat[0][1]
    assert ok(web().get("/office/conversations")) == []
    ok(meta(whatsapp("leads", sender="919811111111", mid="o2")))
    assert len(chat) == 1


# ---------- Calls ----------

def plivo(path, params, token="plivo-secret"):
    base = f"https://engine.test{path}." + "".join(k + params[k] for k in sorted(params))
    sign = base64.b64encode(hmac.new(token.encode(), f"{base}.n1".encode(), hashlib.sha256).digest()).decode()
    return web().post(path, content=urlencode(params), headers={"X-Plivo-Signature-V3": sign, "X-Plivo-Signature-V3-Nonce": "n1", "Content-Type": "application/x-www-form-urlencoded"})


def test_a_call_rings_the_team_first_and_then_the_hotel(monkeypatch):
    asked = []
    monkeypatch.setattr(connect, "_post", lambda what, url, **more: asked.append(more["json"]) or {"request_uuid": "r1"})
    save(hotel())
    w = web()
    call = ok(w.post("/office/calls", json={"recordId": "hotel-1"}))
    ok(w.post(f"/office/calls/{call['id']}/start"))
    assert asked[0]["to"] == "918000000002" and asked[0]["from"] == "918000000001"
    path = f"/hooks/plivo/connect/{call['id']}"
    assert plivo(path, {"CallUUID": "u"}, "wrong").status_code == 403
    r = plivo(path, {"CallUUID": "u", "From": "918000000001"})
    assert "<Number>919800000001</Number>" in r.text and 'callerId="918000000001"' in r.text
    plivo(f"/hooks/plivo/done/{call['id']}", {"DialStatus": "completed"})
    assert ok(w.get("/office/calls"))[0]["last"]["status"] == "talked"
    ok(w.post(f"/office/calls/{call['id']}/outcome", json={"outcome": "interested", "note": "Send prices"}))
    assert lead()["stage"] == "interested"


def test_a_missed_call_goes_to_the_call_list():
    save(hotel())
    assert "<Number>918000000002</Number>" in plivo("/hooks/plivo/incoming", {"From": "919800000001"}).text
    for _ in range(2):
        plivo("/hooks/plivo/missed", {"From": "919800000001", "DialStatus": "no-answer", "CallUUID": "u1"})
    plivo("/hooks/plivo/missed", {"From": "919811111111", "DialStatus": "busy", "CallUUID": "u2"})
    plivo("/hooks/plivo/missed", {"From": "919811111112", "DialStatus": "completed", "CallUUID": "u3"})
    w = web()
    calls = ok(w.get("/office/calls"))
    assert [c["recordId"] for c in calls] == [None, "hotel-1"]
    ok(w.post(f"/office/calls/{calls[0]['id']}/outcome", json={"outcome": "call_back"}))


# ---------- Money ----------

def test_quote_order_invoice_and_delivery(mail):
    w, c, x = buyer()
    # 90,000 - 9,000 + 500 = 81,500, and 18% of it is 14,670.
    assert rules.totals(x)["total"] == 96170 and rules.rupees(96170) == "₹96,170" and rules.rupees(1234567.5) == "₹12,34,567.50"
    r = w.post(f"/office/orders/{x['id']}/invoice")
    assert r.status_code == 409 and "GST" in r.text
    assert w.put("/office/settings/company", json={"name": "Metalit", "address": "Road 1", "gstin": "12"}).status_code == 422
    ok(w.put("/office/settings/company", json={"name": "Metalit", "address": "Road 1", "gstin": "06AAAAA0000A1Z5"}))
    ok(w.post(f"/office/orders/{x['id']}/invoice"))
    assert w.post(f"/office/orders/{x['id']}/invoice").status_code == 409
    ok(w.post(f"/office/orders/{x['id']}/invoice/email"))
    ok(w.put("/office/settings/company", json={"name": "Other", "address": "Road 2", "gstin": "06AAAAA0000A1Z5"}))
    x = ok(w.get(f"/office/orders/{x['id']}"))["order"]
    assert x["invoice"]["seller"]["address"] == "Road 1" and x["invoice"]["number"] == "INV-0001"
    ok(w.put("/office/settings/automation", json={"orderUpdates": True}))
    ok(w.patch(f"/office/orders/{x['id']}", json={"courier": "Test Courier", "tracking": "T1"}))
    ok(w.patch(f"/office/orders/{x['id']}", json={"status": "dispatched"}))
    assert w.patch(f"/office/orders/{x['id']}", json={"status": "confirmed"}).status_code == 409
    work.send_emails()
    assert sorted(m[1] for m in mail.out) == ["Invoice INV-0001", f"Your order {x['number']}"]
    assert any("₹96,170" in m[2] for m in mail.out) and any("Tracking number: T1" in m[2] for m in mail.out)


@pytest.mark.parametrize("bad", [{"items": []}, {"items": [{"product": "x", "quantity": 0, "unitPrice": 1}]}, {"items": [{"product": "x", "quantity": 1, "unitPrice": "nan"}]}, {"taxPct": 101}, {"validUntil": "2020-01-01"}, {"email": "a@b.test\nBcc: x@y.test"}])
def test_a_wrong_quote_is_refused(bad):
    good = {"customerName": "A", "email": "a@b.test", "validUntil": "2099-01-01", "discountPct": 0, "taxPct": 0, "delivery": 0, "items": [{"product": "x", "quantity": 1, "unitPrice": 1}]}
    assert web().post("/office/quotes", json={**good, **bad}).status_code == 422


# ---------- Every day ----------

@pytest.fixture
def started(monkeypatch):
    out = []

    def start(req: SearchRequest):
        out.append((req.kind, req.cities))
        return Search(id=f"d{len(out)}", query=req.query, kind=req.kind, cities=req.cities, filters=req.filters, limit=req.limit)
    monkeypatch.setattr(pipeline, "start", start)
    return out


async def _days(clock, n):
    for _ in range(n):
        await work.daily()
        await work.daily()
        clock.go(days=1)


def test_the_brave_key_alone_starts_the_event_search_but_hotels_wait_for_an_admin(clock, started):
    import asyncio
    asyncio.run(_days(clock, 1))
    assert {k for k, _ in started} == {"event", "magazine"}  # it is a Monday
    started.clear()
    ok(web().put("/office/settings/automation", json={"leads": True, "leadCities": ["Manali", "Shimla", "Leh"], "citiesPerDay": 2, "events": True, "eventCities": ["Goa"]}))
    asyncio.run(_days(clock, 2))
    hotels = [c for k, c in started if k == "hotel"]
    assert hotels == [["Manali"], ["Shimla"], ["Leh"], ["Manali"]]
    assert [c for k, c in started if k == "event"] == [["Goa"], ["Goa"]]


def test_without_the_brave_key_only_events_wait(clock, started):
    import asyncio
    settings.brave_key = ""
    w = web()
    ok(w.put("/office/settings/automation", json={"leads": True, "events": True}))
    asyncio.run(_days(clock, 1))
    assert {k for k, _ in started} == {"hotel"}
    brave = next(i for i in ok(w.get("/office/settings"))["integrations"] if "Brave" in i["name"])
    assert not brave["connected"] and "BRAVE_SEARCH_KEY" in brave["note"]


def event(n, start, score_facts=(), cost=None, **more):
    f = [Fact(key="start_date", label="Date", value=start, status="confirmed"), *(Fact(key=k, label=k, value=True, status="confirmed") for k in score_facts)]
    if cost:
        f.append(Fact(key="cost", label="Cost", value=cost, status="confirmed"))
    return pipeline.judge(rules.scoring.score(Record(id=f"event-{n}", kind="event", name=f"Expo {n}", city="Goa", facts=f, **more)))


def test_the_five_best_events_of_today(clock):
    save(event(1, "2027-02-01"), event(2, "2027-02-02", ["audience_fit", "buyers"]), event(3, "2026-12-01", ["audience_fit", "buyers"]), event(4, "2027-03-01", ["audience_fit"], "₹50,000"),
         event(5, "2027-02-20", ["audience_fit"], "₹20,000"), event(6, "2027-02-05"), event(7, "2027-02-06"))
    w = web()
    top = [r["id"] for r in ok(w.get("/office/summary"))["topEvents"]]
    assert top == ["event-2", "event-5", "event-4", "event-1", "event-6"]
    ok(w.patch("/office/events/event-2", json={"listing": "rejected", "reason": "Too far"}))
    assert "event-2" not in [r["id"] for r in ok(w.get("/office/summary"))["topEvents"]]


def test_no_key_is_ever_shown():
    w = web()
    for p in ("/office/settings", "/office/connections", "/status"):
        text = w.get(p).text
        assert not any(k in text for k in ("wa-secret", "ig-secret", "plivo-secret", "hello-meta"))


# ---------- The real mail code, with a pretend server ----------

class Smtp:
    seen, problem = [], None

    def __init__(self, *_, **__):
        pass

    def login(self, *_):
        if isinstance(self.problem, connect.smtplib.SMTPAuthenticationError):
            raise self.problem

    def send_message(self, m):
        if self.problem:
            raise self.problem
        self.seen.append(m)

    def quit(self):
        pass


@pytest.mark.parametrize("problem,means", [
    (None, None),
    (connect.smtplib.SMTPAuthenticationError(535, b"no"), connect.TryLater),
    (connect.smtplib.SMTPRecipientsRefused({"a@b.test": (550, b"no")}), connect.NotSent),
    (connect.smtplib.SMTPRecipientsRefused({"a@b.test": (451, b"busy")}), connect.TryLater),
    (connect.smtplib.SMTPServerDisconnected("gone"), connect.Unsure),
])
def test_sending_with_smtp(monkeypatch, problem, means):
    monkeypatch.setattr(Smtp, "seen", [])
    monkeypatch.setattr(Smtp, "problem", problem)
    monkeypatch.setattr(connect.smtplib, "SMTP_SSL", Smtp)
    monkeypatch.setattr(settings, "smtp_port", 465)
    go = lambda: connect.send_email("a@b.test", "Hi\nBcc: x@y.test", "₹5", "<n@metalit.test>", ["<o@metalit.test>"])  # noqa: E731
    if means:
        with pytest.raises(means):
            go()
        return
    go()
    m = Smtp.seen[0]
    assert m["Bcc"] is None and m["In-Reply-To"] == "<o@metalit.test>" and "stop" in m["List-Unsubscribe"] and m.get_content().strip() == "₹5"


def test_reading_with_imap(monkeypatch):
    asked = []

    class Imap:
        def __init__(self, *_, **__): pass
        def __enter__(self): return self
        def __exit__(self, *_): pass
        def login(self, *_): pass
        def select(self, _, readonly): assert readonly
        def response(self, _): return "UIDVALIDITY", [b"7"]

        def uid(self, what, *more):
            asked.append((what, *more))
            if what == "search":
                return "OK", [b"3 4 5"] if more[1] == "ALL" else [b"5 6"]
            return "OK", [(b"6 (BODY[] {9}", b"From: a@b.test\r\nSubject: S\r\nMessage-ID: <6@b>\r\n\r\nHello"), b")"]
    monkeypatch.setattr(connect.imaplib, "IMAP4_SSL", Imap)
    assert connect.fetch_mail({}) == ([], {"valid": "7", "uid": 5})
    mails, now = connect.fetch_mail({"valid": "7", "uid": 5})
    assert [m.text for m in mails] == ["Hello"] and now == {"valid": "7", "uid": 6}
    assert ("fetch", "6", "(BODY.PEEK[])") in asked and not any(a[:2] == ("fetch", "5") for a in asked)


def test_a_customer_never_hears_about_another_customers_order(chat):
    w, _, theirs = buyer()
    ok(w.post("/office/customers", json={"name": "Other", "email": "o@villa.test", "phone": "+91 98222 22222"}))
    ok(w.put("/office/settings/automation", json={"autoReply": True}))
    ok(meta(whatsapp("Where is my order?", sender="919822222222")))
    assert len(chat) == 1 and theirs["number"] not in chat[0][1]


def test_an_email_is_marked_before_it_leaves(clock, monkeypatch):
    approved_email()
    seen = []

    def look(*_):
        with box() as o:
            seen.append(o.conversations[0]["messages"][0]["status"])
    monkeypatch.setattr(connect, "send_email", look)
    work.send_emails()
    assert seen == ["sending"]
