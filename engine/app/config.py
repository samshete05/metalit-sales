"""Settings, read from engine/.env. Keys never leave this service."""
import os
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parent.parent
load_dotenv(ROOT / ".env")


def _int(name: str, default: int) -> int:
    return int(os.getenv(name) or default)


class Settings:
    def __init__(self) -> None:
        self.google_key = os.getenv("GOOGLE_PLACES_KEY", "").strip()
        self.brave_key = os.getenv("BRAVE_SEARCH_KEY", "").strip()
        self.llm_provider = (os.getenv("LLM_PROVIDER") or "rules").strip().lower()
        self.anthropic_key = os.getenv("ANTHROPIC_API_KEY", "").strip()
        self.llm_model = os.getenv("LLM_MODEL") or "claude-haiku-5-5"
        self.daily_limits = {
            "google": _int("DAILY_LIMIT_GOOGLE", 100),
            "brave": _int("DAILY_LIMIT_BRAVE", 100),
            "llm": _int("DAILY_LIMIT_LLM", 300),
        }
        self.event_budget = _int("EVENT_BUDGET_INR", 200_000)
        self.crawl_delay = float(os.getenv("CRAWL_DELAY_SECONDS") or 1)
        self.use_playwright = os.getenv("USE_PLAYWRIGHT", "false").lower() == "true"
        self.allowed_origins = [
            o.strip()
            for o in (os.getenv("ALLOWED_ORIGINS") or "http://localhost:5173,http://127.0.0.1:5173").split(",")
            if o.strip()
        ]
        self.db_path = os.getenv("ENGINE_DB") or str(ROOT / "engine.db")


settings = Settings()


class EngineError(Exception):
    """A problem the user should read, such as a missing key or a reached limit."""
