import json
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

from fastapi.testclient import TestClient
import httpx

from backend.app import create_app
from backend.settings import Settings


ORIGIN = "http://127.0.0.1:8080"
API_KEY = "test-revenue-onprem-key"
PASSWORD = "TestOnly-StrongPassword-2026!"


class RevenueHandler(BaseHTTPRequestHandler):
    mode = "success"
    requests = []

    def _json(self, status, payload):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _record(self, payload=None):
        self.__class__.requests.append((self.command, self.path, self.headers.get("X-API-Key"), payload))

    def _guard(self):
        if self.headers.get("X-API-Key") != API_KEY:
            self._json(403, {"detail": "denied"})
            return False
        if self.__class__.mode == "unsupported":
            self._json(501, {"detail": "not implemented"})
            return False
        if self.__class__.mode == "forbidden":
            self._json(403, {"detail": "denied"})
            return False
        return True

    def do_GET(self):
        self._record()
        if not self._guard():
            return
        parsed = urlsplit(self.path)
        query = parse_qs(parsed.query)
        if parsed.path == "/revenue/report":
            if self.__class__.mode == "invalid":
                self._json(200, {"ok": True})
                return
            empty = self.__class__.mode == "empty"
            self._json(200, {
                "period": {"from": query.get("from", ["2026-11-01"])[0], "to": query.get("to", ["2026-11-20"])[0]},
                "total_order_value": 0 if empty else 30_000_000,
                "recognized_revenue": 0 if empty else 30_000_000,
                "collected_amount": 0 if empty else 25_000_000,
                "refund_amount": 0 if empty else 5_000_000,
                "orders_count": 0 if empty else 1,
                "daily": [] if empty else [{"date": "2026-11-18", "recognized_revenue": 30_000_000, "collected_amount": 25_000_000}],
            })
            return
        if parsed.path == "/revenue/orders":
            self._json(200, {"items": [] if self.__class__.mode == "empty" else [{
                "order_id": "SO-20261118-0001", "customer_name": "Khách A", "status": "CONFIRMED",
                "total_value": 30_000_000, "recognized_revenue": 30_000_000, "collected_amount": 25_000_000,
                "refund_amount": 5_000_000, "occurred_at": "2026-11-18T10:00:00Z",
            }], "total": 0 if self.__class__.mode == "empty" else 1,
                         "limit": int(query.get("limit", [20])[0]), "offset": int(query.get("offset", [0])[0])})
            return
        self._json(404, {"detail": "not found"})

    def do_POST(self):
        length = int(self.headers.get("Content-Length", "0"))
        payload = json.loads(self.rfile.read(length) or b"{}")
        self._record(payload)
        if not self._guard():
            return
        if self.path == "/revenue/orders":
            total = sum(item["quantity"] * item["unit_price"] for item in payload["items"])
            self._json(200, {"ok": True, "order_id": payload["order_id"], "status": payload["status"],
                             "total_value": total, "recognized_revenue": total if payload["status"] == "CONFIRMED" else 0,
                             "collected_amount": 0, "refund_amount": 0, "created_at": "2026-11-18T10:00:00Z"})
            return
        if self.path == "/revenue/payments":
            self._json(200, {"ok": True, "payment_id": payload["payment_id"], "order_id": payload["order_id"],
                             "amount": payload["amount"], "status": "CONFIRMED", "created_at": "2026-11-18T10:01:00Z"})
            return
        if self.path == "/revenue/refunds":
            self._json(200, {"ok": True, "refund_id": payload["refund_id"], "order_id": payload["order_id"],
                             "amount": payload["amount"], "status": "REFUNDED", "created_at": "2026-11-18T10:02:00Z"})
            return
        self._json(404, {"detail": "not found"})

    def log_message(self, *_):
        pass


def make_client(tmp_path):
    upstream = ThreadingHTTPServer(("127.0.0.1", 0), RevenueHandler)
    thread = threading.Thread(target=upstream.serve_forever, daemon=True)
    thread.start()
    settings = Settings(database=tmp_path / "auth.sqlite3", public_origin=ORIGIN,
                        upstream_origin=f"http://127.0.0.1:{upstream.server_port}",
                        upstream_api_key=API_KEY, live_enabled=True, login_limit=100)
    app = create_app(settings)
    for username, role in [("director", "director"), ("accountant", "accountant"),
                           ("sales", "sales"), ("warehouse", "warehouse")]:
        app.state.store.create_user(username, username.title(), PASSWORD, role, must_change=False)
    return TestClient(app, base_url=ORIGIN), upstream


def login(client, username):
    result = client.post("/api/auth/login", json={"username": username, "password": PASSWORD}, headers={"Origin": ORIGIN})
    assert result.status_code == 200, result.text
    return result.json()["csrfToken"]


def post(client, path, payload, csrf):
    return client.post(path, json=payload, headers={"Origin": ORIGIN, "X-CSRF-Token": csrf})


