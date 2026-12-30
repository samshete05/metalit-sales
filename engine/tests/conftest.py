import pytest

from app import login, store
from app.config import settings
from app.main import app
from app.office import work


@pytest.fixture(autouse=True)
def clean(tmp_path, monkeypatch):
    async def nothing() -> None:
        """The timer must not start daily searches or read mail in the middle of a test."""
    monkeypatch.setattr(work, "forever", nothing)
    store.reset(str(tmp_path / "test.db"))
    settings.crawl_delay = settings.retry_wait = 0
    settings.google_key = settings.brave_key = "test"
    settings.at_once, settings.searches_per_day, settings.checks_per_day, settings.open_per_user, settings.max_waiting = 3, 100, 100, 20, 20
    settings.llm_provider = "rules"
    settings.use_playwright = False
    settings.daily_limits = {"google": 100, "brave": 100, "llm": 100}
    # Somebody is signed in. tests/test_login.py takes this away and checks the real login.
    login.forget()
    app.dependency_overrides[login.signed_in] = lambda: login.User("u1")
    yield
    app.dependency_overrides.clear()
