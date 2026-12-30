"""Email (SMTP and IMAP), WhatsApp, Instagram and Plivo. Only this file talks to them.

Keys, message texts and phone numbers are never logged.
"""
import base64
import email
import email.policy
import hashlib
import hmac
import imaplib
import logging
import re
import smtplib
import ssl
from dataclasses import dataclass, field
from email.message import EmailMessage
from email.utils import formataddr, formatdate, make_msgid, parseaddr
from urllib.parse import unquote, urlsplit
from xml.sax.saxutils import escape

import httpx
from bs4 import BeautifulSoup

from ..config import settings

log = logging.getLogger("engine")


class NotSent(Exception):
    """The service refused it, so it surely did not leave."""


class TryLater(Exception):
    """Nothing left yet, for example because the mail server did not answer."""


class Unsure(Exception):
    """The connection broke in the middle. It may have left, so nobody may send it again by itself."""


def ready() -> dict[str, bool]:
    s = settings
    return {
        "email": bool(s.email_address and s.email_password and s.smtp_host and s.imap_host),
        "whatsapp": bool(s.whatsapp_id and s.whatsapp_token and s.whatsapp_secret and s.meta_verify),
        "instagram": bool(s.instagram_id and s.instagram_token and s.instagram_secret and s.meta_verify),
        "plivo": bool(s.plivo_id and s.plivo_token and s.plivo_number and s.team_phone and s.public_url.startswith("https://")),
    }


# ---------- Email ----------

def new_message_id() -> str:
    return make_msgid(domain=settings.email_address.rpartition("@")[2] or "localhost")


def send_email(to: str, subject: str, body: str, message_id: str, refs: list[str]) -> None:
    m = EmailMessage(policy=email.policy.SMTP)
    m["From"], m["To"] = formataddr((settings.email_name, settings.email_address)), to
    m["Subject"], m["Date"], m["Message-ID"] = " ".join(subject.split()), formatdate(localtime=False), message_id
    m["List-Unsubscribe"] = f"<mailto:{settings.email_address}?subject=stop>"
    if refs:
        m["In-Reply-To"], m["References"] = refs[-1], " ".join(refs[-10:])
    m.set_content(body)
    secure = ssl.create_default_context()
    server = None
    try:
        try:
            if settings.smtp_port == 465:
                server = smtplib.SMTP_SSL(settings.smtp_host, 465, timeout=30, context=secure)
            else:
                server = smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=30)
                server.starttls(context=secure)
            server.login(settings.email_address, settings.email_password)
        except smtplib.SMTPAuthenticationError as e:
            raise TryLater("The mail server refused the email address or password.") from e
        except (OSError, smtplib.SMTPException) as e:
            raise TryLater(f"The mail server did not answer ({type(e).__name__}).") from e
        try:
            server.send_message(m)
        except smtplib.SMTPRecipientsRefused as e:
            code = next(iter(e.recipients.values()))[0]
            if 400 <= code < 500:
                raise TryLater("The mail server asked us to try again later.") from e
            raise NotSent("The mail server says this address does not exist or cannot get mail.") from e
        except (smtplib.SMTPSenderRefused, smtplib.SMTPDataError) as e:
            raise TryLater(f"The mail server did not accept the email ({e.smtp_code}).") from e
        except (OSError, smtplib.SMTPException) as e:
            raise Unsure("The connection broke while sending. Check the Sent folder of the mailbox.") from e
    finally:
        if server:
            try:
                server.quit()
            except (OSError, smtplib.SMTPException):
                pass


@dataclass
class Mail:
    sender: str
    name: str
    subject: str
    text: str
    message_id: str | None
    kind: str = "human"
    answers: list[str] = field(default_factory=list)


ID = re.compile(r"<[^<>\s]+@[^<>\s]+>")


def read_mail(raw: bytes) -> Mail | None:
    """Understand one email. None for newsletters and for our own emails."""
    m = email.message_from_bytes(raw, policy=email.policy.default)
    name, sender = parseaddr(str(m.get("From", "")))
    sender = sender.lower()
    if not sender or sender == settings.email_address.lower():
        return None
    part = m.get_body(preferencelist=("plain", "html"))
    try:
        text = part.get_content() if part else ""
    except (LookupError, UnicodeError, KeyError):
        text = ""
    if part and part.get_content_type() == "text/html":
        text = BeautifulSoup(text, "html.parser").get_text("\n", strip=True)
    refs = ID.findall(f"{m.get('References', '')} {m.get('In-Reply-To', '')}")
    out = Mail(sender, name, str(m.get("Subject", "")), text.strip(), str(m.get("Message-ID", "")).strip() or None, answers=refs)
    local = sender.partition("@")[0]
    auto = str(m.get("Auto-Submitted", "no")).strip().lower()
    if m.get_content_type() == "multipart/report" or local in ("mailer-daemon", "postmaster"):
        whole = raw.decode("utf-8", "replace")
        # "Delayed" is only a warning: the mail server still tries.
        if re.search(r"^Action:\s*(delayed|delivered|relayed)", whole, re.I | re.M):
            return None
        out.kind, out.answers = "delivery_failed", [*refs, *ID.findall(whole)]
    elif auto not in ("", "no") or m.get("X-Autoreply") or m.get("X-Autorespond") or str(m.get("Precedence", "")).lower() == "auto_reply":
        out.kind = "auto_reply"
    elif m.get("List-Id") or m.get("List-Unsubscribe") or str(m.get("Precedence", "")).lower() in ("bulk", "list", "junk"):
        if not refs:
            return None
    return out


