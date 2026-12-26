"""Step 4. Turn page text into facts. Each fact carries its page address and exact sentence.

Emails, phones and dates are always read by code. A language model may add more
facts (see llm.py), but verify.py checks every one of them against the page.
"""
import re
from dataclasses import dataclass
from datetime import date

import phonenumbers

from .crawl import Page

LABELS = {
    "hotel": {"outdoor_space": "Outdoor space", "luxury": "Luxury property", "buying_signal": "Buying signal"},
    "event": {
        "start_date": "Start date", "end_date": "End date", "venue": "Venue", "cost": "Stall cost",
        "deadline": "Booking deadline", "audience_fit": "Audience fit", "buyers": "Buyers expected",
    },
    "magazine": {"reader_fit": "Reader fit", "issue_date": "Issue date", "cost": "Advertising cost"},
}
# What the language model is told about each fact.
MEANING = {
    "outdoor_space": "true if the property has a garden, lawn, terrace, courtyard or bonfire area",
    "luxury": "true if the property is luxury, boutique, heritage or five star",
    "buying_signal": "true if it is newly opened, opening soon, expanding or being renovated",
    "start_date": "first day of the next edition, as YYYY-MM-DD", "end_date": "last day, as YYYY-MM-DD",
    "venue": "name of the venue", "cost": "price of a stall or an advertisement, copied as written",
    "deadline": "last day to book a stall, as YYYY-MM-DD",
    "audience_fit": "true if visitors work in hotels, hospitality, architecture, interiors, home decor or landscaping",
    "buyers": "true if trade buyers or hoteliers attend",
    "reader_fit": "true if it is a magazine read by hoteliers, designers or luxury home owners",
    "issue_date": "month and year of the newest or next issue, copied as written",
}


@dataclass
class Found:
    key: str
    value: str | bool
    sentence: str
    url: str


@dataclass
class Person:
    email: str | None
    phone: str | None
    role: str
    url: str
    name: str | None = None
    sentence: str | None = None


YES_WORDS = {
    "outdoor_space": r"garden|lawns?|terrace|bonfire|outdoor seating|al ?fresco|courtyard|patio|fire ?pit",
    "luxury": r"luxury|luxurious|boutique|five[- ]star|5[- ]star|heritage (?:hotel|property)",
    "buying_signal": r"opening soon|newly opened|now open|under renovation|newly renovated|being renovated|expansion|new wing",
    "audience_fit": r"hospitality|hoteliers?|hotels|architects?|interior|home decor|landscap|outdoor living",
    "buyers": r"buyers?|trade visitors|hoteliers|procurement|b2b",
    "reader_fit": r"hospitality|hoteliers?|luxury|architects?|architecture|interiors?|home decor",
}
NEGATIVE = re.compile(r"\b(no|not|without|never|don't|isn't|prohibited)\b", re.I)
VENUE = re.compile(
    r"((?:[A-Z][\w&.']*\s+){0,5}(?:Exhibition Cent(?:re|er)|Convention Cent(?:re|er)|Expo (?:Mart|Cent(?:re|er))|Trade Cent(?:re|er)|Mandapam|Maidan|Grounds))"
)
MONEY = re.compile(r"(?:₹|\bRs\.?|\bINR)\s?[\d,]+(?:\.\d+)?(?:\s?(?:lakh|lakhs|crore))?(?:\s?(?:/-|per [\w. ]{2,12}|/\s?sq\.?\s?\w+))?", re.I)
EMAIL = re.compile(r"[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")
ROLES = [
    (r"purchase|procure", "Purchase"), (r"^gm|general.?manager", "General manager"), (r"advert|media", "Advertising"),
    (r"exhibit|stall|space", "Exhibitor desk"), (r"sales|market|event", "Sales"), (r"reserv|book|stay", "Reservations"),
]
IGNORED_EMAILS = re.compile(r"\.(png|jpe?g|gif|webp|svg)$|^(noreply|no-reply|donotreply)@|@(sentry|example\.)", re.I)

