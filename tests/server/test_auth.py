import json
import sqlite3
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace

import pytest
from fastapi.testclient import TestClient

from backend.app import create_app
from backend.settings import Settings
from backend.store import StoreError, digest
from conftest import ORIGIN, TEST_PASSWORD, sign_in, write


@pytest.mark.parametrize("path", ["/api/auth/me", "/api/auth/permissions", "/api/users", "/api/inventory", "/api/health", "/api/monitoring", "/api/pages/inventory"])
def test_anonymous_cannot_access_protected_apis(client, path):
    assert client.get(path).status_code == 401


def test_login_cookie_session_logout_and_database_secrecy(client, app):
    session = sign_in(client)
    cookie = client.cookies.get("mp_session")
    assert cookie
    assert TEST_PASSWORD not in json.dumps(session) and 'password_hash' not in session["user"]
    assert client.get("/api/auth/me").json()["user"]["username"] == "superadmin"
    with app.state.store.connection() as db:
        row = db.execute("SELECT * FROM users WHERE username='superadmin'").fetchone()
        assert row["password_hash"].startswith("$argon2id$")
        assert row["password_hash"] != TEST_PASSWORD
        assert db.execute("SELECT token_hash FROM sessions").fetchone()[0] == digest(cookie)
    result = write(client, "POST", "/api/auth/logout", {})
    assert result.status_code == 200
    assert client.get("/api/auth/me").status_code == 401
    client.cookies.set("mp_session", cookie)
    assert client.get("/api/inventory?mode=MOCK").status_code == 401


@pytest.mark.parametrize("username,expected", [
    ("superadmin", {"overview", "cloud", "topology", "inventory", "sales", "revenue", "security", "monitoring", "users"}),
    ("itadmin", {"cloud", "topology", "security", "monitoring"}),
    ("director", {"overview", "inventory", "revenue"}),
    ("warehouse", {"inventory"}),
    ("accountant", {"overview", "revenue"}),
    ("sales", {"overview", "inventory", "sales"}),
])
def test_every_page_is_authorized_for_exact_account_grants(client, app, username, expected):
    session = sign_in(client, username)
    for page_id in app.state.store.pages:
        result = client.get(f"/api/pages/{page_id}")
        assert result.status_code == (200 if page_id in expected else 403), (username, page_id, result.text)
    assert set(client.get("/api/auth/permissions").json()["permissions"]) == set(session["user"]["permissions"])


def test_forbidden_direct_apis_and_no_overfetch_for_director_or_it(client):
    sign_in(client, "warehouse")
    for path in ["/api/monitoring", "/api/cloud", "/api/topology", "/api/backup", "/api/dashboard", "/api/users", "/api/health"]:
        result = client.get(path)
        assert result.status_code == 403
        assert result.json()["detail"] == "Bạn không có quyền truy cập chức năng này"
    sign_in(client, "itadmin")
    assert client.get("/api/inventory?mode=MOCK").status_code == 403
    assert client.get("/api/pages/monitoring").json()["items"] is None
    sign_in(client, "director")
    data = client.get("/api/pages/overview").json()
    assert len(data["items"]) == 12
    assert data["telemetry"] is None and data["events"] == []


def test_create_custom_user_defaults_deny_and_do_not_trust_role_or_browser(client):
    sign_in(client)
    result = write(client, "POST", "/api/users", {"username": "nhanvien01", "displayName": "Nhân viên 01", "password": TEST_PASSWORD, "role": "super_admin", "permissions": ["inventory.view"]})
    assert result.status_code == 201
    user = result.json()["user"]
    assert user["permissions"] == ["inventory.view"]  # Role label never bypasses grants.
    assert user["mustChangePassword"]
    sign_in(client, "nhanvien01")
    assert client.get("/api/pages/inventory").status_code == 403  # Must change first.
    result = write(client, "POST", "/api/auth/change-password", {"currentPassword": TEST_PASSWORD, "newPassword": "A-New-Password-For-Test!"})
    assert result.status_code == 200
    assert client.get("/api/pages/inventory").status_code == 200
    assert client.get("/api/users").status_code == 403
    assert client.get("/api/pages/monitoring", headers={"X-Permissions": "monitoring.view", "X-Role": "super_admin"}).status_code == 403


