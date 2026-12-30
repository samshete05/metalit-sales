"""Step 4. Turn page text into facts. Each fact carries its page address and exact sentence.

Emails, phones and dates are always read by code. A language model may add more
facts (see llm.py), but verify.py checks every one of them against the page.
"""
import re
from dataclasses import dataclass
from datetime import date

import phonenumbers

from .crawl import EMAIL, Page, contact_key, contacts_in

LABELS = {
    "hotel": {
        "outdoor_space": "Outdoor space", "fire_dining": "Bonfire or outdoor dining", "open_space": "Lawn, terrace, rooftop or garden",
        "luxury": "Luxury property", "buying_signal": "New or renovating", "weddings": "Hosts weddings",
    },
    "event": {
        "start_date": "Start date", "end_date": "End date", "venue": "Venue", "cost": "Stall cost",
        "deadline": "Booking deadline", "audience_fit": "Audience fit", "buyers": "Buyers expected",
    },
    "magazine": {"reader_fit": "Reader fit", "issue_date": "Issue date", "cost": "Advertising cost"},
}
# What the language model is told about each fact.
MEANING = {
    "outdoor_space": "true if the property has a garden, lawn, terrace, courtyard or bonfire area",
    "fire_dining": "true if it offers a bonfire, a fire pit or outdoor dining",
    "open_space": "true if it has a lawn, terrace, rooftop, garden or courtyard",
    "weddings": "true if it hosts weddings",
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
    belongs: str | None = None  # "hotel" or "group", see belongs.py


YES_WORDS = {
    "outdoor_space": r"garden|lawns?|terrace|roof ?top|bonfire|camp ?fire|outdoor (?:seating|dining)|al ?fresco|courtyard|patio|fire ?pit",
    "fire_dining": r"bonfire|camp ?fire|fire ?pit|(?:outdoor|open[- ]air|roof ?top|garden|terrace|al ?fresco) (?:dining|restaurant|barbecue|bbq)|al ?fresco|(?:dine|dining|dinner) (?:outdoors|under the stars)",
    "open_space": r"gardens?\b|lawns?\b|terrace|roof ?top|courtyard",
    "weddings": r"weddings?\b(?! boats?)",
    "luxury": r"luxury|luxurious|boutique|five[- ]star|5[- ]star|heritage (?:hotel|property)",
    "buying_signal": r"opening soon|newly opened|now open|under renovation|(?:newly|recently) (?:renovated|refurbished|built|launched)|being renovated|(?:under|undergoing|planned|upcoming) expansion|new wing",
    "audience_fit": r"hospitality|hoteliers?|hotels|architects?|interior|home decor|landscap|outdoor living",
    "buyers": r"buyers?|trade visitors|hoteliers|procurement|b2b",
    "reader_fit": r"hospitality|hoteliers?|luxury|architects?|architecture|interiors?|home decor",
}
# A park or a sight near the hotel is not the hotel's own garden.
SIGHTS = re.compile(
    r"\b(?:(?:botanical|public|tulip|floating|mughal|shalimar|nishat|eden|besant|lalbagh|hanging|rock|zoological|wyndham)\s+)+gardens?\b"
    r"|\b(?:near|opp(?:osite)?|close to|next to|beside)\b\.?(?:\s+(?!(?:our|a|its)\b)[\w']+){0,3}?\s+gardens?\b", re.I)
NEARBY = re.compile(r"\bkms?\b|\d\s?kms?\b|\bminutes?\b|nearby|\battractions\b|sightseeing|short (?:distance|walk|drive)", re.I)
OWN = re.compile(r"\bour (?:\w+ ){0,2}(?:gardens?|lawns?|terrace|roof ?top|courtyard)|landscaped|manicured|\bprivate (?:gardens?|lawns?|terrace)|\bacres?\b", re.I)
NEGATIVE = re.compile(r"\b(no|not|without|never|don't|isn't|prohibited|missing|unavailable)\b", re.I)
VENUE = re.compile(
    r"((?:[A-Z][\w&.']*\s+){0,5}(?:Exhibition Cent(?:re|er)|Convention Cent(?:re|er)|Expo (?:Mart|Cent(?:re|er))|Trade Cent(?:re|er)|Mandapam|Maidan|Grounds))"
)
MONEY = re.compile(r"(?:₹|\bRs\.?|\bINR)\s?[\d,]+(?:\.\d+)?(?:\s?(?:lakh|lakhs|crore))?(?:\s?(?:/-|per [\w. ]{2,12}|/\s?sq\.?\s?\w+))?", re.I)
ROLES = [
    (r"^gm|general.?manager", "General manager"), (r"^(owner|founder|proprietor)", "Owner"), (r"purchase|procure", "Purchase"), (r"advert|media", "Advertising"),
    (r"exhibit|stall|space", "Exhibitor desk"), (r"sales|market|event", "Sales"), (r"reserv|book|stay", "Reservations"),
]
IGNORED_EMAILS = re.compile(
    r"\.(png|jpe?g|gif|webp|svg)$|^(noreply|no-reply|donotreply|careers?|jobs?|hr|recruitment|privacy|dpo|webmaster|accessibility|grievances?)@"
    r"|@(sentry|example\.|(?:mysite|yoursite|yourdomain|domain|yourwebsite|website|email|company)\.)", re.I)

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


def own_outdoors(line: str, words: str, name: str) -> bool:
    """Is this line about the hotel's own garden or terrace? A park in the area, or "Garden" in the hotel's name, is not."""
    rest = SIGHTS.sub(" ", line)
    if short := re.sub(r"^(?:the|hotel)\s+", "", re.split(r"\s*[|–—]\s*|\s+-\s+", name)[0].strip(), flags=re.I):
        rest = re.sub(re.escape(short), " ", rest, flags=re.I)
    return bool(re.search(rf"\b(?:{words})", rest, re.I)) and (not NEARBY.search(line) or bool(OWN.search(rest)))


def by_rules(kind: str, pages: list[Page], name: str = "") -> list[Found]:
    found: dict[str, Found] = {}

    def add(key: str, value, sentence: str, page: Page) -> None:
        if key in LABELS[kind] and key not in found:
            found[key] = Found(key, value, sentence, page.url)

    today = date.today()
    ranges = []
    for page, line in lines(pages):
        for key, words in YES_WORDS.items():
            if key in LABELS[kind] and re.search(rf"\b(?:{words})", line, re.I) and not NEGATIVE.search(line) and (key not in ("outdoor_space", "open_space") or own_outdoors(line, words, name)):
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


SPOKEN = [
    (r"\bgeneral manager\b|\bG\.?M\b", "General manager"), (r"\b(?:co-?)?(?:owner|founder|proprietor)\b", "Owner"),
    (r"\b(?:purchas(?:e|es|ing)|procurement)\b", "Purchase"), (r"\bsales\b", "Sales"),
]
# Who to write to first. Hotels follow Metalit's own order.
FIRST = {
    "hotel": ["General manager", "Owner", "Purchase", "Sales", "General contact", "Reservations", "Advertising", "Exhibitor desk", "Phone"],
    "other": ["Purchase", "General manager", "Advertising", "Exhibitor desk", "Sales", "General contact", "Reservations", "Owner", "Phone"],
}
PERSON = re.compile(r"\b((?:Mr|Mrs|Ms|Dr)\.? [A-Z][a-z]+(?: [A-Z][a-z]+){0,2})\b")


def spoken_role(text: str) -> str | None:
    """A role written in words, such as "Sales: ...". Long lines talk about other things as well."""
    if len(text) > 160 or re.search(r"\b(assistant|asst|deputy)\b", text, re.I):
        return None
    return next((role for words, role in SPOKEN if re.search(words, text, re.I)), None)


def role_place(role: str, kind: str) -> int:
    order = FIRST.get(kind, FIRST["other"])
    known = role if role in order else spoken_role(role)
    return order.index(known) if known else len(order) - 1


def line_of(text: str, value: str) -> str | None:
    """The exact line of the page that shows this email or phone number."""
    digits = re.sub(r"\D", "", value)[-10:]
    for line in text.split("\n"):
        for part in re.split(r"(?<=[.!?])\s+(?=[A-Z])", line) if len(line) > 300 else [line]:
            if value.lower() in part.lower() if "@" in value else digits in re.sub(r"\D", "", part):
                return part[:400]
    return None


def role_of(email: str) -> str:
    local = email.split("@")[0].lower()
    return next((role for words, role in ROLES if re.search(words, local)), "General contact")


FAKE_PHONE = re.compile(r"1234567|2345678|9876543210|(\d)\1{6}")
TITLE = r"(?:General Manager|Owner|(?:Co-?)?Founder|Proprietor|(?:Purchase|Procurement) (?:Manager|Head)|Head of (?:Purchase|Procurement)|Director of Sales(?: (?:&|and) Marketing)?|Sales Manager)"
FULL_NAME = r"(?:(?:Mr|Mrs|Ms|Dr)\.? )?[A-Z][a-z]+(?: [A-Z]\.?)?(?: [A-Z][a-z]+){1,2}"
NOT_NAMES = re.compile(
    r"\b(our|team|hotels?|resorts?|manager|contact|about|read|more|view|book|now|sales|general|director|rooms?|guests?|new|best|the|and|leadership|management|"
    r"message|meet|award|us|from|great|stay|department|office|desk|spa|villas?|palace|inn|india|group|founder|owner|purchase|marketing|events?|weddings?)\b", re.I,
)


def flat_name(name: str) -> str:
    return re.sub(r"^(mr|mrs|ms|dr)\.? ", "", name.lower())


def titled(page: Page) -> list[Person]:
    """People shown with their job, such as "Asha Rao" above "General Manager". Another company's manager is not taken."""
    out = []
    rows = page.text.split("\n")
    name = lambda t: bool(re.fullmatch(FULL_NAME, t)) and not NOT_NAMES.search(t)  # noqa: E731

    def add(who: str, title: str, proof: str) -> None:
        if name(who):
            out.append(Person(None, None, spoken_role(title) or title, page.url, who, proof))

    for i, row in enumerate(rows):
        if m := re.fullmatch(rf"({FULL_NAME})\s*[-–—,:|(]+\s*({TITLE})\)?", row):
            add(m[1], m[2], row)
        elif m := re.fullmatch(rf"({TITLE})\s*[-–—:|]+\s*({FULL_NAME})", row):
            add(m[2], m[1], row)
        elif re.fullmatch(TITLE, row):
            above, below = (rows[i - 1] if i else ""), (rows[i + 1] if i + 1 < len(rows) else "")
            if name(above) and not name(below):  # with a name on both sides, nobody can say whose job it is
                add(above, row, f"{above} {row}")
    return out


def people(pages: list[Page], kind: str = "hotel", limit: int | None = 6) -> list[Person]:
    """Emails and phone numbers shown on the website. Nothing is guessed."""
    out: list[Person] = []
    emails: set[str] = set()
    phones: set[str] = set()

    def phone_for(page: Page, email: str, line: str, free: list[tuple[str, str]]) -> tuple[str, str] | None:
        """A number belongs to an email only when they stand together and no other email is in between."""
        if same := next((p for p in free if p[1] == line), None):
            return same
        for area in page.cards.get(email, []):
            for text in area:
                keys = contacts_in(text)
                if sum("@" in k for k in keys) > 1:
                    break
                if near := next((p for k in keys for p in free if contact_key(p[0]) == k and not any(about(p[1]))), None):
                    return near
        everyone = contacts_in(page.text)
        return free[0] if len(free) == 1 and len(set(everyone)) == 2 and not any(about(free[0][1])) else None

    def about(line: str) -> tuple[str | None, str | None]:
        """The role and the name written on the same line, only when the line is about one contact."""
        if len(EMAIL.findall(line)) > 1:
            return None, None
        names = PERSON.findall(line)
        return spoken_role(line), names[0] if len(names) == 1 else None

    for page in pages:
        on_page: list[tuple[str, str]] = []
        for m in phonenumbers.PhoneNumberMatcher(page.text, "IN"):
            n = phonenumbers.format_number(m.number, phonenumbers.PhoneNumberFormat.INTERNATIONAL)
            if n not in phones and not FAKE_PHONE.search(re.sub(r"\D", "", n)) and not re.search(r"\bfax\b[^\d+]{0,12}$", page.text[max(0, m.start - 20):m.start], re.I):
                phones.add(n)
                on_page.append((n, line_of(page.text, n) or ""))
        for e in EMAIL.findall(page.text):
            e = e.lower().rstrip(".")
            if e not in emails and not IGNORED_EMAILS.search(e):
                emails.add(e)
                line = line_of(page.text, e) or ""
                role, name = about(line)
                phone = phone_for(page, e, line, on_page)
                if phone:
                    on_page.remove(phone)
                out.append(Person(e, phone[0] if phone else None, role or role_of(e), page.url, name, line))
        for n, line in on_page:
            role, name = about(line)
            out.append(Person(None, n, role or "Phone", page.url, name, line))
        for person in titled(page) if kind == "hotel" else []:
            first_names = [w for w in person.name.lower().split() if len(w) > 3]
            match = next((p for p in out if p.url == page.url and p.email and not p.name and any(w in p.email.split("@")[0] for w in first_names)), None)
            if match:
                match.name, match.role, match.sentence = person.name, person.role, person.sentence
            elif not any(p.name and flat_name(p.name) == flat_name(person.name) for p in out):
                out.append(person)
    return sorted(out, key=lambda p: role_place(p.role, kind))[:limit]
