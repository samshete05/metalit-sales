"""The engine's API. Run with: uvicorn app.main:app --port 8000"""
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from . import pipeline, store
from .config import EngineError, settings
from .models import Preview, PreviewRequest, Record, Search, SearchRequest, now
from .understand import destination, understand


@asynccontextmanager
async def lifespan(_: FastAPI):
    for s in store.list_searches():  # a restart ends every search that was running
        if s.status == "running":
            s.status, s.step, s.error, s.finished_at = "failed", "finished", "The engine was restarted. Run the search again.", now()
            store.save_search(s)
    yield


app = FastAPI(title="Metalit Sales research engine", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=settings.allowed_origins, allow_methods=["GET", "POST"], allow_headers=["Content-Type", "Authorization"])


@app.exception_handler(EngineError)
async def engine_error(_: Request, e: EngineError):
    return JSONResponse({"detail": str(e)}, 400)


@app.get("/health")
def health() -> dict:
    """Which services are ready. Never returns a key."""
    return {
        "ok": True, "google": bool(settings.google_key), "brave": bool(settings.brave_key), "llm": settings.llm_provider,
        "usage": store.usage_today(),
    }


@app.post("/searches/preview")
def preview(req: PreviewRequest) -> Preview:
    return understand(req)


@app.get("/searches")
def searches() -> list[Search]:
    return store.list_searches()


@app.post("/searches", status_code=201)
async def create(req: SearchRequest) -> Search:
    unknown = [c for c in req.cities if not destination(c)]
    if unknown:
        raise HTTPException(422, f"Not in the destinations list: {', '.join(unknown)}")
    if not req.cities and req.kind != "magazine" and understand(req).interpretation != "name":
        raise HTTPException(422, "Choose at least one city")
    if len(pipeline.running) >= 3:
        raise HTTPException(429, "Three searches are already running. Wait for one to finish.")
    return pipeline.start(req)


def _search(search_id: str) -> Search:
    s = store.get_search(search_id)
    if not s:
        raise HTTPException(404, "Search not found")
    return s


@app.get("/searches/{search_id}")
def progress(search_id: str) -> Search:
    return _search(search_id)


@app.get("/searches/{search_id}/results")
def results(search_id: str) -> list[Record]:
    _search(search_id)
    return sorted(store.results(search_id), key=lambda r: -r.score)


@app.post("/searches/{search_id}/stop")
def stop(search_id: str) -> Search:
    s = _search(search_id)
    if s.status == "running":
        pipeline.stopping.add(search_id)
    return s


@app.post("/records/{record_id}/check-again")
async def check_again(record_id: str) -> Record:
    r = store.get_record(record_id)
    if not r:
        raise HTTPException(404, "The engine has no such record")
    return await pipeline.check_again(r)
