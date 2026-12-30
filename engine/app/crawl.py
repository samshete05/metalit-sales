"""Step 3. Read a few useful pages of an official website, politely and safely."""
import asyncio
import ipaddress
import json
import re
import socket
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from urllib.parse import unquote, urljoin, urlsplit
from urllib.robotparser import RobotFileParser

import httpx
import phonenumbers
from bs4 import BeautifulSoup

from .config import settings

AGENT = "MetalitSalesBot"
HEADERS = {"User-Agent": f"{AGENT}/1.0 (business research; reads public pages only)", "Accept": "text/html"}
MAX_PAGES = 8
MAX_BYTES = 2_000_000
MAX_REDIRECTS = 5
BREAK = "\x1e"

USEFUL = {
    "hotel": ["contact", "about", "dining", "garden", "outdoor", "facilit", "amenit", "gallery", "experience", "team", "management", "room", "news", "press"],
    "event": ["contact", "exhibit", "stall", "booth", "book", "venue", "visitor", "about", "participat", "register", "price"],
    "magazine": ["advertis", "media-kit", "mediakit", "contact", "about", "subscribe", "issue"],
}


class Blocked(Exception):
    """This address must not be read. The text says why."""


class Unreachable(Blocked):
    """The website has a problem now. It may work a moment later."""


@dataclass
class Page:
    url: str
    title: str
    text: str
    links: list[str] = field(default_factory=list)
    site_name: str = ""
    # For each email and phone number: the text around it, from its own line to the box it stands in.
    cards: dict[str, list[list[str]]] = field(default_factory=dict)


def lookup(host: str) -> list[str]:
    return list({info[4][0] for info in socket.getaddrinfo(host, None)})


async def check_address(url: str) -> None:
    """Refuse private and local network addresses, so a web page cannot point us at them."""
    parts = urlsplit(url)
    if parts.scheme not in ("http", "https") or not parts.hostname:
        raise Blocked("Not a web address")
    if parts.port not in (None, 80, 443):
        raise Blocked("Unusual port")
    try:
        addresses = await asyncio.to_thread(lookup, parts.hostname)
    except OSError as e:
        raise Unreachable("Website address not found") from e
    if not addresses or any(not ipaddress.ip_address(a.split("%")[0]).is_global for a in addresses):
        raise Blocked("Private network address")


def contact_key(value: str) -> str:
    return value.lower() if "@" in value else re.sub(r"\D", "", value)[-10:]


EMAIL = re.compile(r"[A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")
LODGING = re.compile(r"hotel|resort|lodging|bedandbreakfast|motel|hostel", re.I)


def contacts_in(text: str) -> list[str]:
    """The keys of all emails and phone numbers in a text."""
    mails = [contact_key(e.rstrip(".")) for e in EMAIL.findall(text)]
    return mails + [contact_key(str(m.number.national_number)) for m in phonenumbers.PhoneNumberMatcher(text, "IN")]


def tidy(text: str) -> str:
    lines = (re.sub(r"\s+", " ", line).strip() for line in text.split(BREAK))
    return "\n".join(line for line in lines if line)


def hotel_data(soup: BeautifulSoup) -> list[str]:
    """Many hotels put their name, city, phone and email in the page for search engines (schema.org)."""
    out: list[str] = []

    def walk(x) -> None:
        if isinstance(x, list):
            for y in x:
                walk(y)
        elif isinstance(x, dict):
            if LODGING.search(str(x.get("@type", ""))):
                place = x.get("address")
                place = place.get("addressLocality") if isinstance(place, dict) else place
                parts = [v.strip() for v in (x.get("name"), place, x.get("telephone"), x.get("email")) if isinstance(v, str) and v.strip()]
                line = re.sub(r"\s+", " ", ", ".join(parts)).replace("mailto:", "")
                if contacts_in(line):
                    out.append(line[:300])
            for y in x.values():
                walk(y)

    for tag in soup.find_all("script", type="application/ld+json")[:10]:
        try:
            walk(json.loads(tag.string or ""))
        except (ValueError, RecursionError):
            continue
    return list(dict.fromkeys(out))


def cards_of(body, marks: list[tuple[object, str]]) -> dict[str, list[list[str]]]:
    cards: dict[str, list[list[str]]] = {}
    spots = [(t.parent, str(t)) for t in body.find_all(string=lambda t: "@" in t or sum(c.isdigit() for c in t) >= 8)]
    for tag, value in [*marks, *spots][:200]:
        keys = contacts_in(value)
        area: list[str] = []
        while keys and tag is not None and tag.name not in ("body", "html", "[document]"):
            text = tidy(tag.get_text(""))
            if len(text) > 600:
                break
            if text and text not in area:
                area.append(text)
            tag = tag.parent
        for k in keys:
            if area and area not in cards.setdefault(k, []):
                cards[k].append(area)
    return cards


