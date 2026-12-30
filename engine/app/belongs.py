"""Which hotel does a contact belong to?

Hotel groups show the contacts of all their hotels on one page. A contact is kept only when the
page itself says it is for this hotel. A contact of the whole group is kept, but marked. A contact
of another hotel is dropped. When the page does not say, it never counts as this hotel's contact.
"""
import re
from dataclasses import dataclass, field
from urllib.parse import urlsplit

from .crawl import Page, contact_key
from .extract import Person
from .understand import DESTINATIONS
from .verify import special_words

# Other cities with many hotels: names | short forms that hotels use inside email addresses.
_MORE = """
new delhi, delhi, gurgaon, gurugram, noida, aerocity, dwarka | del ncr
mumbai, bombay, navi mumbai, thane | mum bom
bengaluru, bangalore | blr bang ben
chennai, madras | chn maa che
kolkata, calcutta | kol ccu cal
hyderabad, secunderabad | hyd
ahmedabad, gandhinagar | ahmd ahmed amd
kochi, cochin, ernakulam | cok coc
puducherry, pondicherry, pondy | pdy pondi
goa, panaji, panjim, calangute, candolim | goi
pune | pnq
jaipur | jpr jai
udaipur | udr
lucknow | lko
ooty, udhagamandalam |
srinagar | sxr
visakhapatnam, vizag | vtz
thiruvananthapuram, trivandrum | trv tvm
bhubaneswar | bbsr
amritsar | atq
chandigarh, mohali, panchkula, zirakpur | chd
indore | idr
shimla, simla | shm
kasauli | ; bhopal | ; nagpur | ; nashik | ; surat | ; vadodara, baroda | ; rajkot | ; madurai | ; coimbatore | cbe ; mysuru, mysore |
mangaluru, mangalore | ; kozhikode, calicut | ; thrissur | ; alappuzha, alleppey | ; kumarakom | ; kovalam | ; varkala | ; thekkady | ; bekal | ; yercaud |
mahabalipuram, mamallapuram | ; tirupati | ; vijayawada | ; warangal | ; hampi | ; hubli | ; aurangabad | ; shirdi | ; alibaug | ; daman | ; diu | ; dwarka gujarat |
bikaner | ; ranthambore, sawai madhopur | ; kumbhalgarh | ; alwar | ; neemrana | ; ajmer | ; kota | ; varanasi | ; kanpur | ; ayodhya | ; mathura | ; vrindavan |
haridwar | ; dehradun | ; corbett, ramnagar | ; jammu | ; katra | ; ludhiana | ; jalandhar | ; patiala | ; patna | ; bodh gaya | ; ranchi | ; jamshedpur | ; raipur | ;
siliguri | ; guwahati | ; kohima | ; dimapur | ; cherrapunji | ; puri | ; digha | ; mandarmani | ; durgapur | ; motera | ; becharaji |
kathmandu | ; dubai | ; colombo | ; london |
"""


def _build() -> tuple[dict[str, str], dict[str, str]]:
    names: dict[str, str] = {}
    codes: dict[str, str] = {}
    for row in re.split(r"[;\n]", _MORE):
        words, _, short = row.partition("|")
        full = [w.strip() for w in words.split(",") if w.strip()]
        for w in full:
            names[w] = full[0]
        for w in short.split():
            codes[w] = full[0]
    for d in DESTINATIONS:
        words = [d["city"].lower(), *d["aliases"]]
        city = next((names[w] for w in words if w in names), words[0])
        for w in words:
            names.setdefault(w, city)
    return names, codes


NAMES, CODES = _build()
_NAMES = re.compile(r"\b(" + "|".join(sorted(map(re.escape, NAMES), key=len, reverse=True)) + r")\b", re.I)
_ROLE = (
    r"sales|mktg|marketing|reservations?|reserve|resvn?|resv?|info|contact|stay|book(?:ings?)?|fom?|gm|dgm|agm|dm|frontdesk|front|desk|manager|mgr|"
    r"banquets?|bqt|events?|rso|ads|dos|office|enquiry|enquiries|purchase|accounts|direct|hotel|cs"
)
# Inboxes of the company, not of one hotel.
COMPANY = re.compile(r"^(cs|ho|crs|rso|dos|investors?|investor.?relations|corporate|secretarial|central.*|compliance|media|press)([._-]|$)", re.I)
BARE = re.compile(rf"(?:{_ROLE})+", re.I)
FREE_MAIL = re.compile(r"@(gmail|yahoo|hotmail|outlook|rediffmail|live|icloud|ymail)\.", re.I)


def places_in(text: str) -> set[str]:
    return {NAMES[m.lower()] for m in _NAMES.findall(text)}


def place_in_email(email: str, site: str) -> str | None:
    """The city written in an address, such as mumsales@ or resvpondy@."""
    local, domain = email.lower().split("@")
    # The hotel's own domain says nothing new. Another domain may name a sister hotel.
    for text in [local] if domain == site else [local, domain.split(".")[0]]:
        if long := next((NAMES[n] for n in sorted(NAMES, key=len, reverse=True) if len(n) >= 5 and n.replace(" ", "") in text), None):
            return long
    words = [w for w in re.split(r"[^a-z]+", local) if w]
    rest = [re.sub(rf"^(?:{_ROLE})+|(?:{_ROLE})+$", "", w) for w in words]
    for w, r in zip(words, rest):
        if r in NAMES:
            return NAMES[r]
        # A short form counts only next to a word such as "sales", because it can also be a person's name.
        if r in CODES and (r != w or any(re.fullmatch(_ROLE, x) for x in words)):
            return CODES[r]
    return None


