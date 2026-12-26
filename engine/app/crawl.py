"""Step 3. Read a few useful pages of an official website, politely and safely."""
import asyncio
import ipaddress
import re
import socket
import time
from dataclasses import dataclass, field
from urllib.parse import urljoin, urlsplit
from urllib.robotparser import RobotFileParser

import httpx
from bs4 import BeautifulSoup

from .config import settings

AGENT = "MetalitSalesBot"
HEADERS = {"User-Agent": f"{AGENT}/1.0 (business research; reads public pages only)", "Accept": "text/html"}
MAX_PAGES = 8
MAX_BYTES = 2_000_000
MAX_REDIRECTS = 5
BREAK = "\x1e"

USEFUL = {
    "hotel": ["contact", "about", "dining", "garden", "outdoor", "facilit", "amenit", "gallery", "experience", "room", "news", "press"],
    "event": ["contact", "exhibit", "stall", "booth", "book", "venue", "visitor", "about", "participat", "register", "price"],
    "magazine": ["advertis", "media-kit", "mediakit", "contact", "about", "subscribe", "issue"],
}


class Blocked(Exception):
    """This address must not be read. The text says why."""


@dataclass
class Page:
    url: str
    title: str
    text: str
    links: list[str] = field(default_factory=list)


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
        raise Blocked("Website address not found") from e
    if not addresses or any(not ipaddress.ip_address(a.split("%")[0]).is_global for a in addresses):
        raise Blocked("Private network address")


def parse(url: str, html: str) -> Page:
    soup = BeautifulSoup(html, "html.parser")
    title = soup.title.get_text(" ", strip=True) if soup.title else ""
    links, extra = [], []
    for a in soup.find_all("a", href=True):
        href = a["href"].strip()
        if href.lower().startswith(("mailto:", "tel:")):
            extra.append(href.split(":", 1)[1].split("?")[0])
        else:
            links.append(urljoin(url, href).split("#")[0])
    for tag in soup(["title", "script", "style", "noscript", "svg", "template"]):
        tag.decompose()
    # Mark where each block starts and ends, so inline words stay together and a line is close to a sentence.
    for tag in soup.find_all(["p", "div", "li", "br", "h1", "h2", "h3", "h4", "td", "th", "section", "footer", "address", "tr"]):
        tag.insert(0, BREAK)
        tag.append(BREAK)
    body = soup.body or soup
    lines = [re.sub(r"\s+", " ", line).strip() for line in body.get_text("").split(BREAK)]
    shown = "\n".join(line for line in lines if line)
    extra = [e for e in dict.fromkeys(extra) if e and e not in shown]
    return Page(url, title, "\n".join([shown, *extra]).strip(), list(dict.fromkeys(links)))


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
            except Blocked as e:
                # A missing file means no rules. A server error or refusal means stay out.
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

    async def site(self, url: str, kind: str) -> list[Page]:
        """The start page and up to seven more useful pages of the same website."""
        first = await self.page(url)
        host = urlsplit(first.url).netloc
        words = USEFUL[kind]

        def usefulness(link: str) -> int:
            path = urlsplit(link).path.lower()
            return next((len(words) - i for i, w in enumerate(words) if w in path), 0)

        links = [
            x for x in first.links
            if urlsplit(x).netloc == host and x.rstrip("/") != first.url.rstrip("/") and usefulness(x)
            and not re.search(r"\.(pdf|jpe?g|png|webp|zip|docx?|mp4)$", urlsplit(x).path.lower())
        ]
        pages = [first]
        for link in sorted(links, key=usefulness, reverse=True)[: MAX_PAGES - 1]:
            try:
                pages.append(await self.page(link))
            except (Blocked, httpx.HTTPError):
                continue
        return pages