def parse(url: str, html: str) -> Page:
    soup = BeautifulSoup(html, "html.parser")
    named = soup.find("meta", property="og:site_name")
    site_name = str(named.get("content") or "").strip() if named else ""
    title = soup.title.get_text(" ", strip=True) if soup.title else ""
    data = hotel_data(soup)
    links, extra, marks = [], [], []
    for a in soup.find_all("a", href=True):
        href = a["href"].strip()
        if href.lower().startswith(("mailto:", "tel:")):
            value = unquote(href.split(":", 1)[1].split("?")[0]).strip()
            extra.append(value)
            marks.append((a, value))
            # Some pages write "Email" and the address without a space between them.
            if value and value.lower() == a.get_text("").strip().lower():
                a.insert(0, " ")
                a.append(" ")
        else:
            links.append(urljoin(url, href).split("#")[0])
    for tag in soup(["title", "script", "style", "noscript", "svg", "template"]):
        tag.decompose()
    # Mark where each block starts and ends, so inline words stay together and a line is close to a sentence.
    for tag in soup.find_all(["p", "div", "li", "br", "h1", "h2", "h3", "h4", "td", "th", "section", "footer", "address", "tr"]):
        tag.insert(0, BREAK)
        tag.append(BREAK)
    body = soup.body or soup
    shown = tidy(body.get_text(""))
    cards = cards_of(body, marks)
    extra = [e for e in dict.fromkeys(extra) if e and e not in shown]
    known = set(contacts_in(shown))
    for line in data:
        keys = contacts_in(line)
        for k in keys:
            cards.setdefault(k, []).append([line])
        if set(keys) - known:
            extra.append(line)
    return Page(url, title, "\n".join([shown, *extra]).strip(), list(dict.fromkeys(links)), site_name, cards)


class Crawler:
    def __init__(self, client: httpx.AsyncClient):
        self.client = client
        self.robots: dict[str, RobotFileParser] = {}
        self.last: dict[str, float] = {}
        self.locks: dict[str, asyncio.Lock] = {}

    async def _get(self, url: str) -> tuple[str, str, str]:
        """Return (final address, content type, text). Every redirect is checked too."""
        for _ in range(MAX_REDIRECTS + 1):
            await check_address(url)
            host = urlsplit(url).netloc
            async with self.locks.setdefault(host, asyncio.Lock()):
                wait = self.last.get(host, 0) + settings.crawl_delay - time.monotonic()
                if wait > 0:
                    await asyncio.sleep(wait)
                self.last[host] = time.monotonic()
                async with self.client.stream("GET", url, headers=HEADERS, timeout=15, follow_redirects=False) as r:
                    if r.is_redirect and r.headers.get("location"):
                        url = urljoin(url, r.headers["location"])
                        continue
                    if r.status_code >= 500 or r.status_code == 429:
                        raise Unreachable(f"Website answered {r.status_code}")
                    if r.status_code >= 400:
                        raise Blocked(f"Website answered {r.status_code}")
                    data = b""
                    async for chunk in r.aiter_bytes():
                        data += chunk
                        if len(data) > MAX_BYTES:
                            raise Blocked("Page is too large")
                    return url, r.headers.get("content-type", ""), data.decode(r.encoding or "utf-8", "replace")
        raise Blocked("Too many redirects")

    async def allowed(self, url: str) -> bool:
        p = urlsplit(url)
        base = f"{p.scheme}://{p.netloc}"
        if base not in self.robots:
            rules = RobotFileParser()
            try:
                _, _, text = await self._get(base + "/robots.txt")
                rules.parse(text.splitlines())
            except Unreachable:
                raise  # Stay out, but do not remember it, so the second try can ask again.
            except Blocked as e:
                # A missing file means no rules. A refusal means stay out.
                missing = str(e) in ("Website answered 404", "Website answered 410")
                rules.parse([] if missing else ["User-agent: *", "Disallow: /"])
            self.robots[base] = rules
        return self.robots[base].can_fetch(AGENT, url)

    async def page(self, url: str) -> Page:
        if not await self.allowed(url):
            raise Blocked("The website does not allow automatic reading")
        final, kind, html = await self._get(url)
        if "html" not in kind:
            raise Blocked("Not a web page")
        page = parse(final, html)
        if len(page.text) < 200 and settings.use_playwright:
            page = await self._with_browser(final) or page
        return page

    async def page_twice(self, url: str) -> Page:
        """One more try when the website failed. Never after a refusal, such as robots.txt or a missing page."""
        try:
            return await self.page(url)
        except (Unreachable, httpx.TransportError):
            await asyncio.sleep(settings.retry_wait)
            return await self.page(url)

    async def _with_browser(self, url: str) -> Page | None:
        """For pages that are empty until their JavaScript runs. Optional."""
        try:
            from playwright.async_api import async_playwright
        except ImportError:
            return None

        async def guard(route):
            try:
                await check_address(route.request.url)
                await route.continue_()
            except Blocked:
                await route.abort()

        async with async_playwright() as p:
            browser = await p.chromium.launch()
            try:
                tab = await browser.new_page(user_agent=HEADERS["User-Agent"])
                await tab.route("**/*", guard)
                await tab.goto(url, wait_until="domcontentloaded", timeout=20_000)
                await tab.wait_for_timeout(1500)
                return parse(tab.url, await tab.content())
            except Exception:
                return None
            finally:
                await browser.close()

    async def site(self, url: str, kind: str, rank: Callable[[str, str], int | None] | None = None) -> list[Page]:
        """The start page and up to seven more useful pages of the same website. `rank` may lift a link, or refuse it with None."""
        first = await self.page_twice(url)
        host = urlsplit(first.url).netloc
        words = USEFUL[kind]

        def usefulness(link: str) -> int:
            path = urlsplit(link).path.lower()
            use = next((len(words) - i for i, w in enumerate(words) if w in path), 0)
            more = rank(first.url, link) if rank and use else 0
            return 0 if more is None else use + more

        links = [
            x for x in first.links
            if urlsplit(x).netloc == host and x.rstrip("/") != first.url.rstrip("/") and usefulness(x)
            and not re.search(r"\.(pdf|jpe?g|png|webp|zip|docx?|mp4)$", urlsplit(x).path.lower())
        ]
        pages = [first]
        for link in sorted(links, key=usefulness, reverse=True)[: MAX_PAGES - 1]:
            try:
                # The contact page matters most, so it also gets a second try.
                pages.append(await (self.page_twice(link) if "contact" in link.lower() else self.page(link)))
            except (Blocked, httpx.HTTPError):
                continue
        return pages
