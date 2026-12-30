"""Step 1. Turn what the user typed into cities and filters."""
import json
import re

from .config import ROOT
from .models import Choice, City, Filters, Preview, PreviewRequest

DESTINATIONS = json.loads((ROOT / "destinations.json").read_text(encoding="utf-8"))

# A word on the left means the terrain on the right.
TERRAIN = {
    "mountain": "mountain", "mountains": "mountain", "mountainous": "mountain", "peaks": "mountain", "himalaya": "mountain", "himalayan": "mountain", "himalayas": "mountain",
    "snow": "snow", "snowy": "snow", "snowfall": "snow", "ski": "snow", "skiing": "snow",
    "hill": "hill", "hills": "hill", "hilly": "hill", "hillside": "hill", "hillstation": "hill", "hillstations": "hill",
    "beach": "beach", "beaches": "beach", "sea": "beach", "coast": "beach",
    "desert": "desert", "dunes": "desert", "lake": "lake", "lakes": "lake",
    "forest": "forest", "jungle": "forest", "river": "river", "city": "city",
}
CLIMATE = {"cold": "cold", "winter": "cold", "cool": "cold", "chilly": "cold", "hot": "hot", "warm": "hot", "mild": "mild"}
PROPERTY = {
    "luxury": "luxury", "boutique": "boutique", "villa": "villa", "villas": "villa", "heritage": "heritage",
    "resort": "resort", "resorts": "resort",
}
VAGUE = {"summer", "vacation", "holiday", "holidays", "tourist", "travel", "season"}
FILLER = {
    "hotel", "hotels", "in", "at", "near", "the", "and", "for", "with", "of", "a", "an", "only", "area", "areas", "place",
    "places", "india", "best", "top", "station", "stations", "event", "events", "exhibition", "exhibitions", "expo", "expos",
    "magazine", "magazines", "find", "search", "outdoor", "garden", "property", "properties", "region", "home", "decor",
    "hospitality", "design", "trade", "show", "fair",
}
STATE_NAMES = {
    "himachal": "Himachal Pradesh", "kashmir": "Jammu and Kashmir", "jammu": "Jammu and Kashmir", "bengal": "West Bengal",
    "arunachal": "Arunachal Pradesh", "tamilnadu": "Tamil Nadu",
}
MAX_CITIES = 6
# Short names are too easy to mix up with other real places, so only these known mistakes are corrected.
MISTAKES = {"simla": "shimla", "dehli": "delhi", "munar": "munnar", "musorie": "mussoorie", "musoorie": "mussoorie", "ootty": "ooty", "uttrakhand": "uttarakhand"}


def _has(text: str, phrase: str) -> bool:
    return re.search(rf"\b{re.escape(phrase.lower())}\b", text) is not None


def distance(a: str, b: str) -> int:
    """How many letters must be added, removed, changed or swapped with the next one."""
    rows = [list(range(len(b) + 1))]
    for i, x in enumerate(a, 1):
        row = [i]
        for j, y in enumerate(b, 1):
            row.append(min(rows[-1][j] + 1, row[-1] + 1, rows[-1][j - 1] + (x != y)))
            if i > 1 and j > 1 and x == b[j - 2] and a[i - 2] == y:
                row[j] = min(row[j], rows[-2][j - 2] + 1)
        rows.append(row)
    return rows[-1][-1]


NAMES = {w for d in DESTINATIONS for n in (d["city"], d["state"], *d["aliases"]) for w in n.lower().split()}
CORRECT = {w for w in {*NAMES, *STATE_NAMES, "mountain", "mountains", "himalaya", "himalayas", "himalayan"} if len(w) >= 6}


def correct(word: str) -> str:
    """The place the user meant, or the same word. Careful: Raipur is not a mistake for Jaipur, nor Kasol for Kasauli."""
    if word in MISTAKES:
        return MISTAKES[word]
    if len(word) < 6 or word in NAMES or word in {*TERRAIN, *CLIMATE, *PROPERTY, *VAGUE, *FILLER, *STATE_NAMES}:
        return word
    near = sorted((distance(word, w), w) for w in CORRECT if w[0] == word[0] and abs(len(w) - len(word)) <= 2)
    if not near or near[0][0] > (2 if len(word) >= 9 else 1) or (len(near) > 1 and near[1][0] == near[0][0]):
        return word
    return near[0][1]


