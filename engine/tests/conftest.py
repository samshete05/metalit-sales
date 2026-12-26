import pytest

from app import store
from app.config import settings


@pytest.fixture(autouse=True)
def clean(tmp_path):
    store.reset(str(tmp_path / "test.db"))
    settings.crawl_delay = 0
    settings.google_key = settings.brave_key = "test"
    settings.llm_provider = "rules"
    settings.use_playwright = False
    settings.daily_limits = {"google": 100, "brave": 100, "llm": 100}
