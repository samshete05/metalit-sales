"""Who is asking. Every address except /health needs a Metalit login.

Two questions are asked, with the user's own token:
1. Supabase: is this session real and still open?
2. The Metalit backend: is this person an active member of the team? A Supabase account alone is not enough.

The token is never saved or logged. Only a fingerprint of it is kept in memory, for one minute.
"""
import asyncio
import hashlib
import logging
import time
from dataclasses import dataclass

import httpx
from fastapi import HTTPException, Request

from .config import settings

log = logging.getLogger("engine")
REMEMBER = 60
MAX_REMEMBERED = 500


@dataclass(frozen=True)
class User:
    id: str
    admin: bool = False
    # The name and the id in the Metalit backend. The website knows people by these.
    name: str = ""
    member: str = ""


_known: dict[str, tuple[float, User]] = {}
_asking: dict[str, asyncio.Lock] = {}


def make_client() -> httpx.AsyncClient:
    # The backend may need up to a minute to wake up.
    return httpx.AsyncClient(timeout=httpx.Timeout(60, connect=10), follow_redirects=False)


def forget() -> None:
    _known.clear()
    _asking.clear()


def ready() -> bool:
    return bool(settings.supabase_url and settings.supabase_key and settings.backend_url)


async def _ask(token: str) -> User:
    bearer = {"Authorization": f"Bearer {token}"}
    try:
        async with make_client() as client:
            session, member = await asyncio.gather(
                client.get(f"{settings.supabase_url}/auth/v1/user", headers={**bearer, "apikey": settings.supabase_key}),
                client.get(f"{settings.backend_url}/me", headers=bearer),
            )
    except httpx.HTTPError as e:
        log.warning("The login could not be checked: %s", type(e).__name__)
        raise HTTPException(503, "The login could not be checked now. Try again in a minute.") from e
    if 401 in (session.status_code, member.status_code) or session.status_code == 403:
        raise HTTPException(401, "Your login has ended. Sign in again.")
    if member.status_code == 403:
        raise HTTPException(403, "Your account cannot use Research. Ask an admin to check your access.")
    if session.status_code != 200 or member.status_code != 200:
        log.warning("The login could not be checked: Supabase %s, backend %s", session.status_code, member.status_code)
        raise HTTPException(503, "The login could not be checked now. Try again in a minute.")
    try:
        user_id, me = session.json()["id"], member.json()["data"]
        role = me["role"]
    except (ValueError, KeyError, TypeError) as e:
        raise HTTPException(503, "The login could not be checked now. Try again in a minute.") from e
    if not isinstance(user_id, str) or not user_id or role not in ("ADMIN", "MEMBER"):
        raise HTTPException(403, "Your account cannot use Research. Ask an admin to check your access.")
    return User(user_id, role == "ADMIN", str(me.get("name") or session.json().get("email") or "Team member"), str(me.get("id") or user_id))


async def signed_in(request: Request) -> User:
    """Use as a dependency. It refuses everyone when the login is not set up, so a mistake never opens the engine."""
    if not ready():
        raise HTTPException(503, "The engine's login is not set up. Add SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and BACKEND_URL to its settings.")
    kind, _, token = request.headers.get("Authorization", "").partition(" ")
    # Rubbish is refused here, so it never reaches Supabase.
    if kind.lower() != "bearer" or len(token) > 8000 or token.count(".") != 2 or not token.isascii() or not token.isprintable() or " " in token:
        raise HTTPException(401, "Sign in to use Research.")
    key = hashlib.sha256(token.encode()).hexdigest()
    lock = _asking.setdefault(key, asyncio.Lock())  # a page that asks five things at once checks the login once
    try:
        async with lock:
            until, user = _known.get(key, (0.0, None))
            if user and until > time.monotonic():
                return user
            _known.pop(key, None)
            user = await _ask(token)
            while len(_known) >= MAX_REMEMBERED:
                _known.pop(next(iter(_known)))
            _known[key] = (time.monotonic() + REMEMBER, user)
            return user
    finally:
        if not lock.locked():
            _asking.pop(key, None)
