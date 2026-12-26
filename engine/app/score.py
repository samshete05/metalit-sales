"""Step 6. Fixed rules, so the same facts always give the same score.

Shreyash owns the final scoring. To use his rules, replace `score`.
"""
import re

from .config import settings
from .models import Record, ScoreReason


def rupees(text) -> float | None:
    """Read a price such as "₹1,20,000" or "Rs 1.5 lakh"."""
    m = re.search(r"([\d,]+(?:\.\d+)?)\s?(lakhs?|crores?)?", str(text or ""), re.I)
    if not m or not m.group(1).strip(","):
        return None
    unit = (m.group(2) or "").lower()
    return float(m.group(1).replace(",", "")) * (1e5 if unit.startswith("lakh") else 1e7 if unit.startswith("crore") else 1)


def rules(r: Record) -> list[tuple[str, int, bool]]:
    contact = any(c.status == "verified" and c.email for c in r.contacts)
    if r.kind == "hotel":
        return [
            ("Outdoor space", 30, r.confirmed("outdoor_space") is True),
            ("Cold location", 20, r.confirmed("cold_location") is True),
            ("Luxury property", 20, r.confirmed("luxury") is True),
            ("Verified contact", 20, contact),
            ("Buying signal", 10, r.confirmed("buying_signal") is True),
        ]
    cost = rupees(r.confirmed("cost"))
    if r.kind == "event":
        # A price for one square metre is not the price of a stall, so it earns nothing.
        whole = not re.search(r"\bsq|per|/\s?s", str(r.confirmed("cost") or ""), re.I)
        return [
            ("Audience fit", 35, r.confirmed("audience_fit") is True),
            ("Buyers expected", 25, r.confirmed("buyers") is True),
            ("Cost within budget", 20, cost is not None and whole and cost <= settings.event_budget),
            ("Target city", 10, r.confirmed("target_city") is True),
            ("Date, venue and contact confirmed", 10, bool(r.confirmed("start_date") and r.confirmed("venue") and contact)),
        ]
    return [
        ("Reader fit", 50, r.confirmed("reader_fit") is True),
        ("Verified contact", 30, contact),
        ("Issue date or cost confirmed", 20, bool(r.confirmed("issue_date") or r.confirmed("cost"))),
    ]


def score(r: Record) -> Record:
    r.score_reasons = [ScoreReason(label=label, points=pts if ok else 0, max=pts) for label, pts, ok in rules(r)]
    r.score = sum(x.points for x in r.score_reasons)
    return r


def rank(records: list[Record], limit: int) -> list[Record]:
    """Highest score first, then the newest check. Keeps the best `limit` for each city."""
    ordered = sorted(sorted(records, key=lambda r: r.checked_at, reverse=True), key=lambda r: -r.score)
    seen: dict[str | None, int] = {}
    out = []
    for r in ordered:
        seen[r.city] = seen.get(r.city, 0) + 1
        if seen[r.city] <= limit:
            out.append(r)
    return out