def _keep(d: dict, f: Filters) -> bool:
    return (
        (not f.region or f.region in (d["region"], d["state"]))
        and (not f.terrain or f.terrain in d["terrain"])
        and (not f.climate or f.climate == d["climate"])
    )


def destination(city: str) -> dict | None:
    c = city.strip().lower()
    return next((d for d in DESTINATIONS if c == d["city"].lower() or c in d["aliases"]), None)


def understand(req: PreviewRequest) -> Preview:
    text = re.sub(r"[^\w\s]", " ", req.query.lower())
    typed = text.split()
    words = [correct(w) for w in typed]
    text = " ".join(words)
    fixed = [f'"{a}" as {b.title()}' for a, b in zip(typed, words) if a != b]
    # The user sees this before the search starts, so a wrong correction can still be changed.
    read_as = f" We read {' and '.join(fixed)}." if fixed else ""
    f = req.filters.model_copy()
    if not f.property_type:
        f.property_type = next((PROPERTY[w] for w in words if w in PROPERTY), None)

    def answer(kind: str, message: str, found: list[dict] = [], choices: list[Choice] = []) -> Preview:
        return Preview(
            query=req.query, kind=req.kind, interpretation=kind, message=message + read_as, filters=f, choices=choices,
            cities=[City(city=d["city"], state=d["state"]) for d in found[:MAX_CITIES]],
        )

    named = [d for d in DESTINATIONS if any(_has(text, n) for n in [d["city"], *d["aliases"]])]
    states = {STATE_NAMES[w] for w in words if w in STATE_NAMES}
    in_state = [] if named else [d for d in DESTINATIONS if (_has(text, d["state"]) or d["state"] in states) and _keep(d, f)]
    terrain = [TERRAIN[w] for w in words if w in TERRAIN]
    climate = [CLIMATE[w] for w in words if w in CLIMATE]
    # "Mountain resorts in Himachal" keeps only the mountain places of that state.
    named = named or [d for d in in_state if all(t in d["terrain"] for t in terrain)] or in_state
    known = {*TERRAIN, *CLIMATE, *PROPERTY, *VAGUE, *FILLER, *STATE_NAMES}
    for d in named:
        for n in [d["city"], d["state"], *d["aliases"]]:
            known.update(n.lower().split())
    unknown = [w for w in words if w not in known and not w.isdigit()]

    # A real property name usually has words we do not know, such as "Snow Pine Resort".
    if req.kind == "hotel" and unknown:
        hint = " ".join(dict.fromkeys([*terrain, *climate]))
        choices = [Choice(label=f"Search {hint} areas instead", query=hint)] if hint and not named else []
        where = f" in {named[0]['city']}" if named else ""
        return answer("name", f"Looking for a property called \"{req.query}\"{where}.", named, choices)
    if named:
        return answer("place", f"Searching {', '.join(d['city'] for d in named[:MAX_CITIES])}.", named)
    if terrain or climate or f.terrain or f.climate or f.region:
        found = [
            d for d in DESTINATIONS
            if all(t in d["terrain"] for t in terrain) and all(c == d["climate"] for c in climate) and _keep(d, f)
        ]
        label = " and ".join(dict.fromkeys([*terrain, *climate])) or "matching"
        if found:
            return answer("tag", f"Searching {label} areas: {', '.join(d['city'] for d in found[:MAX_CITIES])}.", found)
        return answer("unclear", "No place in the list matches all of these choices. Remove a filter or type a city.")
    if any(w in VAGUE for w in words):
        return answer(
            "unclear", "This could mean cool hills or warm beaches. Which one do you want?",
            choices=[Choice(label="Cool hill stations", query="cold hill"), Choice(label="Warm beaches", query="hot beach")],
        )
    if req.kind != "hotel":
        big = [destination(c) for c in ("New Delhi", "Mumbai", "Bengaluru")]
        return answer("place", "No city given, so searching New Delhi, Mumbai and Bengaluru.", [d for d in big if d])
    return answer("unclear", "Type a hotel name, a city, or a word such as \"mountain\" or \"beach\".")
