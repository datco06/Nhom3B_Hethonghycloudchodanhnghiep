import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch

from fastapi.testclient import TestClient
import httpx

from backend.app import create_app
from backend.settings import Settings


ORIGIN = "http://127.0.0.1:8080"
API_KEY = "test-onprem-key"


class UpstreamHandler(BaseHTTPRequestHandler):
    requests = []
    mode = "success"

    def _json(self, status, payload):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        self.__class__.requests.append((self.command, self.path, self.headers.get("X-API-Key"), None))
        if self.headers.get("X-API-Key") != API_KEY:
            self._json(403, {"detail": "denied"})
            return
        if self.path.startswith("/inventory/transactions"):
            self._json(200, {"items": [{
                "transaction_id": "EXP-20261118-0001", "type": "EXPORT", "product_code": "SP001",
                "product_name": "Product 001", "quantity": 5, "before_quantity": 50,
                "after_quantity": 45, "performed_by": "warehouse", "created_at": "2026-11-18T10:05:00Z",
            }], "total": 1, "limit": 20, "offset": 0})
            return
        if self.path == "/inventory":
            self._json(200, {"source": "on-premises", "items": [{"code": "SP001", "name": "Product 001", "quantity": 40}]})
            return
        self._json(200, {"status": "ok", "location": "on-premises"})

    def do_POST(self):
        length = int(self.headers.get("Content-Length", "0"))
        payload = json.loads(self.rfile.read(length) or b"{}")
        self.__class__.requests.append((self.command, self.path, self.headers.get("X-API-Key"), payload))
        if self.headers.get("X-API-Key") != API_KEY:
            self._json(403, {"detail": "denied"})
            return
        if self.__class__.mode == "unsupported":
            self._json(501, {"detail": "not implemented"})
            return
        if self.__class__.mode == "invalid":
            self._json(200, {"ok": True, "transaction_id": "wrong"})
            return
        before = 40
        after = before + payload["quantity"] if self.path.endswith("/import") else before - payload["quantity"]
        self._json(200, {
            "ok": True,
            "transaction_id": payload["transaction_id"],
            "product_code": payload["product_code"],
            "type": "IMPORT" if self.path.endswith("/import") else "EXPORT",
            "quantity": payload["quantity"],
            "before_quantity": before,
            "after_quantity": after,
            "created_at": "2026-11-18T10:00:00Z",
        })

    def log_message(self, *_):
        pass


def make_client(tmp_path):
    upstream = ThreadingHTTPServer(("127.0.0.1", 0), UpstreamHandler)
    thread = threading.Thread(target=upstream.serve_forever, daemon=True)
    thread.start()
    settings = Settings(
        database=tmp_path / "auth.sqlite3",
        public_origin=ORIGIN,
        upstream_origin=f"http://127.0.0.1:{upstream.server_port}",
        upstream_api_key=API_KEY,
        live_enabled=True,
        login_limit=100,
    )
    app = create_app(settings)
    app.state.store.create_user("superadmin", "Super Admin", "TestOnly-StrongPassword-2026!", "super_admin", must_change=False)
    app.state.store.create_user("warehouse", "Warehouse", "TestOnly-StrongPassword-2026!", "warehouse", must_change=False)
    client = TestClient(app, base_url=ORIGIN)
    return client, app, upstream


def login(client, username="superadmin"):
    response = client.post("/api/auth/login", json={"username": username, "password": "TestOnly-StrongPassword-2026!"}, headers={"Origin": ORIGIN})
    assert response.status_code == 200, response.text
    return response.json()["csrfToken"]


def test_inventory_gateway_enforces_rbac_csrf_forwards_key_and_handles_contract(tmp_path):
    UpstreamHandler.requests = []
    UpstreamHandler.mode = "success"
    client, app, upstream = make_client(tmp_path)
    try:
        csrf = login(client)
        body = {
            "transaction_id": "IMP-20261118-0001",
            "product_code": "SP001",
            "quantity": 10,
            "supplier": "Supplier A",
            "note": "Restock",
        }
        missing_csrf = client.post("/api/inventory/import", json=body, headers={"Origin": ORIGIN})
        assert missing_csrf.status_code == 403
        invalid = client.post("/api/inventory/import", json={**body, "quantity": 0}, headers={"Origin": ORIGIN, "X-CSRF-Token": csrf})
        assert invalid.status_code == 422
        imported = client.post("/api/inventory/import", json=body, headers={"Origin": ORIGIN, "X-CSRF-Token": csrf})
        assert imported.status_code == 200
        assert imported.json()["after_quantity"] == 50
        assert any(path == "/inventory/import" and key == API_KEY for _, path, key, _ in UpstreamHandler.requests)
        with app.state.store.connection() as db:
            assert db.execute("SELECT action FROM audit WHERE action='inventory.import'").fetchone()

        history = client.get("/api/inventory/transactions?limit=20&offset=0")
        assert history.status_code == 200
        assert history.json()["items"][0]["transaction_id"] == "EXP-20261118-0001"

        warehouse = TestClient(app, base_url=ORIGIN)
        login(warehouse, "warehouse")
        denied = warehouse.post("/api/inventory/export", json={"transaction_id": "EXP-20261118-0001", "product_code": "SP001", "quantity": 1}, headers={"Origin": ORIGIN, "X-CSRF-Token": "forged"})
        assert denied.status_code == 403

        UpstreamHandler.mode = "unsupported"
        unsupported = client.post("/api/inventory/export", json={"transaction_id": "EXP-20261118-0002", "product_code": "SP001", "quantity": 1}, headers={"Origin": ORIGIN, "X-CSRF-Token": csrf})
        assert unsupported.status_code == 501
        assert "TV2" in unsupported.json()["detail"]
    finally:
        upstream.shutdown()
        upstream.server_close()


def test_inventory_gateway_maps_invalid_upstream_and_timeout(tmp_path):
    UpstreamHandler.requests = []
    UpstreamHandler.mode = "invalid"
    client, _, upstream = make_client(tmp_path)
    try:
        csrf = login(client)
        payload = {"transaction_id": "EXP-20261118-0003", "product_code": "SP001", "quantity": 1}
        invalid = client.post("/api/inventory/export", json=payload, headers={"Origin": ORIGIN, "X-CSRF-Token": csrf})
        assert invalid.status_code == 502

        class TimeoutClient:
            def __enter__(self):
                return self

            def __exit__(self, *_):
                return False

            def post(self, *_args, **_kwargs):
                raise httpx.ReadTimeout("fixture timeout")

        with patch("backend.app.httpx.Client", return_value=TimeoutClient()):
            timeout = client.post("/api/inventory/export", json=payload, headers={"Origin": ORIGIN, "X-CSRF-Token": csrf})
        assert timeout.status_code == 504
    finally:
        upstream.shutdown()
        upstream.server_close()
