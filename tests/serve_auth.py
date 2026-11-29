"""Isolated local E2E fixture server. NEVER use this command for deployment."""
from pathlib import Path
from tempfile import TemporaryDirectory

import uvicorn

from backend.app import create_app
from backend.settings import Settings

if __name__ == "__main__":
    with TemporaryDirectory(prefix="minh-phat-e2e-") as directory:
        settings = Settings(database=Path(directory) / "e2e.sqlite3", login_limit=100)
        app = create_app(settings)
        for username, role in [("superadmin", "super_admin"), ("itadmin", "it_admin"), ("director", "director"), ("warehouse", "warehouse"), ("accountant", "accountant")]:
            app.state.store.create_user(username, username.title(), "TestOnly-StrongPassword-2026!", role, must_change=False)
        uvicorn.run(app, host="127.0.0.1", port=8080, access_log=False)
