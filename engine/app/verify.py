"""Step 5. Check every fact with code. A failed check never becomes a confirmed fact."""
import asyncio
import re
from datetime import date
from urllib.parse import urlsplit

import dns.exception
import dns.resolver
import phonenumbers

from .crawl import Page
from .extract import LABELS, Found, Person, dates_in, line_of, role_place
from .models import Contact, Fact
from .understand import destination

GENERIC = {
    "hotel", "hotels", "resort", "resorts", "the", "and", "by", "spa", "a", "of", "at", "in", "villa", "villas", "inn", "luxury",
    "boutique", "india", "best", "stay",
}


def flat(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip().casefold()


def on_page(sentence: str | None, url: str, pages: list[Page]) -> bool:
    s = flat(sentence or "")
    return len(s) > 3 and any(p.url == url and s in flat(p.text) for p in pages)


def special_words(name: str, city: str | None) -> set[str]:
    words = set(re.findall(r"\w+", name.casefold()))
    return words - GENERIC - set(re.findall(r"\w+", (city or "").casefold())) or words


def own_name(given: str, pages: list[Page], city: str | None = None) -> str:
    """The name as the property's own website writes it. Google's text itself must not be stored."""
    first = pages[0]
    words = r"\s+".join(re.escape(w) for w in given.split())
    for text in (first.site_name, first.title, *(p.text for p in pages)):
        if words and (m := re.search(rf"(?<!\w){words}(?!\w)", text, re.I)):
            return re.sub(r"\s+", " ", m.group())
    parts = [x.strip() for x in (first.site_name, *re.split(r"\s*[|–—:·•]\s*|\s+-\s+", first.title)) if x.strip()]
    special = special_words(given, city)

    def shared(part: str) -> float:
        return len(special & set(re.findall(r"\w+", part.casefold()))) / (len(special) or 1)

    best = max(parts, key=lambda x: (shared(x), -len(x)), default="")
    # A title such as "Home" says nothing about the property, so the website address is used instead.
    return best if best and shared(best) else (urlsplit(first.url).hostname or "").removeprefix("www.")


def name_matches(name: str, pages: list[Page], city: str | None = None) -> bool:
    """Most of the distinctive words of the name must be on the website."""
    special = special_words(name, city)
    text = set(re.findall(r"\w+", flat(" ".join(f"{p.title} {p.text}" for p in pages))))
    return bool(special) and len(special & text) / len(special) >= 0.6


def city_matches(city: str | None, pages: list[Page]) -> bool:
    if not city:
        return True
    d = destination(city)
    text = flat(" ".join(f"{p.title} {p.text}" for p in pages))
    return any(re.search(rf"\b{re.escape(n.casefold())}\b", text) for n in [city, *(d["aliases"] if d else [])])


def _mail_domain(name: str) -> bool | None:
    """True: can receive mail. False: cannot. None: could not check now."""
    try:
        records = dns.resolver.resolve(name, "MX", lifetime=5)
        return any(str(r.exchange) != "." for r in records)
    except (dns.resolver.NXDOMAIN, dns.resolver.NoAnswer):
        return False
    except dns.exception.DNSException:
        return None


async def mail_domain_ok(email: str) -> bool | None:
    return await asyncio.to_thread(_mail_domain, email.split("@")[1])


def phone_ok(phone: str) -> bool:
    try:
        return phonenumbers.is_valid_number(phonenumbers.parse(phone, "IN"))
    except phonenumbers.NumberParseException:
        return False


def check_fact(kind: str, f: Found, pages: list[Page], today: date | None = None) -> Fact:
    today = today or date.today()
    problem = None
    if not on_page(f.sentence, f.url, pages):
        problem = "The sentence was not found on the page"
    elif f.key in ("start_date", "end_date", "deadline"):
        when = dates_in(f.sentence)
        try:
            day = date.fromisoformat(str(f.value))
            if not when or day not in when:
                problem = "The date does not match the sentence"
            elif day < today:
                problem = "This date has passed"
        except ValueError:
            problem = "The date could not be read"
    elif isinstance(f.value, str) and flat(f.value) not in flat(f.sentence):
        problem = "The value is not in the sentence"
    return Fact(
        key=f.key, label=LABELS[kind][f.key], value=f.value, source_url=f.url, source_sentence=f.sentence,
        status="doubtful" if problem else "confirmed", problem=problem,
    )


def check_facts(kind: str, found: list[Found], pages: list[Page]) -> list[Fact]:
    """One fact for each key. A confirmed fact wins over a doubtful one."""
    best: dict[str, Fact] = {}
    for f in found:
        fact = check_fact(kind, f, pages)
        if f.key not in best or (best[f.key].status == "doubtful" and fact.status == "confirmed"):
            best[f.key] = fact
    return [best.get(k) or Fact(key=k, label=label) for k, label in LABELS[kind].items()]


def _digits(text: str) -> str:
    return re.sub(r"\D", "", text)


async def check_people(folk: list[Person], pages: list[Page], right_place: bool, record_id: str, kind: str = "hotel") -> list[Contact]:
    out: dict[str, Contact] = {}
    text = {p.url: p for p in pages}
    for p in folk:
        page = text.get(p.url)
        shown = flat(page.text) if page else ""
        # Drop anything that is not really on the page, such as an invented name or number.
        email = p.email.lower() if p.email and p.email.lower() in shown else None
        phone = p.phone if p.phone and phone_ok(p.phone) and _digits(p.phone)[-10:] in _digits(shown) else None
        name = p.name if p.name and on_page(p.sentence, p.url, pages) and flat(p.name) in flat(p.sentence or "") else None
        if not (email or phone or name):
            continue
        mail = await mail_domain_ok(email) if email else None
        if not right_place or mail is False or not (email or phone):
            status = "unverified"
        elif email and mail is None:
            status = "likely"
        else:
            status = "verified"
        # The exact lines that show the name, the email and the number, each once.
        proof = [p.sentence if name else None, line_of(page.text, email) if email else None, line_of(page.text, phone) if phone else None]
        proof = list(dict.fromkeys(x for x in proof if x))
        key = email or phone or name
        old = out.get(key)
        if old:  # the same email found twice: keep the richer details
            old.name, old.phone = old.name or name, old.phone or phone
            if name:
                old.role = p.role
            old.belongs_to = old.belongs_to or p.belongs
            if old.source_url == p.url:
                old.source_sentences = list(dict.fromkeys([*old.source_sentences, *proof]))
            continue
        out[key] = Contact(
            id=f"{record_id}-c{len(out) + 1}", name=name, role=p.role, email=email, phone=phone, status=status, belongs_to=p.belongs, source_url=p.url, source_sentences=proof,
        )
    # Somebody who can be reached comes first, then Metalit's order of roles.
    ranked = sorted(out.values(), key=lambda c: (c.belongs_to == "group", not (c.email or c.phone), role_place(c.role, kind), c.status != "verified"))
    for i, c in enumerate(ranked, 1):
        c.id = f"{record_id}-c{i}"
    return ranked
