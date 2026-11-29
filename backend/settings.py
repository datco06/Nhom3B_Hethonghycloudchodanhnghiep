from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlsplit
import os

PROJECT_ROOT = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class Settings:
    environment: str = "local"
    public_origin: str = "http://127.0.0.1:8080"
    database: Path = PROJECT_ROOT / "var" / "auth.sqlite3"
    static_root: Path = PROJECT_ROOT
    session_seconds: int = 8 * 60 * 60
    live_enabled: bool = False
    upstream_origin: str = "http://10.77.0.3:8000"
    upstream_api_key: str = ""
    login_limit: int = 8

    def __post_init__(self):
        origin = urlsplit(self.public_origin)
        if self.environment not in {"local", "production"}:
            raise ValueError("MP_ENV must be local or production")
        if origin.scheme not in {"http", "https"} or not origin.hostname or origin.path or origin.query or origin.fragment or origin.username:
            raise ValueError("MP_PUBLIC_ORIGIN must be an exact origin without a path")
        if self.environment == "production" and origin.scheme != "https":
            raise ValueError("Production authentication requires a valid HTTPS origin")
        if self.environment == "local" and origin.hostname not in {"localhost", "127.0.0.1", "::1"}:
            raise ValueError("Local authentication is restricted to loopback hosts")
        # Never place account storage under the public assets tree or web root.
        db = self.database.resolve()
        static = self.static_root.resolve()
        if db.is_relative_to(static / "assets") or (self.environment == "production" and db.is_relative_to(static)):
            raise ValueError("Account database must be outside the public web root")
        if not 60 <= self.session_seconds <= 86400:
            raise ValueError("Session lifetime must be between 60 seconds and 24 hours")
        upstream = urlsplit(self.upstream_origin)
        if upstream.scheme not in {"http", "https"} or not upstream.hostname or upstream.path or upstream.username or upstream.query or upstream.fragment:
            raise ValueError("MP_ONPREM_ORIGIN must be a fixed origin without credentials/path")

    @property
    def secure_cookies(self):
        return self.environment == "production"

    @property
    def cookie_name(self):
        return "__Host-mp_session" if self.secure_cookies else "mp_session"

    @classmethod
    def from_env(cls):
        return cls(
            environment=os.getenv("MP_ENV", "local"),
            public_origin=os.getenv("MP_PUBLIC_ORIGIN", "http://127.0.0.1:8080"),
            database=Path(os.getenv("MP_AUTH_DB", str(PROJECT_ROOT / "var" / "auth.sqlite3"))),
            static_root=Path(os.getenv("MP_STATIC_ROOT", str(PROJECT_ROOT))),
            session_seconds=int(os.getenv("MP_SESSION_SECONDS", "28800")),
            live_enabled=os.getenv("MP_LIVE_ENABLED", "false").lower() == "true",
            upstream_origin=os.getenv("MP_ONPREM_ORIGIN", "http://10.77.0.3:8000"),
            upstream_api_key=os.getenv("MP_ONPREM_API_KEY", ""),
        )
