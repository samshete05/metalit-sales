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
        # The login check. These three are the same public values that the website uses.
        self.supabase_url = os.getenv("SUPABASE_URL", "").strip().rstrip("/")
        self.supabase_key = os.getenv("SUPABASE_PUBLISHABLE_KEY", "").strip()
        self.backend_url = os.getenv("BACKEND_URL", "").strip().rstrip("/")
        # Limits for each user, and how many searches run at the same time.
        self.searches_per_day = _int("SEARCHES_PER_USER_PER_DAY", 10)
        self.checks_per_day = _int("CHECKS_PER_USER_PER_DAY", 30)
        self.open_per_user = _int("OPEN_SEARCHES_PER_USER", 2)
        self.at_once = max(1, _int("SEARCHES_AT_ONCE", 1))
        self.max_waiting = _int("MAX_WAITING_SEARCHES", 10)
        self.online = bool(os.getenv("RENDER"))  # Render sets this by itself
        self.event_budget = _int("EVENT_BUDGET_INR", 200_000)
        self.crawl_delay = float(os.getenv("CRAWL_DELAY_SECONDS") or 1)
        self.retry_wait = float(os.getenv("RETRY_WAIT_SECONDS") or 3)
        self.use_playwright = os.getenv("USE_PLAYWRIGHT", "false").lower() == "true"
        self.allowed_origins = [
            o.strip()
            for o in (os.getenv("ALLOWED_ORIGINS") or "http://localhost:5173,http://127.0.0.1:5173").split(",")
            if o.strip()
        ]
        # ---- The office: email, WhatsApp, Instagram and calls. Each one stays off until all its values are there. ----
        env = lambda name, default="": (os.getenv(name) or default).strip()  # noqa: E731
        self.public_url = env("PUBLIC_URL").rstrip("/")  # this engine's own https address, for messages that come in
        self.email_address, self.email_password = env("EMAIL_ADDRESS"), env("EMAIL_PASSWORD")
        self.email_name = env("EMAIL_NAME", "Metalit")
        self.smtp_host, self.smtp_port = env("SMTP_HOST"), _int("SMTP_PORT", 465)
        self.imap_host, self.imap_port = env("IMAP_HOST"), _int("IMAP_PORT", 993)
        self.emails_per_day = _int("DAILY_LIMIT_EMAIL", 40)
        self.meta_version = env("META_API_VERSION", "v27.0")
        self.meta_verify = env("META_VERIFY_TOKEN")
        self.whatsapp_id, self.whatsapp_token = env("WHATSAPP_PHONE_ID"), env("WHATSAPP_TOKEN")
        self.whatsapp_secret = env("WHATSAPP_APP_SECRET")
        self.instagram_id, self.instagram_token = env("INSTAGRAM_ID"), env("INSTAGRAM_TOKEN")
        self.instagram_secret = env("INSTAGRAM_APP_SECRET")
        self.plivo_id, self.plivo_token, self.plivo_number = env("PLIVO_AUTH_ID"), env("PLIVO_AUTH_TOKEN"), env("PLIVO_NUMBER")
        self.team_phone = env("TEAM_PHONE")  # calls ring here first, and calls to the Metalit number come here
        self.calls_per_day = _int("DAILY_LIMIT_CALLS", 50)
        self.owner_phones = [p.strip() for p in env("OWNER_PHONES").split(",") if p.strip()]
        self.db_path = os.getenv("ENGINE_DB") or str(ROOT / "engine.db")


settings = Settings()


class EngineError(Exception):
    """A problem the user should read, such as a missing key or a reached limit."""