def test_account_without_role_or_permissions_is_deny_by_default(client):
    sign_in(client)
    result = write(client, "POST", "/api/users", {"username": "noaccess", "displayName": "Chưa có quyền", "password": TEST_PASSWORD})
    assert result.status_code == 201 and result.json()["user"]["permissions"] == []


@pytest.mark.parametrize("permissions", [["not-a-permission"], ["inventory.edit"], ["inventory.view", "inventory.view"]])
def test_invalid_grants_are_rejected(client, permissions):
    sign_in(client)
    result = write(client, "PATCH", "/api/users/4/permissions", {"permissions": permissions})
    assert result.status_code == 422


def test_revoking_a_grant_applies_to_existing_session_immediately(client, app):
    sign_in(client)
    with TestClient(app, base_url=ORIGIN) as warehouse:
        sign_in(warehouse, "warehouse")
        assert warehouse.get("/api/inventory?mode=MOCK").status_code == 200
        assert write(client, "PATCH", "/api/users/4/permissions", {"permissions": []}).status_code == 200
        assert warehouse.get("/api/inventory?mode=MOCK").status_code == 403
        assert warehouse.get("/api/pages/inventory").status_code == 403
        assert warehouse.get("/api/auth/me").json()["user"]["permissions"] == []
        assert write(client, "PATCH", "/api/users/4/permissions", {"permissions": ["inventory.view"]}).status_code == 200
        assert warehouse.get("/api/inventory?mode=MOCK").status_code == 200


def test_lock_unlock_and_reset_revoke_all_old_sessions(client, app):
    sign_in(client)
    with TestClient(app, base_url=ORIGIN) as warehouse:
        sign_in(warehouse, "warehouse")
        old_cookie = warehouse.cookies.get("mp_session")
        assert write(client, "PATCH", "/api/users/4", {"active": False}).status_code == 200
        assert warehouse.get("/api/auth/me").status_code == 401
        assert warehouse.post("/api/auth/login", json={"username": "warehouse", "password": TEST_PASSWORD}, headers={"Origin": ORIGIN}).status_code == 401
        assert write(client, "PATCH", "/api/users/4", {"active": True}).status_code == 200
        warehouse.cookies.set("mp_session", old_cookie)
        assert warehouse.get("/api/auth/me").status_code == 401
        warehouse.cookies.clear()
        sign_in(warehouse, "warehouse")
        assert write(client, "POST", "/api/users/4/reset-password", {"password": "Temporary-New-Password!"}).status_code == 200
        assert warehouse.get("/api/auth/me").status_code == 401
        sign_in(warehouse, "warehouse", "Temporary-New-Password!")
        assert warehouse.get("/api/auth/me").json()["user"]["mustChangePassword"]
        assert warehouse.get("/api/pages/inventory").status_code == 403


def test_cannot_remove_or_lock_last_manager_even_with_role_change(client):
    sign_in(client)
    assert write(client, "PATCH", "/api/users/1/permissions", {"permissions": []}).status_code == 409
    assert write(client, "PATCH", "/api/users/1", {"active": False}).status_code == 409
    assert write(client, "PATCH", "/api/users/1", {"role": "warehouse", "permissions": ["inventory.view"]}).status_code == 409
    assert client.get("/api/auth/me").json()["user"]["permissions"]


def test_last_manager_guard_is_atomic_for_simultaneous_requests(app):
    store = app.state.store
    second = store.create_user("secondadmin", "Second Admin", TEST_PASSWORD, "super_admin", must_change=False)
    def revoke(user_id):
        try:
            store.update_user(user_id, actor=None, permissions=[])
            return 200
        except StoreError as error:
            return error.status
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(revoke, [1, second["id"]]))
    assert sorted(results) == [200, 409]
    assert sum(u["active"] and "users.manage" in u["permissions"] for u in store.list_users()) == 1


