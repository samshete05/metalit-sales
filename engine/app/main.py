"""The engine's API. Run with: uvicorn app.main:app --port 8000"""
import asyncio
import logging
import os
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from . import login, pipeline, store
from .config import EngineError, settings
from .login import User, signed_in
from .models import Preview, PreviewRequest, Record, Search, SearchRequest
from .office import api as office, work
from .office.rules import Fail
from .understand import destination, understand


log = logging.getLogger("engine")


@asynccontextmanager
async def lifespan(_: FastAPI):
    if not login.ready():
        log.warning("Nobody can sign in yet: add SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and BACKEND_URL.")
    if settings.online and not os.path.ismount(os.path.dirname(settings.db_path)):
        log.warning("Results are NOT safe: ENGINE_DB is not on a persistent disk, so a restart deletes them.")
    pipeline.after_search = work.import_search
    pipeline.open_up()
    work.recover()
    work.import_saved()
    jobs = asyncio.create_task(work.forever())
    yield
    jobs.cancel()
    await asyncio.gather(jobs, return_exceptions=True)
    await pipeline.close_down()


# The list of addresses is only for work on your own computer.
app = FastAPI(
    title="Metalit Sales research engine", lifespan=lifespan,
    docs_url=None if settings.online else "/docs", redoc_url=None, openapi_url=None if settings.online else "/openapi.json",
)
SignedIn = Annotated[User, Depends(signed_in)]
app.add_middleware(CORSMiddleware, allow_origins=settings.allowed_origins, allow_methods=["GET", "POST", "PUT", "PATCH"], allow_headers=["Content-Type", "Authorization"])
app.include_router(office.router, prefix="/office")
app.include_router(office.hooks, prefix="/hooks")


@app.exception_handler(EngineError)
async def engine_error(_: Request, e: EngineError):
    return JSONResponse({"detail": str(e)}, 400)


@app.exception_handler(Fail)
async def refused(_: Request, e: Fail):
    return JSONResponse({"detail": str(e)}, e.status)


@app.get("/health")
def health() -> dict:
    """Open to everyone, because Render asks it. It says nothing else."""
    return {"ok": True}


@app.get("/status")
def status(user: SignedIn) -> dict:
    """Which services are ready, and what this user may still do today. Never returns a key."""
    return {
        "ok": True, "searches": {"used": store.used_today(user.id, "search"), "limit": settings.searches_per_day},
        "google": bool(settings.google_key), "brave": bool(settings.brave_key), "llm": settings.llm_provider,
        "usage": store.usage_today(),
    }


@app.post("/searches/preview")
def preview(req: PreviewRequest, _: SignedIn) -> Preview:
    return understand(req)


@app.get("/searches")
def searches(_: SignedIn) -> list[Search]:
    """The whole team sees every search, so nobody pays Google twice for the same one."""
    return [pipeline.with_place(s) for s in store.list_searches()]


@app.post("/searches", status_code=201)
async def create(req: SearchRequest, user: SignedIn) -> Search:
    unknown = [c for c in req.cities if not destination(c)]
    if unknown:
        raise HTTPException(422, f"Not in the destinations list: {', '.join(unknown)}")
    if not req.cities and req.kind != "magazine" and understand(req).interpretation != "name":
        raise HTTPException(422, "Choose at least one city")
    # Nothing below waits, so two clicks at the same moment cannot both pass a limit.
    if sum(store.owner(s.id) == user.id for s in store.open_searches()) >= settings.open_per_user:
        raise HTTPException(429, f"You already have {settings.open_per_user} searches waiting or running. Wait for one to finish.")
    if len(pipeline.waiting) >= settings.max_waiting:
        raise HTTPException(429, "Too many searches are waiting. Try again in a few minutes.")
    if not store.take(user.id, "search", settings.searches_per_day):
        raise HTTPException(429, f"You used your {settings.searches_per_day} searches for today. Try again tomorrow.")
    s = pipeline.start(req)
    store.set_owner(s.id, user.id)
    return s


def _search(search_id: str) -> Search:
    s = store.get_search(search_id)
    if not s:
        raise HTTPException(404, "Search not found")
    return s


@app.get("/searches/{search_id}")
def progress(search_id: str, _: SignedIn) -> Search:
    return pipeline.with_place(_search(search_id))


@app.get("/searches/{search_id}/results")
def results(search_id: str, _: SignedIn) -> list[Record]:
    _search(search_id)
    return sorted(store.results(search_id), key=lambda r: -r.score)


@app.post("/searches/{search_id}/stop")
async def stop(search_id: str, user: SignedIn) -> Search:
    s = _search(search_id)
    if not user.admin and store.owner(search_id) != user.id:
        raise HTTPException(403, "Only the person who started this search, or an admin, can stop it.")
    return pipeline.stop(s)


@app.post("/records/{record_id}/check-again")
async def check_again(record_id: str, user: SignedIn) -> Record:
    r = store.get_record(record_id)
    if not r:
        raise HTTPException(404, "The engine has no such record")
    if not store.take(user.id, "check", settings.checks_per_day):
        raise HTTPException(429, f"You used your {settings.checks_per_day} checks for today. Try again tomorrow.")
    new = await pipeline.check_again(r)
    await asyncio.to_thread(office.save_check, new)
    return new