def fetch_mail(last: dict) -> tuple[list[Mail], dict]:
    """New emails since the last time, and where we are now. Emails stay unread in the real mailbox."""
    try:
        with imaplib.IMAP4_SSL(settings.imap_host, settings.imap_port, timeout=30, ssl_context=ssl.create_default_context()) as box:
            box.login(settings.email_address, settings.email_password)
            box.select("INBOX", readonly=True)
            valid = (box.response("UIDVALIDITY")[1] or [b"0"])[0]
            valid = valid.decode() if isinstance(valid, bytes) else str(valid)
            known = last.get("valid") == valid
            _, found = box.uid("search", None, f"UID {last['uid'] + 1}:*" if known else "ALL")
            uids = [int(x) for x in (found[0] or b"").split()]
            if not known:  # the first time: old emails stay out of the inbox page
                return [], {"valid": valid, "uid": max(uids, default=0)}
            out, done = [], last["uid"]
            for n in sorted(u for u in uids if u > last["uid"])[:50]:
                _, data = box.uid("fetch", str(n), "(BODY.PEEK[])")
                raw = next((d[1] for d in data if isinstance(d, tuple)), None)
                try:
                    mail = read_mail(raw) if raw else None
                except Exception:
                    log.warning("One email could not be read, so it is not in the inbox page.")
                    mail = None
                if mail:
                    out.append(mail)
                done = n
            return out, {"valid": valid, "uid": done}
    except imaplib.IMAP4.abort as e:
        raise TryLater("The mailbox closed the connection.") from e
    except imaplib.IMAP4.error as e:
        raise TryLater("The mailbox refused the email address or password.") from e
    except OSError as e:
        raise TryLater(f"The mailbox did not answer ({type(e).__name__}).") from e


# ---------- WhatsApp and Instagram ----------

def make_client() -> httpx.Client:
    return httpx.Client(timeout=20)


def _post(what: str, url: str, **more) -> dict:
    try:
        with make_client() as c:
            r = c.post(url, **more)
    except (httpx.ConnectError, httpx.ConnectTimeout) as e:
        raise NotSent(f"{what} did not answer. Try again.") from e
    except httpx.HTTPError as e:
        raise Unsure(f"{what} did not confirm it. Check there before you try again.") from e
    try:
        data = r.json()
    except ValueError:
        data = {}
    if r.status_code >= 400:
        problem = data.get("error") if isinstance(data, dict) else None
        code = problem.get("code") if isinstance(problem, dict) else None
        log.warning("%s refused a request: %s, code %s", what, r.status_code, code)
        if code == 131047:
            raise NotSent("WhatsApp allows an answer only within 24 hours of their last message.")
        if r.status_code in (401, 403) or code == 190:
            raise NotSent(f"{what} refused the key. Ask an admin to check it.")
        raise NotSent(f"{what} refused it ({code or r.status_code}).")
    return data if isinstance(data, dict) else {}


def send_whatsapp(to: str, text: str) -> str | None:
    data = _post(
        "WhatsApp", f"https://graph.facebook.com/{settings.meta_version}/{settings.whatsapp_id}/messages",
        headers={"Authorization": f"Bearer {settings.whatsapp_token}"},
        json={"messaging_product": "whatsapp", "recipient_type": "individual", "to": re.sub(r"\D", "", to), "type": "text", "text": {"preview_url": False, "body": text[:4096]}},
    )
    return next((m.get("id") for m in data.get("messages") or []), None)


def send_instagram(to: str, text: str) -> str | None:
    data = _post(
        "Instagram", f"https://graph.instagram.com/{settings.meta_version}/{settings.instagram_id}/messages",
        headers={"Authorization": f"Bearer {settings.instagram_token}"}, json={"recipient": {"id": to}, "message": {"text": text}},
    )
    return data.get("message_id")


SEND = {"whatsapp": send_whatsapp, "instagram": send_instagram}