def test_csrf_origin_and_credential_spoofing_are_rejected(client):
    session = sign_in(client)
    assert client.patch("/api/users/4/permissions", json={"permissions": []}, headers={"Origin": ORIGIN}).status_code == 403
    assert client.patch("/api/users/4/permissions", json={"permissions": []}, headers={"Origin": ORIGIN, "X-CSRF-Token": "wrong"}).status_code == 403
    assert client.patch("/api/users/4/permissions", json={"permissions": []}, headers={"Origin": "https://evil.test", "X-CSRF-Token": session["csrfToken"]}).status_code == 403
    assert client.post("/api/auth/login", json={"username": "superadmin", "password": TEST_PASSWORD}).status_code == 403
    assert client.post("/api/auth/login", json={"username": "superadmin", "password": TEST_PASSWORD}, headers={"Origin": "https://evil.test"}).status_code == 403
    sign_in(client, "warehouse")
    assert write(client, "PATCH", "/api/users/4/permissions", {"permissions": ["users.manage"]}).status_code == 403


def test_session_rotation_expiry_and_cookie_flags(client, app):
    first = sign_in(client)
    token1 = client.cookies.get("mp_session")
    result = client.post("/api/auth/login", json={"username": "superadmin", "password": TEST_PASSWORD}, headers={"Origin": ORIGIN})
    token2 = client.cookies.get("mp_session")
    assert token1 != token2
    assert "HttpOnly" in result.headers["set-cookie"] and "SameSite=lax" in result.headers["set-cookie"]
    assert first["csrfToken"] != result.json()["csrfToken"]
    assert app.state.store.session(token1) is None
    with app.state.store.connection(write=True) as db:
        db.execute("UPDATE sessions SET expires_at=?", (int(time.time())-1,))
    assert client.get("/api/auth/me").status_code == 401


def test_production_requires_https_and_secure_host_cookie(tmp_path):
    with pytest.raises(ValueError):
        Settings(environment="production", public_origin="http://cloud.example.com", database=tmp_path / "auth.db")
    with pytest.raises(ValueError):
        Settings(public_origin="http://0.0.0.0:8080")
    with pytest.raises(ValueError):
        Settings(environment="production", public_origin="https://cloud.example.com", database=Settings().static_root / "auth.db")
    settings = Settings(environment="production", public_origin="https://cloud.example.com", database=tmp_path / "auth.sqlite3")
    application = create_app(settings)
    application.state.store.create_user("admin", "Admin", TEST_PASSWORD, "super_admin", must_change=False)
    with TestClient(application, base_url=settings.public_origin) as https:
        result = https.post("/api/auth/login", json={"username": "admin", "password": TEST_PASSWORD}, headers={"Origin": settings.public_origin})
        assert result.status_code == 200
        assert "__Host-mp_session=" in result.headers["set-cookie"] and "Secure" in result.headers["set-cookie"]
        assert "Domain=" not in result.headers["set-cookie"]
        assert https.get("/api/auth/me").status_code == 200
    with TestClient(application, base_url="http://cloud.example.com") as http:
        assert http.post("/api/auth/login", json={"username": "admin", "password": TEST_PASSWORD}, headers={"Origin": settings.public_origin}).status_code == 400


def test_password_rules_reset_and_role_label_no_implicit_permissions(client):
    sign_in(client)
    result = write(client, "POST", "/api/users", {"username": "short", "displayName": "Short", "password": "secret"})
    assert result.status_code == 422
    assert "secret" not in result.text
    assert write(client, "PATCH", "/api/users/4", {"role": "super_admin"}).status_code == 200
    sign_in(client, "warehouse")
    assert client.get("/api/users").status_code == 403


def test_demo_edits_are_permission_guarded_and_live_write_not_invented(client):
    sign_in(client, "warehouse")
    assert write(client, "PATCH", "/api/inventory/SP001?mode=MOCK", {"quantity": 50}).status_code == 403
    sign_in(client)
    assert write(client, "PATCH", "/api/users/4/permissions", {"permissions": ["inventory.view", "inventory.edit"]}).status_code == 200
    sign_in(client, "warehouse")
    assert write(client, "PATCH", "/api/inventory/SP001?mode=MOCK", {"quantity": 50}).status_code == 200
    assert client.get("/api/inventory?mode=MOCK").json()["items"][0]["quantity"] == 50
    assert write(client, "PATCH", "/api/inventory/SP001?mode=LIVE", {"quantity": 50}).status_code == 501
    assert write(client, "PATCH", "/api/inventory/SP001", {"quantity": -1}).status_code == 422