@dataclass
class Hotel:
    """What makes this hotel different from the others on the same website."""
    city: str | None
    site: str
    path: str  # "" when the whole website is about one hotel
    names: set[str] = field(default_factory=set)

    @classmethod
    def of(cls, name: str, city: str | None, start: str) -> "Hotel":
        u = urlsplit(start)
        site = (u.hostname or "").removeprefix("www.")
        path = re.sub(r"/(index|home|default)?(\.\w+)?/?$", "", u.path.lower())
        path = "" if re.fullmatch(r"(/[a-z]{2}(-[a-z]{2})?)?(/home)?", path) else re.sub(r"\.\w{2,5}$", "", path)
        brand = site.split(".")[0]
        places = places_in(city or "") or places_in(f"{name} {path.replace('-', ' ')}")
        own = next(iter(places)) if len(places) == 1 else None
        name = re.split(r"\s*[|–—:·•]\s*|\s+-\s+", name)[0]  # without a tagline
        special = {w for w in special_words(name, city) if len(w) > 3 and w not in brand and w not in NAMES}
        return cls(own or (city or "").lower() or None, site, path, special)

    @property
    def shared(self) -> bool:
        return bool(self.path)

    def own_page(self, url: str) -> bool:
        path = urlsplit(url).path.lower()
        return not self.shared or path == self.path or re.match(re.escape(self.path) + r"[/.]", path) is not None

    def says(self, text: str) -> str | None:
        """"hotel", "other", "city" (right city, but maybe another hotel in it), or None."""
        words = set(re.findall(r"\w+", text.lower()))
        here = places_in(text)
        if not here:
            return "hotel" if self.names and self.names <= words else None
        if self.city not in here:
            return "other"
        if len(here) > 1:
            return "mixed"
        return "hotel" if not self.shared or not self.names or self.names & words else "city"


def _areas(p: Person, page: Page) -> list[list[str]]:
    """Text around the contact, from small to large. One list for each time it is on the page."""
    for value in (p.email, p.phone):
        if value and (found := page.cards.get(contact_key(value))):
            return found
    lines = page.text.split("\n")
    value = (p.email or p.name or "").lower()
    at = next((i for i, line in enumerate(lines) if value and value in line.lower()), None)
    return [] if at is None else [["\n".join(lines[max(0, at - n): at + 1]) for n in range(5)]]


def _on(p: Person, page: Page) -> bool:
    if p.email:
        return p.email.lower() in page.text.lower()
    if p.phone:
        return contact_key(p.phone) in re.sub(r"\D", "", page.text)
    return p.url == page.url


def _verdict(p: Person, pages: list[Page], hotel: Hotel, own_domain: bool) -> tuple[str, str]:
    where = [x for x in pages if _on(p, x)] or [x for x in pages if x.url == p.url]
    # A single hotel's office in another city is still a way in. In a group it is another hotel.
    elsewhere = "other" if hotel.shared else "group"
    if p.email:
        local, domain = p.email.lower().split("@")
        city = place_in_email(p.email, hotel.site)
        if city and hotel.city and city != hotel.city:
            return elsewhere, p.url
        if hotel.shared and COMPANY.search(local):
            return "group", p.url
        if not hotel.shared and own_domain and domain != hotel.site and not FREE_MAIL.search(p.email):
            return "group", p.url
        if any(len(n) > 4 and n in local for n in hotel.names):
            return "hotel", p.url
        if city and (not hotel.shared or not hotel.names or any(hotel.own_page(x.url) for x in where)):
            return "hotel", p.url
        # "reservations@" of a group, shown outside this hotel's pages, is the group's central desk.
        if hotel.shared and domain == hotel.site and BARE.fullmatch(local) and not all(hotel.own_page(x.url) for x in where):
            return "group", p.url
    seen = []
    for page in where:
        for area in _areas(p, page):
            for text in area:
                said = hotel.says(text)
                if said == "city":  # look a little wider for the name, but not into the next contact
                    seen.append(("city", page.url))
                    continue
                if said:
                    seen.append((said, page.url))
                    break
    if yes := next((s for s in seen if s[0] == "hotel"), None):
        return yes
    if any(s[0] == "other" for s in seen):
        return elsewhere, p.url
    if any(s[0] == "city" for s in seen) and not any(hotel.own_page(x.url) for x in where):
        return "group", p.url
    # The page names no place near it. On the hotel's own page it is the hotel's, unless the whole group shows it.
    return ("hotel" if where and all(hotel.own_page(x.url) for x in where) else "group"), p.url


def sort_out(folk: list[Person], pages: list[Page], hotel: Hotel) -> list[Person]:
    """Keep this hotel's contacts first, then at most two of the group. Drop the others."""
    own_domain = any(p.email and p.email.lower().endswith("@" + hotel.site) for p in folk)
    out = []
    for p in folk:
        p.belongs, url = _verdict(p, pages, hotel, own_domain)
        if p.belongs == "other":
            continue
        if not p.name:
            p.url = url  # the page that proves whose contact it is
        out.append(p)
    group = [p for p in out if p.belongs == "group" and (p.email or p.phone)]
    ours = [p for p in out if p.belongs == "hotel"]
    extra = [p for p in ours if not p.email and not p.name][2:]  # two more numbers are enough
    return [*(p for p in ours if p not in extra), *group[:2]]


def fact_pages(pages: list[Page], hotel: Hotel) -> list[Page]:
    """In a group, a garden of another hotel proves nothing about this one."""
    return [p for i, p in enumerate(pages) if i == 0 or hotel.own_page(p.url)]
