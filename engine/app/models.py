"""The data format shared with the website. JSON uses camelCase."""
from datetime import datetime, timezone
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from pydantic.alias_generators import to_camel

Kind = Literal["hotel", "event", "magazine"]
ContactStatus = Literal["verified", "likely", "unverified"]


def now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


class Model(BaseModel):
    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class Fact(Model):
    key: str
    label: str
    value: str | bool | None = None
    source_url: str | None = None
    source_sentence: str | None = None
    checked_at: str = Field(default_factory=now)
    status: Literal["confirmed", "doubtful", "not_found"] = "not_found"
    problem: str | None = None


class Contact(Model):
    id: str
    name: str | None = None
    role: str = "General contact"
    email: str | None = None
    phone: str | None = None
    # "hotel": the page shows it for this hotel. "group": for the whole group, or the page does not say. None: not checked yet.
    belongs_to: Literal["hotel", "group"] | None = None
    # What code could check. "verified" means: shown on the official website, and the email domain or number works.
    status: ContactStatus = "unverified"
    # The engine never sets this. Only a person who really checked the contact may.
    confirmed_by_person: bool = False
    source_url: str | None = None
    # The exact lines of that page with the name, the email and the phone number.
    source_sentences: list[str] = []
    checked_at: str = Field(default_factory=now)


class ScoreReason(Model):
    label: str
    points: int
    max: int
    # The sentence that earned the points, and its page.
    why: str | None = None
    source_url: str | None = None


class Record(Model):
    id: str
    kind: Kind
    name: str
    city: str | None = None
    state: str | None = None
    website: str | None = None
    place_id: str | None = None
    facts: list[Fact] = []
    contacts: list[Contact] = []
    score: int = 0
    score_reasons: list[ScoreReason] = []
    outcome: Literal["suitable", "review", "rejected"] = "review"
    outcome_reason: str | None = None
    checked_at: str = Field(default_factory=now)

    def fact(self, key: str) -> Fact | None:
        return next((f for f in self.facts if f.key == key), None)

    def confirmed(self, key: str):
        """The value of a fact, only when it passed the checks."""
        f = self.fact(key)
        return f.value if f and f.status == "confirmed" else None


class Filters(Model):
    region: str | None = None
    terrain: str | None = None
    climate: str | None = None
    property_type: str | None = None
    outdoor_only: bool = False


class PreviewRequest(Model):
    query: str = Field(min_length=2, max_length=200)
    kind: Kind = "hotel"
    filters: Filters = Filters()


class City(Model):
    city: str
    state: str


class Choice(Model):
    label: str
    query: str


class Preview(Model):
    query: str
    kind: Kind
    interpretation: Literal["place", "tag", "name", "unclear"]
    message: str
    cities: list[City] = []
    choices: list[Choice] = []
    filters: Filters = Filters()


class SearchRequest(PreviewRequest):
    cities: list[str] = Field(default=[], max_length=10)
    limit: int = Field(default=7, ge=1, le=20)


class Counts(Model):
    found: int = 0
    checked: int = 0
    skipped: int = 0
    suitable: int = 0
    review: int = 0


class Search(Model):
    id: str
    query: str
    kind: Kind
    cities: list[str]
    filters: Filters
    limit: int
    status: Literal["queued", "running", "done", "stopped", "failed"] = "running"
    step: Literal["finding", "reading", "checking", "ranking", "finished"] = "finding"
    counts: Counts = Counts()
    error: str | None = None
    notes: list[str] = []
    # Only while queued: how many searches must finish first.
    ahead: int = 0
    created_at: str = Field(default_factory=now)
    finished_at: str | None = None