def test_static_server_does_not_expose_database_source_or_docs(client):
    for path in ["/backend/app.py", "/var/auth.sqlite3", "/README.md", "/.env", "/docs", "/openapi.json", "/assets/../backend/app.py"]:
        assert client.get(path).status_code == 404
    assert client.get("/").status_code == 200
    assert client.get("/assets/js/app.js").status_code == 200


@pytest.mark.parametrize("path,allowed", [("/", True), ("/assets/css/style.css", True), ("/var/auth.sqlite3", False), ("/backend/app.py", False), ("/README.md", False), ("/assets/../backend/app.py", False), ("/assets/%2e%2e/backend/app.py", False), ("/assets/", False)])
def test_static_showcase_helper_also_whitelists_only_public_files(path, allowed):
    from scripts.serve_demo import StaticOnly
    from types import SimpleNamespace
    assert StaticOnly.allowed(SimpleNamespace(path=path)) is allowed


def test_live_disabled_by_server_even_if_client_changes_config(client):
    sign_in(client)
    assert client.get("/api/inventory?mode=LIVE").status_code == 503
    assert client.get("/api/pages/inventory?mode=LIVE").status_code == 503


def test_login_throttling_and_generic_errors(client, app):
    for _ in range(app.state.settings.login_limit):
        result = client.post("/api/auth/login", json={"username": "unknown", "password": "wrong"}, headers={"Origin": ORIGIN})
        assert result.status_code == 401
    assert client.post("/api/auth/login", json={"username": "superadmin", "password": "wrong"}, headers={"Origin": ORIGIN}).status_code == 429


def test_revoked_manager_cannot_mutate_through_store_race(app):
    store = app.state.store
    second = store.create_user("anotheradmin", "Another", TEST_PASSWORD, "super_admin", must_change=False)
    store.update_user(second["id"], actor=1, permissions=[])
    with pytest.raises(StoreError) as result:
        store.create_user("sneaky", "Sneaky", TEST_PASSWORD, "super_admin", actor=second["id"])
    assert result.value.status == 403


def test_live_gateway_preserves_backend_contract_and_rechecks_permission(app, monkeypatch):
    import httpx
    application = create_app(replace(app.state.settings, live_enabled=True))
    original_client = httpx.Client
    calls = []
    def handler(request):
        calls.append(str(request.url))
        if request.url.path == "/health":
            return httpx.Response(200, json={"status": "ok", "location": "on-premises"})
        return httpx.Response(200, json={"source": "on-premises", "items": [{"code": "SP001", "name": "Laptop van phong", "quantity": 42, "internalSecret": "do-not-forward"}]})
    with TestClient(application, base_url=ORIGIN) as client:
        sign_in(client)
        def local_upstream(**kwargs):
            return original_client(**kwargs, transport=httpx.MockTransport(handler))
        monkeypatch.setattr("backend.app.httpx.Client", local_upstream)
        assert client.get("/api/health").json() == {"status": "ok", "location": "on-premises"}
        data = client.get("/api/inventory").json()
        assert data == {"source": "on-premises", "items": [{"code": "SP001", "name": "Laptop van phong", "quantity": 42}]}
        sign_in(client, "itadmin")
        before = len(calls)
        assert client.get("/api/inventory").status_code == 403
        assert len(calls) == before


@pytest.mark.parametrize("payload", [
    {"source": "on-premises", "items": [{"code": "A", "name": "A", "quantity": -1}]},
    {"source": "on-premises", "items": [{"code": "A", "name": "A", "quantity": True}]},
    {"source": "on-premises", "items": [{"code": "A", "name": "A", "quantity": 1}] * 2},
    {"source": "cloud", "items": []},
])
def test_invalid_live_upstream_never_falls_back_to_demo(app, monkeypatch, payload):
    import httpx
    application = create_app(replace(app.state.settings, live_enabled=True))
    original_client = httpx.Client
    with TestClient(application, base_url=ORIGIN) as client:
        sign_in(client)
        monkeypatch.setattr("backend.app.httpx.Client", lambda **kwargs: original_client(**kwargs, transport=httpx.MockTransport(lambda request: httpx.Response(200, json=payload))))
        assert client.get("/api/inventory").status_code == 502
        result = client.get("/api/pages/inventory?mode=LIVE").json()
        assert result["items"] is None and result["errors"]
