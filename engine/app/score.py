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


def rules(r: Record) -> list[tuple[str, int, bool, str | None]]:
    """(label, points, earned, key of the fact that proves it). "contact" means the contacts prove it."""
    contact = any(c.status == "verified" and c.email and c.belongs_to != "group" for c in r.contacts)
    yes = lambda key: r.confirmed(key) is True  # noqa: E731
    if r.kind == "hotel" and r.fact("fire_dining"):
        return [
            ("Bonfire or outdoor dining", 20, yes("fire_dining"), "fire_dining"),
            ("Lawn, terrace, rooftop or garden", 25, yes("open_space"), "open_space"),
            ("Cold location", 10, yes("cold_location"), "cold_location"),
            ("Contact on the official website", 20, contact, "contact"),
            ("Luxury property", 15, yes("luxury"), "luxury"),
            ("New or renovating", 5, yes("buying_signal"), "buying_signal"),
            ("Hosts weddings", 5, yes("weddings"), "weddings"),
        ]
    if r.kind == "hotel":  # a record without the newer facts, for example one checked before they existed
        return [
            ("Outdoor space", 40, yes("outdoor_space"), "outdoor_space"),
            ("Cold location", 10, yes("cold_location"), "cold_location"),
            ("Luxury property", 20, yes("luxury"), "luxury"),
            ("Contact on the official website", 20, contact, "contact"),
            ("New or renovating", 10, yes("buying_signal"), "buying_signal"),
        ]
    cost = rupees(r.confirmed("cost"))
    if r.kind == "event":
        # A price for one square metre is not the price of a stall, so it earns nothing.
        whole = not re.search(r"\bsq|per|/\s?s", str(r.confirmed("cost") or ""), re.I)
        return [
            ("Audience fit", 35, yes("audience_fit"), "audience_fit"),
            ("Buyers expected", 25, yes("buyers"), "buyers"),
            ("Cost within budget", 20, cost is not None and whole and cost <= settings.event_budget, "cost"),
            ("Target city", 10, yes("target_city"), "target_city"),
            ("Date, venue and contact confirmed", 10, bool(r.confirmed("start_date") and r.confirmed("venue") and contact), "start_date"),
        ]
    return [
        ("Reader fit", 50, yes("reader_fit"), "reader_fit"),
        ("Contact on the official website", 30, contact, "contact"),
        ("Issue date or cost confirmed", 20, bool(r.confirmed("issue_date") or r.confirmed("cost")), "issue_date" if r.confirmed("issue_date") else "cost"),
    ]


def reason(r: Record, label: str, points: int, earned: bool, key: str | None) -> ScoreReason:
    out = ScoreReason(label=label, points=points if earned else 0, max=points)
    if not earned:
        f = r.fact(key or "")
        if f and f.status == "doubtful" and f.problem:
            out.why = f"Needs a check: {f.problem}"
        elif key == "contact":
            group = any(c.belongs_to == "group" and c.email for c in r.contacts)
            out.why = "Only an email of the group was found, not of this hotel" if group else "No email that can receive mail was found"
        elif key == "cold_location" and f and f.value is False:
            out.why = "Evenings are not cold here, says Metalit's list"
        elif key == "cost" and f and f.value:
            out.why = f"{f.value} is above the budget, or is not for a whole stall"
        elif label.startswith("Date, venue"):
            out.why = "A date, a venue and a working email are all needed"
        else:
            out.why = "Not found on the website"
    elif key == "contact":
        c = next(c for c in r.contacts if c.status == "verified" and c.email and c.belongs_to != "group")
        out.why, out.source_url = " ".join(c.source_sentences) or c.email, c.source_url
    elif f := r.fact(key or ""):
        out.why, out.source_url = f.source_sentence, f.source_url
    return out


def score(r: Record, points: dict[str, int] | None = None) -> Record:
    """`points` are the team's own points from Settings. A rule that is not in them keeps its normal points."""
    r.score_reasons = [reason(r, label, (points or {}).get(label, normal), earned, key) for label, normal, earned, key in rules(r)]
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
