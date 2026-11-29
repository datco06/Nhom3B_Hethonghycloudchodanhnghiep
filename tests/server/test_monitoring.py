import json
from datetime import datetime, timezone

from backend.app import _build_monitoring_summary, _infrastructure_status
from conftest import sign_in


def test_monitoring_summary_requires_login(client):
    assert client.get("/api/monitoring/summary").status_code == 401


def test_monitoring_summary_requires_monitoring_permission(client):
    sign_in(client, "warehouse")
    result = client.get("/api/monitoring/summary")
    assert result.status_code == 403
    assert result.json()["detail"] == "Bạn không có quyền truy cập chức năng này"


def test_monitoring_summary_returns_real_shape_and_uses_short_cache(client, app, monkeypatch):
    sign_in(client)
    calls = []
    monkeypatch.setattr("backend.app._host_metrics", lambda: {
        "cpu_percent": 42.5,
        "memory": {"used_bytes": 40, "total_bytes": 100, "used_percent": 40.0},
        "disk": {"used_bytes": 50, "total_bytes": 100, "used_percent": 50.0},
        "uptime_seconds": 120,
        "uptime": "0d 00h 02m",
    })
    monkeypatch.setattr("backend.app._service_status", lambda service: "running")

    def probe(_settings, path):
        calls.append(path)
        return {"status": "online", "http_status": 200, "latency_ms": 12.3,
                "checked_at": "2026-11-19T00:00:00+00:00", "detail": "API phản hồi hợp lệ."}

    monkeypatch.setattr("backend.app._probe_upstream", probe)
    first = client.get("/api/monitoring/summary")
    second = client.get("/api/monitoring/summary")
    assert first.status_code == second.status_code == 200
    body = first.json()
    assert body["ok"] is True
    assert body["ec2"]["cpu_percent"] == 42.5
    assert body["services"] == {"nginx": {"status": "running"}, "fastapi": {"status": "running"}}
    assert body["on_premises"]["status"] == "online"
    assert body["inventory_api"]["status"] == "online"
    assert calls == ["/health", "/inventory"]


def test_monitoring_distinguishes_timeout_and_upstream_403(client, monkeypatch):
    sign_in(client)
    monkeypatch.setattr("backend.app._host_metrics", lambda: {
        "cpu_percent": 91.0,
        "memory": {"used_bytes": 91, "total_bytes": 100, "used_percent": 91.0},
        "disk": {"used_bytes": 81, "total_bytes": 100, "used_percent": 81.0},
        "uptime_seconds": 1,
        "uptime": "0d 00h 00m",
    })
    monkeypatch.setattr("backend.app._service_status", lambda _service: "unknown")

    def probe(_settings, path):
        if path == "/health":
            return {"status": "offline", "http_status": None, "latency_ms": 3000,
                    "checked_at": "2026-11-19T00:00:00+00:00", "detail": "Không phản hồi qua WireGuard trong thời gian chờ."}
        return {"status": "error", "http_status": 403, "latency_ms": 15,
                "checked_at": "2026-11-19T00:00:00+00:00", "detail": "API nội bộ từ chối xác thực (HTTP 403)."}

    monkeypatch.setattr("backend.app._probe_upstream", probe)
    result = client.get("/api/monitoring/summary")
    assert result.status_code == 200
    body = result.json()
    assert body["on_premises"]["status"] == "offline"
    assert body["inventory_api"]["status"] == "error"
    assert body["inventory_api"]["http_status"] == 403
    assert "API key" not in result.text
    assert body["ec2"]["cpu_percent"] == 91.0
    assert body["services"]["nginx"]["status"] == "unknown"


def test_monitoring_builder_does_not_expose_upstream_payload(monkeypatch, app):
    monkeypatch.setattr("backend.app._host_metrics", lambda: {
        "cpu_percent": 1.0, "memory": {"used_bytes": 1, "total_bytes": 2, "used_percent": 50.0},
        "disk": {"used_bytes": 1, "total_bytes": 2, "used_percent": 50.0},
        "uptime_seconds": 1, "uptime": "0d 00h 00m",
    })
    monkeypatch.setattr("backend.app._service_status", lambda _service: "running")
    monkeypatch.setattr("backend.app._probe_upstream", lambda _settings, _path: {
        "status": "online", "http_status": 200, "latency_ms": 1,
        "checked_at": "2026-11-19T00:00:00+00:00", "detail": "API phản hồi hợp lệ.",
    })
    result = _build_monitoring_summary(app.state.settings)
    assert "upstream_api_key" not in str(result)
    assert "items" not in str(result)


def test_infrastructure_status_reads_observer_snapshot(tmp_path, monkeypatch):
    snapshot = tmp_path / "status.json"
    snapshot.write_text(json.dumps({
        "checkedAt": "2026-11-19T00:00:00+00:00",
        "cloud": {"nginx": "active", "gateway": "active"},
        "vpn": {"interface": "active", "peers": {"10.77.0.3": {
            "handshakeAt": datetime.now(timezone.utc).isoformat(),
            "rxBytes": 10, "txBytes": 20,
        }}},
        "upload": {"timer": "active", "success": {"name": "inventory_20261119_020001.db"}},
    }), encoding="utf-8")
    monkeypatch.setattr("backend.app.OBSERVATION_STATUS_PATH", snapshot)
    result = _infrastructure_status()
    assert result["cloud"]["status"] == "online"
    assert result["vpn"]["status"] == "online"
    assert result["backup"]["status"] == "scheduled"
