"""Small SQLite store for searches, found records and daily API counts.

This is the engine's own notebook. Shreyash's PostgreSQL is the main database.
"""
import json
import sqlite3
import threading
from datetime import date

from .config import EngineError, settings
from .models import Record, Search

_lock = threading.Lock()
_db: sqlite3.Connection | None = None


def db() -> sqlite3.Connection:
    global _db
    if _db is None:
        _db = sqlite3.connect(settings.db_path, check_same_thread=False)
        _db.executescript(
            """
            CREATE TABLE IF NOT EXISTS searches (id TEXT PRIMARY KEY, created TEXT, body TEXT);
            CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, body TEXT);
            CREATE TABLE IF NOT EXISTS results (search_id TEXT, record_id TEXT, PRIMARY KEY (search_id, record_id));
            CREATE TABLE IF NOT EXISTS usage (day TEXT, service TEXT, used INTEGER, PRIMARY KEY (day, service));
            CREATE TABLE IF NOT EXISTS owners (search_id TEXT PRIMARY KEY, user_id TEXT);
            CREATE TABLE IF NOT EXISTS user_usage (day TEXT, user_id TEXT, what TEXT, used INTEGER, PRIMARY KEY (day, user_id, what));
            """
        )
    return _db


def reset(path: str) -> None:
    """Use another database file. The tests need this."""
    global _db
    if _db is not None:
        _db.close()
    _db = None
    settings.db_path = path


def save_search(s: Search) -> None:
    with _lock, db() as c:
        c.execute("INSERT OR REPLACE INTO searches VALUES (?,?,?)", (s.id, s.created_at, s.model_dump_json()))


def get_search(search_id: str) -> Search | None:
    with _lock:
        row = db().execute("SELECT body FROM searches WHERE id=?", (search_id,)).fetchone()
    return Search.model_validate_json(row[0]) if row else None


def list_searches() -> list[Search]:
    with _lock:
        rows = db().execute("SELECT body FROM searches ORDER BY created DESC LIMIT 50").fetchall()
    return [Search.model_validate_json(r[0]) for r in rows]


def open_searches() -> list[Search]:
    """Every search that is waiting or running, oldest first."""
    with _lock:
        rows = db().execute(
            "SELECT body FROM searches WHERE json_extract(body, '$.status') IN ('queued', 'running') ORDER BY created, rowid"
        ).fetchall()
    return [Search.model_validate_json(r[0]) for r in rows]


def set_owner(search_id: str, user_id: str) -> None:
    with _lock, db() as c:
        c.execute("INSERT OR REPLACE INTO owners VALUES (?,?)", (search_id, user_id))


def owner(search_id: str) -> str | None:
    with _lock:
        row = db().execute("SELECT user_id FROM owners WHERE search_id=?", (search_id,)).fetchone()
    return row[0] if row else None


def take(user_id: str, what: str, limit: int) -> bool:
    """Count one use for this user today. False when today's limit is used up."""
    today = date.today().isoformat()
    with _lock, db() as c:
        row = c.execute("SELECT used FROM user_usage WHERE day=? AND user_id=? AND what=?", (today, user_id, what)).fetchone()
        used = row[0] if row else 0
        if used >= limit:
            return False
        c.execute("INSERT OR REPLACE INTO user_usage VALUES (?,?,?,?)", (today, user_id, what, used + 1))
        return True


def used_today(user_id: str, what: str) -> int:
    with _lock:
        row = db().execute("SELECT used FROM user_usage WHERE day=? AND user_id=? AND what=?", (date.today().isoformat(), user_id, what)).fetchone()
    return row[0] if row else 0


def save_record(r: Record, search_id: str | None = None) -> None:
    with _lock, db() as c:
        c.execute("INSERT OR REPLACE INTO records VALUES (?,?)", (r.id, r.model_dump_json()))
        if search_id:
            c.execute("INSERT OR IGNORE INTO results VALUES (?,?)", (search_id, r.id))


def keep_results(search_id: str, ids: list[str]) -> None:
    """Take every other record out of this search. The records themselves stay."""
    marks = ",".join("?" * len(ids))
    with _lock, db() as c:
        c.execute(f"DELETE FROM results WHERE search_id=? AND record_id NOT IN ({marks})", (search_id, *ids))


def get_record(record_id: str) -> Record | None:
    with _lock:
        row = db().execute("SELECT body FROM records WHERE id=?", (record_id,)).fetchone()
    return Record.model_validate_json(row[0]) if row else None


def results(search_id: str) -> list[Record]:
    with _lock:
        rows = db().execute(
            "SELECT body FROM records JOIN results ON records.id=results.record_id WHERE search_id=?", (search_id,)
        ).fetchall()
    return [Record.model_validate(json.loads(r[0])) for r in rows]


def all_results() -> list[Record]:
    """Every record that a finished search kept."""
    with _lock:
        rows = db().execute("SELECT body FROM records WHERE id IN (SELECT record_id FROM results) ORDER BY rowid").fetchall()
    return [Record.model_validate(json.loads(r[0])) for r in rows]


def spend(service: str) -> None:
    """Count one paid request, or stop if today's limit is used up."""
    limit = settings.daily_limits[service]
    today = date.today().isoformat()
    with _lock, db() as c:
        row = c.execute("SELECT used FROM usage WHERE day=? AND service=?", (today, service)).fetchone()
        used = row[0] if row else 0
        if used >= limit:
            raise EngineError(f"Today's limit of {limit} {service} requests is used up. Try tomorrow, or raise it in engine/.env.")
        c.execute("INSERT OR REPLACE INTO usage VALUES (?,?,?)", (today, service, used + 1))


def usage_today() -> dict[str, dict[str, int]]:
    today = date.today().isoformat()
    with _lock:
        rows = dict(db().execute("SELECT service, used FROM usage WHERE day=?", (today,)).fetchall())
    return {s: {"used": rows.get(s, 0), "limit": n} for s, n in settings.daily_limits.items()}