def meta_signed(raw: bytes, header: str, secret: str) -> bool:
    if not secret or not header.startswith("sha256="):
        return False
    return hmac.compare_digest(hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest().encode(), header[7:].encode())


@dataclass
class Chat:
    channel: str
    sender: str
    name: str
    text: str
    id: str


KINDS = {"image": "a photo", "video": "a video", "audio": "a voice message", "document": "a document", "location": "a location", "sticker": "a sticker", "contacts": "a contact"}


def _list(x) -> list[dict]:
    return [i for i in x if isinstance(i, dict)] if isinstance(x, list) else []


def read_meta(body: dict) -> tuple[list[Chat], list[tuple[str, str]]]:
    """(new messages, [(id, why)] of messages that were not delivered)."""
    chats, failed = [], []
    for entry in _list(body.get("entry")):
        if body.get("object") == "whatsapp_business_account":
            for change in _list(entry.get("changes")):
                v = change.get("value") if isinstance(change.get("value"), dict) else {}
                if (v.get("metadata") or {}).get("phone_number_id") != settings.whatsapp_id:
                    continue
                names = {c.get("wa_id") or c.get("user_id"): (c.get("profile") or {}).get("name") for c in _list(v.get("contacts"))}
                for m in _list(v.get("messages")):
                    who, kind = m.get("from") or m.get("from_user_id"), m.get("type")
                    if not who or not m.get("id") or kind in ("reaction", "system"):
                        continue
                    text = (m.get("text") or {}).get("body") if kind == "text" else (m.get("button") or {}).get("text") if kind == "button" else None
                    chats.append(Chat("whatsapp", str(who), names.get(who) or str(who), text or f"Sent {KINDS.get(kind, 'something')}. Open WhatsApp to see it.", str(m["id"])))
                for s in _list(v.get("statuses")):
                    if s.get("status") == "failed" and s.get("id"):
                        problem = next(iter(_list(s.get("errors"))), {})
                        failed.append((str(s["id"]), str(problem.get("title") or f"code {problem.get('code')}")[:200]))
        elif body.get("object") == "instagram":
            for e in _list(entry.get("messaging")):
                m, who = e.get("message") or {}, (e.get("sender") or {}).get("id")
                if not who or str(who) == settings.instagram_id or not m.get("mid") or m.get("is_echo") or m.get("is_deleted"):
                    continue
                chats.append(Chat("instagram", str(who), "Instagram user", m.get("text") or "Sent a photo or a file. Open Instagram to see it.", str(m["mid"])))
    return chats, failed


# ---------- Plivo ----------

def phone(text: str) -> str:
    """An Indian or international number, only digits: "098160 00000" becomes "919816000000"."""
    d = re.sub(r"\D", "", text)
    if text.strip().startswith("+"):
        return d
    d = d.lstrip("0")
    return f"91{d}" if len(d) == 10 else d


def start_call(call_id: str) -> str | None:
    """Plivo rings the team's phone first. When somebody answers, it asks us who to connect."""
    data = _post(
        "Plivo", f"https://api.plivo.com/v1/Account/{settings.plivo_id}/Call/", auth=(settings.plivo_id, settings.plivo_token),
        json={
            "from": phone(settings.plivo_number), "to": phone(settings.team_phone), "answer_method": "POST", "hangup_method": "POST", "ring_timeout": 40,
            "answer_url": f"{settings.public_url}/hooks/plivo/connect/{call_id}", "hangup_url": f"{settings.public_url}/hooks/plivo/ended/{call_id}",
        },
    )
    return data.get("request_uuid")


def plivo_signed(path: str, params: dict[str, str], headers) -> bool:
    """Plivo's signature V3 for a POST: address, the sorted values, and a one-time word."""
    nonce, given = headers.get("X-Plivo-Signature-V3-Nonce", ""), headers.get("X-Plivo-Signature-V3", "")
    if not settings.plivo_token or not nonce or not given:
        return False
    u = urlsplit(settings.public_url + path)
    base = f"{u.scheme}://{u.netloc}{unquote(u.path)}"
    if params:
        base += "." + "".join(k + params[k] for k in sorted(params))
    right = base64.b64encode(hmac.new(settings.plivo_token.encode(), f"{base}.{nonce}".encode(), hashlib.sha256).digest())
    return any(hmac.compare_digest(right, g.strip().encode()) for g in given.split(","))


def dial(number: str, done: str) -> str:
    return (
        f'<?xml version="1.0" encoding="UTF-8"?><Response><Dial callerId="{escape(phone(settings.plivo_number))}" timeout="40" method="POST" redirect="false" '
        f'action="{escape(settings.public_url + done)}"><Number>{escape(phone(number))}</Number></Dial></Response>'
    )


def say(text: str) -> str:
    return f'<?xml version="1.0" encoding="UTF-8"?><Response><Speak>{escape(text)}</Speak></Response>'