MONTHS = {m: i + 1 for i, m in enumerate("jan feb mar apr may jun jul aug sep oct nov dec".split())}
_M = r"(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?"
_D = r"(\d{1,2})(?:st|nd|rd|th)?"
_TO = r"\s*(?:-|–|—|to|and|&)\s*"
DATES = [
    (re.compile(rf"\b{_D}\s*{_M},?\s*(?:\d{{4}})?{_TO}{_D}\s*{_M},?\s*(\d{{4}})", re.I), lambda g: (g[0], g[1], g[2], g[3], g[4])),
    (re.compile(rf"\b{_D}{_TO}{_D}\s*{_M},?\s*(\d{{4}})", re.I), lambda g: (g[0], g[2], g[1], g[2], g[3])),
    (re.compile(rf"\b{_M}\s*{_D}{_TO}{_D},?\s*(\d{{4}})", re.I), lambda g: (g[1], g[0], g[2], g[0], g[3])),
    (re.compile(rf"\b{_D}\s*{_M},?\s*(\d{{4}})", re.I), lambda g: (g[0], g[1], g[0], g[1], g[2])),
    (re.compile(rf"\b{_M}\s*{_D},?\s+(\d{{4}})", re.I), lambda g: (g[1], g[0], g[1], g[0], g[2])),
]


def dates_in(text: str) -> tuple[date, date] | None:
    """The first date, or range of dates, in a sentence."""
    for pattern, order in DATES:
        m = pattern.search(text)
        if not m:
            continue
        d1, m1, d2, m2, y = order(m.groups())
        try:
            end = date(int(y), MONTHS[m2[:3].lower()], int(d2))
            start = date(int(y), MONTHS[m1[:3].lower()], int(d1))
        except ValueError:
            continue
        if start > end:  # for example 28 December to 2 January
            start = start.replace(year=start.year - 1)
        return start, end
    return None


def lines(pages: list[Page]):
    for p in pages:
        for line in p.text.split("\n"):
            # A very long line is cut at sentence ends, so the proof stays readable.
            for part in re.split(r"(?<=[.!?])\s+(?=[A-Z])", line) if len(line) > 300 else [line]:
                if 3 < len(part) <= 400:
                    yield p, part


def by_rules(kind: str, pages: list[Page]) -> list[Found]:
    found: dict[str, Found] = {}

    def add(key: str, value, sentence: str, page: Page) -> None:
        if key in LABELS[kind] and key not in found:
            found[key] = Found(key, value, sentence, page.url)

    today = date.today()
    ranges = []
    for page, line in lines(pages):
        for key, words in YES_WORDS.items():
            if key in LABELS[kind] and re.search(rf"\b(?:{words})", line, re.I) and not NEGATIVE.search(line):
                add(key, True, line, page)
        money = MONEY.search(line)
        if money and re.search(r"stall|booth|space|sq|exhibit|advert|page|cover", line, re.I):
            add("cost", money.group().strip(), line, page)
        if kind == "event":
            if v := VENUE.search(line):
                add("venue", v.group(1).strip(), line, page)
            if when := dates_in(line):
                if re.search(r"deadline|last date|early bird|book before|closes", line, re.I):
                    add("deadline", when[1].isoformat(), line, page)
                else:
                    ranges.append((*when, line, page))
        if kind == "magazine" and re.search(r"\bissue\b", line, re.I):
            if m := re.search(rf"\b{_M}\s*(\d{{4}})", line, re.I):
                add("issue_date", m.group(), line, page)
    if ranges:
        # Prefer the next edition. If all are over, show the newest one so the user sees why it failed.
        ahead = [r for r in ranges if r[1] >= today]
        start, end, line, page = min(ahead, key=lambda r: r[0]) if ahead else max(ranges, key=lambda r: r[0])
        add("start_date", start.isoformat(), line, page)
        add("end_date", end.isoformat(), line, page)
    return list(found.values())


def role_of(email: str) -> str:
    local = email.split("@")[0].lower()
    return next((role for words, role in ROLES if re.search(words, local)), "General contact")


def people(pages: list[Page]) -> list[Person]:
    """Emails and phone numbers shown on the website. Nothing is guessed."""
    out: list[Person] = []
    emails: set[str] = set()
    phones: set[str] = set()
    for page in pages:
        on_page = []
        for m in phonenumbers.PhoneNumberMatcher(page.text, "IN"):
            n = phonenumbers.format_number(m.number, phonenumbers.PhoneNumberFormat.INTERNATIONAL)
            if n not in phones:
                phones.add(n)
                on_page.append(n)
        for e in EMAIL.findall(page.text):
            e = e.lower().rstrip(".")
            if e not in emails and not IGNORED_EMAILS.search(e):
                emails.add(e)
                out.append(Person(e, on_page.pop(0) if on_page else None, role_of(e), page.url))
        out += [Person(None, n, "Phone", page.url) for n in on_page]
    first = ["Purchase", "General manager", "Advertising", "Exhibitor desk", "Sales", "General contact", "Reservations", "Phone"]
    return sorted(out, key=lambda p: first.index(p.role))[:6]
