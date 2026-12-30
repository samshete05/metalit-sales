"""Saves the office's data as JSON documents in the engine's SQLite file.

    with box() as o:
        o.quotes.insert(0, quote)     # newest first
        o.settings["company"] = ...

Everything inside one `with` is saved together, or not at all. Never call another service inside it:
the whole office waits until it ends.
"""
import json
import threading
from contextlib import contextmanager

from .. import store

LISTS = ("records", "reviews", "drafts", "sequences", "calls", "conversations", "customers", "quotes", "orders", "tickets", "notices", "team")
SINGLE = ("settings", "counters", "state")
_busy = threading.RLock()

TABLE = """CREATE TABLE IF NOT EXISTS office
(n INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL, UNIQUE (kind, id))"""


def _text(doc) -> str:
    return json.dumps(doc, ensure_ascii=False, sort_keys=True)


class Box:
    records: list[dict]
    reviews: list[dict]
    drafts: list[dict]
    sequences: list[dict]
    calls: list[dict]
    conversations: list[dict]
    customers: list[dict]
    quotes: list[dict]
    orders: list[dict]
    tickets: list[dict]
    notices: list[dict]
    team: list[dict]
    settings: dict
    counters: dict
    state: dict

    def __init__(self) -> None:
        self._before: dict[str, dict[str, str]] = {}

    def __getattr__(self, kind: str):
        """Reads a list only when somebody asks for it."""
        if kind not in LISTS and kind not in SINGLE:
            raise AttributeError(kind)
        with store._lock:
            store.db().execute(TABLE)
            rows = store.db().execute("SELECT id, body FROM office WHERE kind=? ORDER BY n DESC", (kind,)).fetchall()
        docs = [json.loads(b) for _, b in rows]
        self._before[kind] = {i: _text(d) for (i, _), d in zip(rows, docs, strict=True)}
        value = docs if kind in LISTS else (docs[0] if docs else {})
        setattr(self, kind, value)
        return value

    def _save(self) -> None:
        with store._lock, store.db() as c:
            for kind, before in self._before.items():
                value = getattr(self, kind)
                now = {d["id"]: _text(d) for d in value} if kind in LISTS else {kind: _text(value)}
                for i in before.keys() - now.keys():
                    c.execute("DELETE FROM office WHERE kind=? AND id=?", (kind, i))
                for i in reversed(list(now)):  # the newest is first in the list, so it is saved last
                    if i not in before:
                        c.execute("INSERT INTO office (kind, id, body) VALUES (?,?,?)", (kind, i, now[i]))
                    elif before[i] != now[i]:
                        c.execute("UPDATE office SET body=? WHERE kind=? AND id=?", (now[i], kind, i))


@contextmanager
def box():
    with _busy:
        o = Box()
        yield o
        o._save()
