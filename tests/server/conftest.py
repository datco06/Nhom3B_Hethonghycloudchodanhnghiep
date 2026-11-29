from pathlib import Path
import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.settings import Settings

# Isolated test credentials only. No accounts are seeded in the production app.
TEST_PASSWORD = "TestOnly-StrongPassword-2026!"
ORIGIN = "http://127.0.0.1:8080"


@pytest.fixture
def app(tmp_path):
    settings = Settings(database=tmp_path / "accounts.sqlite3", login_limit=30)
    application = create_app(settings)
    store = application.state.store
    for username, role in [("superadmin", "super_admin"), ("itadmin", "it_admin"), ("director", "director"), ("warehouse", "warehouse"), ("accountant", "accountant"), ("sales", "sales")]:
        store.create_user(username, username.title(), TEST_PASSWORD, role, must_change=False)
    return application


@pytest.fixture
def client(app):
    with TestClient(app, base_url=ORIGIN) as client:
        yield client


def sign_in(client, username="superadmin", password=TEST_PASSWORD):
    result = client.post("/api/auth/login", json={"username": username, "password": password}, headers={"Origin": ORIGIN})
    assert result.status_code == 200, result.text
    return result.json()


def write(client, method, path, body, csrf=None):
    if csrf is None:
        csrf = client.get("/api/auth/me").json()["csrfToken"]
    return client.request(method, path, json=body, headers={"Origin": ORIGIN, "X-CSRF-Token": csrf})