def test_revenue_gateway_forwards_live_data_and_enforces_roles(tmp_path):
    RevenueHandler.mode = "success"
    RevenueHandler.requests = []
    client, upstream = make_client(tmp_path)
    try:
        director_csrf = login(client, "director")
        report = client.get("/api/revenue/report?from=2026-11-01&to=2026-11-20")
        assert report.status_code == 200
        assert report.json()["recognized_revenue"] == 30_000_000
        orders = client.get("/api/revenue/orders?limit=20&offset=0")
        assert orders.status_code == 200 and orders.json()["total"] == 1

        sales = TestClient(client.app, base_url=ORIGIN)
        sales_csrf = login(sales, "sales")
        order = post(sales, "/api/revenue/orders", {
            "order_id": "SO-20261118-0002", "customer_name": "Khách B",
            "occurred_at": "2026-11-18T11:00:00Z", "status": "CONFIRMED",
            "items": [{"product_code": "SP001", "quantity": 2, "unit_price": 15_000_000}],
        }, sales_csrf)
        assert order.status_code == 201 and order.json()["total_value"] == 30_000_000
        assert sales.get("/api/revenue/report?from=2026-11-01&to=2026-11-20").status_code == 403

        accountant = TestClient(client.app, base_url=ORIGIN)
        accountant_csrf = login(accountant, "accountant")
        payment = post(accountant, "/api/revenue/payments", {
            "payment_id": "PAY-20261118-0001", "order_id": "SO-20261118-0001",
            "amount": 25_000_000, "paid_at": "2026-11-18T12:00:00Z", "method": "BANK_TRANSFER",
        }, accountant_csrf)
        refund = post(accountant, "/api/revenue/refunds", {
            "refund_id": "REF-20261118-0001", "order_id": "SO-20261118-0001",
            "amount": 5_000_000, "refunded_at": "2026-11-18T13:00:00Z", "reason": "Khách trả hàng",
        }, accountant_csrf)
        assert payment.status_code == 201 and refund.status_code == 201
        assert post(accountant, "/api/revenue/orders", {
            "order_id": "SO-20261118-0003", "customer_name": "X", "occurred_at": "2026-11-18T14:00:00Z",
            "items": [{"product_code": "SP001", "quantity": 1, "unit_price": 100}],
        }, accountant_csrf).status_code == 403
        assert client.get("/api/revenue/report?from=2026-11-01&to=2026-11-20", headers={"X-CSRF-Token": director_csrf}).status_code == 200
        assert all(key == API_KEY for _, _, key, _ in RevenueHandler.requests)
        assert all("10.77.0.3" not in json.dumps(payload) for _, _, _, payload in RevenueHandler.requests)
    finally:
        upstream.shutdown()
        upstream.server_close()


def test_revenue_gateway_handles_csrf_validation_and_upstream_contract_errors(tmp_path):
    RevenueHandler.mode = "success"
    client, upstream = make_client(tmp_path)
    try:
        csrf = login(client, "sales")
        body = {"order_id": "SO-20261118-0004", "customer_name": "X", "occurred_at": "2026-11-18T14:00:00Z",
                "items": [{"product_code": "SP001", "quantity": 1, "unit_price": 100}]}
        assert post(client, "/api/revenue/orders", body, "wrong").status_code == 403
        assert post(client, "/api/revenue/orders", {**body, "items": []}, csrf).status_code == 422
        RevenueHandler.mode = "unsupported"
        assert post(client, "/api/revenue/orders", body, csrf).status_code == 501
        RevenueHandler.mode = "forbidden"
        assert client.get("/api/revenue/report?from=2026-11-01&to=2026-11-20").status_code == 403  # sales RBAC first
        director = TestClient(client.app, base_url=ORIGIN)
        login(director, "director")
        assert director.get("/api/revenue/report?from=2026-11-20&to=2026-11-01").status_code == 422
        assert director.get("/api/revenue/report?from=2026-11-01&to=2026-11-20").status_code == 502
        RevenueHandler.mode = "invalid"
        assert director.get("/api/revenue/report?from=2026-11-01&to=2026-11-20").status_code == 502
    finally:
        upstream.shutdown()
        upstream.server_close()


def test_revenue_empty_period_is_real_empty_not_mock_data(tmp_path):
    RevenueHandler.mode = "empty"
    client, upstream = make_client(tmp_path)
    try:
        login(client, "accountant")
        report = client.get("/api/revenue/report?from=2026-12-01&to=2026-12-31")
        orders = client.get("/api/revenue/orders?from=2026-12-01&to=2026-12-31")
        assert report.status_code == 200 and report.json()["orders_count"] == 0
        assert report.json()["daily"] == [] and report.json()["recognized_revenue"] == 0
        assert orders.status_code == 200 and orders.json()["items"] == [] and orders.json()["total"] == 0
    finally:
        upstream.shutdown()
        upstream.server_close()


def test_revenue_gateway_distinguishes_vpn_timeout_from_upstream_auth_error(tmp_path):
    RevenueHandler.mode = "success"
    client, upstream = make_client(tmp_path)
    try:
        login(client, "director")

        class TimeoutClient:
            def __enter__(self):
                return self

            def __exit__(self, *_):
                return False

            def request(self, *_args, **_kwargs):
                raise httpx.ReadTimeout("VPN timeout")

        with patch("backend.app.httpx.Client", return_value=TimeoutClient()):
            assert client.get("/api/revenue/report?from=2026-11-01&to=2026-11-20").status_code == 504

        class OfflineClient(TimeoutClient):
            def request(self, *_args, **_kwargs):
                raise httpx.ConnectError("WireGuard unavailable")

        with patch("backend.app.httpx.Client", return_value=OfflineClient()):
            assert client.get("/api/revenue/report?from=2026-11-01&to=2026-11-20").status_code == 503
    finally:
        upstream.shutdown()
        upstream.server_close()
