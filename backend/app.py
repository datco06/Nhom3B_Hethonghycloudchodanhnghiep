"""Authentication + authorization gateway. Never proxy On-Premises around this app."""
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Annotated, Literal
import copy
import json
import os
import secrets
import shutil
import subprocess
import threading
import time
from concurrent.futures import ThreadPoolExecutor

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, SecretStr, StrictBool
from starlette.middleware.trustedhost import TrustedHostMiddleware
import httpx

try:
    import psutil
except ImportError:  # pragma: no cover - production installs psutil
    psutil = None

from .settings import Settings
from .store import Store, StoreError

FORBIDDEN = "Bạn không có quyền truy cập chức năng này"
Username = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_.-]{3,40}$")]
Password = Annotated[SecretStr, Field(min_length=12, max_length=128)]
Permissions = Annotated[list[str], Field(max_length=16)]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Login(Input):
    username: Annotated[str, Field(min_length=1, max_length=40)]
    password: Annotated[SecretStr, Field(min_length=1, max_length=128)]


class NewUser(Input):
    username: Username
    displayName: Annotated[str, Field(min_length=1, max_length=100)]
    password: Password
    role: str = "custom"
    permissions: Permissions | None = None


class UserUpdate(Input):
    role: str | None = None
    active: StrictBool | None = None
    displayName: Annotated[str, Field(min_length=1, max_length=100)] | None = None
    permissions: Permissions | None = None


class PermissionUpdate(Input):
    permissions: Permissions
    role: str | None = None


class PasswordReset(Input):
    password: Password


class PasswordChange(Input):
    currentPassword: Annotated[SecretStr, Field(min_length=1, max_length=128)]
    newPassword: Password


class InventoryUpdate(Input):
    quantity: Annotated[int, Field(strict=True, ge=0, le=1_000_000_000)]


TransactionId = Annotated[str, Field(pattern=r"^(IMP|EXP)-[A-Za-z0-9-]{4,56}$", max_length=64)]
ProductCode = Annotated[str, Field(pattern=r"^[A-Za-z0-9][A-Za-z0-9_.-]{0,39}$", max_length=40)]
TransactionQuantity = Annotated[int, Field(strict=True, gt=0, le=1_000_000_000)]

MONITORING_CACHE_SECONDS = 5
MONITORED_SERVICES = {"nginx": "nginx", "fastapi": "minh-phat-auth"}
OBSERVATION_STATUS_PATH = Path("/run/minhphat-observe/status.json")


def _utc_now():
    return datetime.now(timezone.utc).isoformat()


def _human_uptime(seconds):
    seconds = max(0, int(seconds))
    days, remainder = divmod(seconds, 86400)
    hours, remainder = divmod(remainder, 3600)
    minutes, _ = divmod(remainder, 60)
    return f"{days}d {hours:02d}h {minutes:02d}m"


def _host_metrics():
    """Read local host metrics without invoking a shell or requiring sudo."""
    if psutil is not None:
        memory = psutil.virtual_memory()
        disk = psutil.disk_usage(os.path.abspath(os.sep))
        uptime_seconds = max(0, time.time() - psutil.boot_time())
        cpu_percent = float(psutil.cpu_percent(interval=0.05))
    else:  # A small Linux fallback keeps local tests usable before dependencies install.
        memory_total = os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")
        memory_available = os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_AVPHYS_PAGES")
        disk = shutil.disk_usage(os.path.abspath(os.sep))
        memory = type("Memory", (), {"total": memory_total, "available": memory_available})()
        try:
            with open("/proc/uptime", encoding="ascii") as proc_uptime:
                uptime_seconds = float(proc_uptime.read().split()[0])
        except (OSError, ValueError, IndexError):
            uptime_seconds = 0
        try:
            with open("/proc/loadavg", encoding="ascii") as loadavg:
                load = float(loadavg.read().split()[0])
            cpu_percent = min(100.0, max(0.0, load * 100 / max(1, os.cpu_count() or 1)))
        except (OSError, ValueError, IndexError):
            cpu_percent = 0.0
    memory_used = max(0, memory.total - memory.available)
    return {
        "cpu_percent": round(min(100.0, max(0.0, cpu_percent)), 1),
        "memory": {
            "used_bytes": memory_used,
            "total_bytes": memory.total,
            "used_percent": round(memory_used * 100 / memory.total, 1) if memory.total else 0.0,
        },
        "disk": {
            "used_bytes": disk.used,
            "total_bytes": disk.total,
            "used_percent": round(disk.used * 100 / disk.total, 1) if disk.total else 0.0,
        },
        "uptime_seconds": int(uptime_seconds),
        "uptime": _human_uptime(uptime_seconds),
    }


def _service_status(service_name):
    """Check only an allow-listed systemd unit; never accepts a user command."""
    try:
        result = subprocess.run(
            ["systemctl", "is-active", service_name],
            check=False,
            capture_output=True,
            text=True,
            timeout=2,
        )
    except (OSError, subprocess.SubprocessError):
        return "unknown"
    state = result.stdout.strip().lower()
    if state == "active":
        return "running"
    if state in {"inactive", "failed", "deactivating", "dead"}:
        return "stopped"
    return "unknown"


def _read_observation_status():
    """Read the root-collected, least-privilege infrastructure snapshot."""
    try:
        payload = json.loads(OBSERVATION_STATUS_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError, TypeError):
        return {}
    return payload if isinstance(payload, dict) else {}


def _infrastructure_status():
    """Normalize fixed observer data for the dashboard without exposing secrets."""
    observed = _read_observation_status()
    cloud = observed.get("cloud") if isinstance(observed.get("cloud"), dict) else {}
    vpn = observed.get("vpn") if isinstance(observed.get("vpn"), dict) else {}
    peers = vpn.get("peers") if isinstance(vpn.get("peers"), dict) else {}
    peer = peers.get("10.77.0.3") if isinstance(peers.get("10.77.0.3"), dict) else {}
    handshake_at = peer.get("handshakeAt")
    vpn_status = "unknown"
    if vpn.get("interface") == "inactive":
        vpn_status = "offline"
    elif vpn.get("interface") == "active" and handshake_at:
        try:
            handshake = datetime.fromisoformat(handshake_at.replace("Z", "+00:00"))
            if handshake.tzinfo is None:
                handshake = handshake.replace(tzinfo=timezone.utc)
            vpn_status = "online" if (datetime.now(timezone.utc) - handshake).total_seconds() <= 180 else "stale"
        except (TypeError, ValueError):
            vpn_status = "unknown"
    nginx_ok = cloud.get("nginx") == "active"
    gateway_ok = cloud.get("gateway") == "active"
    upload = observed.get("upload") if isinstance(observed.get("upload"), dict) else {}
    return {
        "checked_at": observed.get("checkedAt"),
        "cloud": {"status": "online" if nginx_ok and gateway_ok else "degraded" if nginx_ok or gateway_ok else "unknown"},
        "vpn": {
            "status": vpn_status,
            "interface": vpn.get("interface", "unknown"),
            "peer": "10.77.0.3",
            "handshake_at": handshake_at,
            "rx_bytes": peer.get("rxBytes"),
            "tx_bytes": peer.get("txBytes"),
        },
        "backup": {
            "status": "scheduled" if upload.get("timer") == "active" else "unknown",
            "timer": upload.get("timer", "unknown"),
            "last_success": upload.get("success"),
            "last_failure": upload.get("failure"),
        },
    }


def _probe_upstream(settings, path):
    """Probe fixed On-Premises endpoints and preserve offline vs API errors."""
    checked_at = _utc_now()
    started = time.perf_counter()
    result = {
        "status": "error",
        "http_status": None,
        "latency_ms": None,
        "checked_at": checked_at,
        "detail": "Chưa kiểm tra được API nội bộ.",
    }
    if not settings.upstream_api_key:
        result["detail"] = "API key nội bộ chưa được cấu hình trên gateway."
        result["latency_ms"] = 0
        return result
    headers = {"Accept": "application/json", "X-API-Key": settings.upstream_api_key}
    try:
        with httpx.Client(timeout=3, follow_redirects=False, trust_env=False) as client:
            response = client.get(settings.upstream_origin + path, headers=headers)
        result["http_status"] = response.status_code
        result["latency_ms"] = round((time.perf_counter() - started) * 1000, 1)
        if response.status_code in {401, 403}:
            result["detail"] = f"API nội bộ từ chối xác thực (HTTP {response.status_code})."
            return result
        if response.status_code < 200 or response.status_code >= 300:
            result["detail"] = f"API nội bộ trả HTTP {response.status_code}."
            return result
        payload = response.json()
        if path == "/health":
            valid = isinstance(payload, dict) and payload.get("status") == "ok" and payload.get("location") == "on-premises"
        else:
            valid = isinstance(payload, dict) and payload.get("source") == "on-premises" and isinstance(payload.get("items"), list)
        if not valid:
            result["detail"] = "API nội bộ trả dữ liệu không đúng contract."
            return result
        result["status"] = "online"
        result["detail"] = "API phản hồi hợp lệ."
        return result
    except (httpx.TimeoutException, httpx.ConnectError):
        result["status"] = "offline"
        result["latency_ms"] = round((time.perf_counter() - started) * 1000, 1)
        result["detail"] = "Không phản hồi qua WireGuard trong thời gian chờ."
    except (httpx.HTTPError, ValueError, TypeError):
        result["latency_ms"] = round((time.perf_counter() - started) * 1000, 1)
        result["detail"] = "Không nhận được phản hồi hợp lệ từ API nội bộ."
    return result


def _build_monitoring_summary(settings):
    with ThreadPoolExecutor(max_workers=2) as pool:
        health_future = pool.submit(_probe_upstream, settings, "/health")
        inventory_future = pool.submit(_probe_upstream, settings, "/inventory")
        health = health_future.result()
        inventory = inventory_future.result()
    return {
        "ok": True,
        "measured_at": _utc_now(),
        "ec2": _host_metrics(),
        "services": {
            "nginx": {"status": _service_status(MONITORED_SERVICES["nginx"])},
            "fastapi": {"status": _service_status(MONITORED_SERVICES["fastapi"])},
        },
        "on_premises": health,
        "inventory_api": inventory,
        "infrastructure": _infrastructure_status(),
    }


class InventoryImport(Input):
    transaction_id: TransactionId
    product_code: ProductCode
    quantity: TransactionQuantity
    supplier: str | None = Field(default=None, max_length=120)
    note: str | None = Field(default=None, max_length=500)


class InventoryExport(Input):
    transaction_id: TransactionId
    product_code: ProductCode
    quantity: TransactionQuantity
    reference: str | None = Field(default=None, max_length=120)
    note: str | None = Field(default=None, max_length=500)


RevenueOrderId = Annotated[str, Field(pattern=r"^SO-[A-Za-z0-9-]{4,56}$", max_length=64)]
PaymentId = Annotated[str, Field(pattern=r"^PAY-[A-Za-z0-9-]{4,56}$", max_length=64)]
RefundId = Annotated[str, Field(pattern=r"^REF-[A-Za-z0-9-]{4,56}$", max_length=64)]
Money = Annotated[int, Field(strict=True, gt=0, le=10_000_000_000_000)]


class SalesOrderItem(Input):
    product_code: ProductCode
    quantity: TransactionQuantity
    unit_price: Money


class SalesOrderCreate(Input):
    order_id: RevenueOrderId
    customer_name: Annotated[str, Field(min_length=1, max_length=160)]
    occurred_at: datetime
    status: Literal["DRAFT", "CONFIRMED", "CANCELLED"] = "CONFIRMED"
    items: Annotated[list[SalesOrderItem], Field(min_length=1, max_length=100)]
    note: str | None = Field(default=None, max_length=500)


class PaymentConfirm(Input):
    payment_id: PaymentId
    order_id: RevenueOrderId
    amount: Money
    paid_at: datetime
    method: Annotated[str, Field(min_length=1, max_length=40)]


class RefundCreate(Input):
    refund_id: RefundId
    order_id: RevenueOrderId
    amount: Money
    refunded_at: datetime
    reason: Annotated[str, Field(min_length=1, max_length=500)]


def create_app(settings=None):
    settings = settings or Settings.from_env()
    store = Store(settings)
    app = FastAPI(title="Minh Phát Identity Gateway", docs_url=None, redoc_url=None, openapi_url=None)
    app.state.store, app.state.settings = store, settings
    # Limit concurrent memory-heavy password hashing in a micro-instance lab.
    password_lock = threading.Semaphore(2)
    monitoring_cache = {"expires_at": 0.0, "value": None}
    monitoring_cache_lock = threading.Lock()
    host = httpx.URL(settings.public_origin).host
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=[host])

    @app.exception_handler(StoreError)
    async def store_error(_request, error):
        return JSONResponse({"detail": error.message}, status_code=error.status)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_request, _error):
        # Never return validation inputs: they may contain passwords.
        return JSONResponse({"detail": "Thông tin gửi lên không hợp lệ. Kiểm tra tên đăng nhập, mật khẩu và các trường bắt buộc."}, status_code=422)

    @app.middleware("http")
    async def boundary(request, call_next):
        # Fail closed if local configuration is accidentally exposed through a
        # public reverse proxy, or production is reached without HTTPS.
        if request.url.path.startswith("/api/"):
            origin = request.headers.get("origin")
            fetch_site = request.headers.get("sec-fetch-site")
            if origin and origin != settings.public_origin:
                return JSONResponse({"detail": "Nguồn yêu cầu không được phép."}, status_code=403, headers={"Cache-Control": "no-store"})
            if fetch_site == "cross-site":
                return JSONResponse({"detail": "Nguồn yêu cầu không được phép."}, status_code=403, headers={"Cache-Control": "no-store"})
            if settings.secure_cookies and request.url.scheme != "https":
                return JSONResponse({"detail": "Đăng nhập và API chỉ hoạt động qua HTTPS."}, status_code=400, headers={"Cache-Control": "no-store"})
            if settings.environment == "local" and request.client and request.client.host not in {"127.0.0.1", "::1", "testclient"}:
                return JSONResponse({"detail": "Môi trường localhost không cho phép truy cập từ Internet."}, status_code=403, headers={"Cache-Control": "no-store"})
            if request.method not in {"GET", "HEAD", "OPTIONS"}:
                if origin != settings.public_origin:
                    return JSONResponse({"detail": "Yêu cầu thay đổi cần Origin hợp lệ."}, status_code=403, headers={"Cache-Control": "no-store"})
                if request.headers.get("content-type", "").split(";")[0] != "application/json":
                    return JSONResponse({"detail": "Yêu cầu phải dùng application/json."}, status_code=415, headers={"Cache-Control": "no-store"})
                try:
                    content_length = int(request.headers.get("content-length", "0"))
                except ValueError:
                    return JSONResponse({"detail": "Content-Length không hợp lệ."}, status_code=400)
                if content_length > 16384:
                    return JSONResponse({"detail": "Yêu cầu vượt kích thước cho phép."}, status_code=413, headers={"Cache-Control": "no-store"})
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["Referrer-Policy"] = "same-origin"
        response.headers["Cache-Control"] = "no-store" if request.url.path.startswith("/api/") else "no-cache"
        response.headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'"
        return response

    def authenticated(request: Request):
        session = store.session(request.cookies.get(settings.cookie_name))
        if not session:
            raise HTTPException(401, "Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.")
        user, csrf, expires = session
        request.state.csrf = csrf
        request.state.expires = expires
        if user["mustChangePassword"] and request.url.path not in {"/api/auth/me", "/api/auth/logout", "/api/auth/change-password"}:
            raise HTTPException(403, "Bạn cần đổi mật khẩu trước khi tiếp tục.")
        return user

    def csrf_guard(request: Request, user=Depends(authenticated)):
        supplied = request.headers.get("x-csrf-token", "")
        if not supplied or not secrets.compare_digest(supplied, request.state.csrf):
            raise HTTPException(403, "Mã CSRF không hợp lệ. Vui lòng tải lại phiên đăng nhập.")
        return user

    def require(permission):
        def dependency(user=Depends(authenticated)):
            if permission not in user["permissions"]:
                raise HTTPException(403, FORBIDDEN)
            return user
        return dependency

    def inventory_writer(user=Depends(csrf_guard)):
        if not {"inventory.view", "inventory.edit"} <= set(user["permissions"]):
            raise HTTPException(403, FORBIDDEN)
        return user

    def sales_creator(user=Depends(csrf_guard)):
        if "sales.create" not in user["permissions"]:
            raise HTTPException(403, FORBIDDEN)
        return user

    def payment_manager(user=Depends(csrf_guard)):
        if "payments.manage" not in user["permissions"]:
            raise HTTPException(403, FORBIDDEN)
        return user

    def manager(user=Depends(csrf_guard)):
        if "users.manage" not in user["permissions"]:
            raise HTTPException(403, FORBIDDEN)
        return user

    def set_session(response, user_id, old_token=None):
        token, csrf, expires = store.create_session(user_id, old_token)
        response.set_cookie(settings.cookie_name, token, max_age=settings.session_seconds, httponly=True,
                            secure=settings.secure_cookies, samesite="lax", path="/")
        return csrf, expires

    def remove_cookie(response):
        response.delete_cookie(settings.cookie_name, path="/", httponly=True, secure=settings.secure_cookies, samesite="lax")

    @app.post("/api/auth/login")
    def login(body: Login, request: Request, response: Response):
        with password_lock:
            user = store.authenticate(body.username.strip().lower(), body.password.get_secret_value(), request.client.host)
            csrf, expires = set_session(response, user["id"], request.cookies.get(settings.cookie_name))
        return {"user": user, "csrfToken": csrf, "expiresAt": expires}

    @app.get("/api/auth/me")
    def me(request: Request, user=Depends(authenticated)):
        return {"user": user, "csrfToken": request.state.csrf, "expiresAt": request.state.expires,
                "liveEnabled": settings.live_enabled}

    @app.get("/api/auth/permissions")
    def permissions(user=Depends(authenticated)):
        return {"permissions": user["permissions"]}

    @app.post("/api/auth/logout")
    def logout(request: Request, response: Response, user=Depends(csrf_guard)):
        store.logout(request.cookies[settings.cookie_name])
        remove_cookie(response)
        return {"ok": True}

    @app.post("/api/auth/change-password")
    def change_password(body: PasswordChange, request: Request, response: Response, user=Depends(csrf_guard)):
        with password_lock:
            store.change_password(user["id"], body.currentPassword.get_secret_value(), body.newPassword.get_secret_value())
            csrf, expires = set_session(response, user["id"])
        return {"ok": True, "csrfToken": csrf, "expiresAt": expires}

    @app.get("/api/users")
    def users(_user=Depends(require("users.manage"))):
        return {"users": store.list_users(), "roles": store.policy["roles"], "permissions": store.policy["permissions"]}

    @app.post("/api/users", status_code=201)
    def create_user(body: NewUser, user=Depends(manager)):
        with password_lock:
            created = store.create_user(body.username.lower(), body.displayName.strip(), body.password.get_secret_value(),
                                        body.role, body.permissions, user["id"])
        return {"user": created}

    @app.patch("/api/users/{user_id}")
    def update_user(user_id: int, body: UserUpdate, user=Depends(manager)):
        if not body.model_fields_set or any(value is None for key, value in body.model_dump().items() if key in body.model_fields_set):
            raise HTTPException(422, "Cần gửi ít nhất một thay đổi hợp lệ.")
        return {"user": store.update_user(user_id, user["id"], permissions=body.permissions, role=body.role,
                                           active=body.active, display_name=body.displayName.strip() if body.displayName else None)}

    @app.patch("/api/users/{user_id}/permissions")
    def update_permissions(user_id: int, body: PermissionUpdate, user=Depends(manager)):
        return {"user": store.update_user(user_id, user["id"], permissions=body.permissions, role=body.role)}

    @app.post("/api/users/{user_id}/reset-password")
    def reset_password(user_id: int, body: PasswordReset, user=Depends(manager)):
        with password_lock:
            store.reset_password(user_id, body.password.get_secret_value(), user["id"])
        return {"ok": True, "message": "Đã đặt mật khẩu tạm thời. Mọi phiên cũ bị thu hồi; người dùng phải đổi mật khẩu khi đăng nhập."}

    demo = json.loads((settings.static_root / "assets/data/demo.json").read_text())

    def validate_mode(mode):
        if mode == "LIVE" and not settings.live_enabled:
            raise HTTPException(503, "LIVE chưa được bật tại máy chủ. Dashboard tiếp tục dùng MOCK khi chưa tích hợp On-Premises.")

    def require_upstream_key():
        if settings.environment == "production" and not settings.upstream_api_key:
            raise HTTPException(503, "API nội bộ chưa được cấu hình khóa xác thực trên gateway.")

    def upstream_json(path):
        """GET a fixed internal endpoint and return its bounded JSON payload."""
        require_upstream_key()
        headers = {"Accept": "application/json"}
        if settings.upstream_api_key:
            headers["X-API-Key"] = settings.upstream_api_key
        try:
            with httpx.Client(timeout=6, follow_redirects=False, trust_env=False) as client:
                result = client.get(settings.upstream_origin + path, headers=headers)
                result.raise_for_status()
                if len(result.content) > 2_000_000:
                    raise ValueError("upstream body too large")
                return result.json()
        except httpx.TimeoutException as error:
            raise HTTPException(504, "API nội bộ phản hồi quá thời gian chờ.") from error
        except httpx.HTTPStatusError as error:
            if error.response.status_code in {404, 501}:
                raise HTTPException(error.response.status_code, "API nội bộ chưa hỗ trợ endpoint được yêu cầu.") from error
            raise HTTPException(502, "Không nhận được dữ liệu hợp lệ từ API nội bộ qua VPN.") from error
        except (httpx.HTTPError, ValueError, TypeError) as error:
            raise HTTPException(502, "Không nhận được dữ liệu hợp lệ từ API nội bộ qua VPN.") from error

    def upstream(path):
        # path is only supplied from constants below, never from browser input.
        try:
            data = upstream_json(path)
            if path == "/health":
                if not isinstance(data, dict) or data.get("status") != "ok" or data.get("location") != "on-premises":
                    raise ValueError("invalid health response")
                return {"status": "ok", "location": "on-premises"}
            if not isinstance(data, dict) or data.get("source") != "on-premises" or not isinstance(data.get("items"), list):
                raise ValueError("invalid inventory response")
            seen, items = set(), []
            for item in data["items"]:
                if not isinstance(item, dict) or not isinstance(item.get("code"), str) or not item["code"].strip() or item["code"] in seen or not isinstance(item.get("name"), str) or not item["name"].strip() or type(item.get("quantity")) is not int or not 0 <= item["quantity"] <= 9007199254740991:
                    raise ValueError("invalid inventory item")
                seen.add(item["code"])
                items.append({"code": item["code"], "name": item["name"], "quantity": item["quantity"]})
            return {"source": "on-premises", "items": items}
        except httpx.TimeoutException as error:
            raise HTTPException(504, "API nội bộ phản hồi quá thời gian chờ.") from error
        except (httpx.HTTPError, ValueError, TypeError) as error:
            raise HTTPException(502, "Không nhận được dữ liệu hợp lệ từ API nội bộ qua VPN.") from error

    def upstream_write(path, payload, expected_type, transaction_id, product_code, quantity):
        """Forward a fixed write contract without exposing the internal origin or key."""
        require_upstream_key()
        headers = {"Accept": "application/json", "Content-Type": "application/json"}
        if settings.upstream_api_key:
            headers["X-API-Key"] = settings.upstream_api_key
        try:
            with httpx.Client(timeout=8, follow_redirects=False, trust_env=False) as client:
                result = client.post(settings.upstream_origin + path, headers=headers, json=payload)
                result.raise_for_status()
                if len(result.content) > 256_000:
                    raise ValueError("upstream body too large")
                data = result.json()
        except httpx.TimeoutException as error:
            raise HTTPException(504, "API nội bộ phản hồi quá thời gian chờ. Giao dịch chưa được xác định.") from error
        except httpx.HTTPStatusError as error:
            status = error.response.status_code
            error_code = ""
            try:
                body = error.response.json()
                error_code = body.get("code", "") if isinstance(body, dict) else ""
            except ValueError:
                pass
            if status == 404 and error_code == "PRODUCT_NOT_FOUND":
                raise HTTPException(404, "Không tìm thấy sản phẩm trên máy chủ On-Premises.") from error
            if status == 409:
                raise HTTPException(409, "Giao dịch bị từ chối do xung đột hoặc không đủ tồn kho.") from error
            if status == 422:
                raise HTTPException(422, "Máy chủ On-Premises từ chối dữ liệu giao dịch.") from error
            if status == 501 or status == 404:
                raise HTTPException(501, "TV2 chưa hỗ trợ API ghi tồn kho theo contract.") from error
            if status in {401, 403}:
                raise HTTPException(502, "API nội bộ từ chối xác thực gateway.") from error
            raise HTTPException(502, "API nội bộ không hoàn tất giao dịch.") from error
        except (httpx.HTTPError, ValueError, TypeError) as error:
            raise HTTPException(503, "Không kết nối được API nội bộ qua WireGuard.") from error
        if not isinstance(data, dict) or data.get("ok") is not True:
            raise HTTPException(502, "API nội bộ trả kết quả giao dịch không hợp lệ.")
        if data.get("transaction_id") != transaction_id or data.get("product_code") != product_code or data.get("type") != expected_type:
            raise HTTPException(502, "API nội bộ trả sai thông tin giao dịch.")
        if type(data.get("quantity")) is not int or data["quantity"] != quantity:
            raise HTTPException(502, "API nội bộ trả sai số lượng giao dịch.")
        if type(data.get("before_quantity")) is not int or type(data.get("after_quantity")) is not int or data["before_quantity"] < 0 or data["after_quantity"] < 0:
            raise HTTPException(502, "API nội bộ trả số lượng tồn không hợp lệ.")
        if not isinstance(data.get("created_at"), str) or not data["created_at"].strip():
            raise HTTPException(502, "API nội bộ thiếu thời điểm giao dịch.")
        return data

    def upstream_revenue(path, method="GET", payload=None):
        """Call only the fixed TV2 revenue contract; never accept an upstream URL from a client."""
        require_upstream_key()
        headers = {"Accept": "application/json"}
        if settings.upstream_api_key:
            headers["X-API-Key"] = settings.upstream_api_key
        try:
            with httpx.Client(timeout=8, follow_redirects=False, trust_env=False) as client:
                response = client.request(method, settings.upstream_origin + path, headers=headers,
                                          json=payload if method != "GET" else None)
                if response.status_code in {404, 501}:
                    raise HTTPException(501, "TV2 chưa hỗ trợ module doanh thu theo contract.")
                if response.status_code == 409:
                    raise HTTPException(409, "Giao dịch doanh thu bị từ chối do xung đột nghiệp vụ.")
                if response.status_code == 422:
                    raise HTTPException(422, "TV2 từ chối dữ liệu doanh thu không hợp lệ.")
                if response.status_code in {401, 403}:
                    raise HTTPException(502, "API doanh thu nội bộ từ chối xác thực gateway.")
                response.raise_for_status()
                if len(response.content) > 512_000:
                    raise ValueError("revenue response too large")
                data = response.json()
        except HTTPException:
            raise
        except httpx.TimeoutException as error:
            raise HTTPException(504, "API doanh thu nội bộ phản hồi quá thời gian chờ.") from error
        except httpx.HTTPError as error:
            raise HTTPException(503, "Không kết nối được API doanh thu qua WireGuard.") from error
        except (ValueError, TypeError) as error:
            raise HTTPException(502, "API doanh thu nội bộ trả dữ liệu không hợp lệ.") from error
        if not isinstance(data, dict):
            raise HTTPException(502, "API doanh thu nội bộ trả dữ liệu không hợp lệ.")
        return data

    def validate_revenue_report(data):
        required = {"period", "total_order_value", "recognized_revenue", "collected_amount", "refund_amount", "orders_count"}
        if not required <= data.keys() or any(type(data[key]) not in {int, float} for key in required - {"period"}):
            raise HTTPException(502, "API doanh thu trả báo cáo sai contract.")
        if not isinstance(data.get("period"), dict) or not isinstance(data.get("daily", []), list):
            raise HTTPException(502, "API doanh thu trả báo cáo sai contract.")
        return data

    def validate_revenue_list(data):
        if not isinstance(data.get("items"), list) or type(data.get("total")) is not int:
            raise HTTPException(502, "API doanh thu trả danh sách đơn sai contract.")
        return data

    def demo_items():
        items = copy.deepcopy(demo["items"])
        with store.connection() as db:
            overrides = {row["code"]: row["quantity"] for row in db.execute("SELECT * FROM demo_inventory")}
        for item in items:
            if item["code"] in overrides:
                item["quantity"] = overrides[item["code"]]
        return items

    @app.get("/api/inventory")
    def inventory(mode: Literal["MOCK", "LIVE"] = "LIVE", _user=Depends(require("inventory.view"))):
        validate_mode(mode)
        if mode == "MOCK":
            return {"source": "demo", "items": demo_items()}
        return upstream("/inventory")

    @app.post("/api/inventory/import")
    def import_inventory(body: InventoryImport, user=Depends(inventory_writer)):
        result = upstream_write("/inventory/import", body.model_dump(exclude_none=True), "IMPORT", body.transaction_id, body.product_code, body.quantity)
        store.record_audit(user["id"], "inventory.import")
        return result

    @app.post("/api/inventory/export")
    def export_inventory(body: InventoryExport, user=Depends(inventory_writer)):
        result = upstream_write("/inventory/export", body.model_dump(exclude_none=True), "EXPORT", body.transaction_id, body.product_code, body.quantity)
        store.record_audit(user["id"], "inventory.export")
        return result

    @app.get("/api/inventory/transactions")
    def inventory_transactions(limit: Annotated[int, Query(ge=1, le=100)] = 20,
                                offset: Annotated[int, Query(ge=0, le=1_000_000)] = 0,
                                _user=Depends(require("inventory.view"))):
        try:
            data = upstream_json(f"/inventory/transactions?limit={limit}&offset={offset}")
        except HTTPException as error:
            if error.status_code in {404, 501}:
                raise HTTPException(501, "TV2 chưa hỗ trợ API lịch sử nhập/xuất theo contract.") from error
            raise
        if not isinstance(data, dict) or not isinstance(data.get("items"), list) or type(data.get("total")) is not int:
            raise HTTPException(502, "API nội bộ trả lịch sử giao dịch không hợp lệ.")
        return {"items": data["items"], "total": data["total"], "limit": limit, "offset": offset}

    @app.post("/api/revenue/orders", status_code=201)
    def create_revenue_order(body: SalesOrderCreate, user=Depends(sales_creator)):
        data = upstream_revenue("/revenue/orders", "POST", body.model_dump(mode="json", exclude_none=True))
        if data.get("ok") is not True or data.get("order_id") != body.order_id:
            raise HTTPException(502, "API doanh thu trả kết quả đơn hàng không hợp lệ.")
        store.record_audit(user["id"], "revenue.order.create")
        return data

    @app.get("/api/revenue/orders")
    def revenue_orders(from_date: date | None = Query(default=None, alias="from"),
                       to_date: date | None = Query(default=None, alias="to"),
                       limit: Annotated[int, Query(ge=1, le=100)] = 20,
                       offset: Annotated[int, Query(ge=0, le=1_000_000)] = 0,
                       _user=Depends(require("revenue.view"))):
        if from_date and to_date and from_date > to_date:
            raise HTTPException(422, "Khoảng thời gian không hợp lệ.")
        query = f"?limit={limit}&offset={offset}"
        if from_date:
            query += f"&from={from_date.isoformat()}"
        if to_date:
            query += f"&to={to_date.isoformat()}"
        data = validate_revenue_list(upstream_revenue(f"/revenue/orders{query}"))
        return {"items": data["items"], "total": data["total"], "limit": limit, "offset": offset}

    @app.get("/api/revenue/report")
    def revenue_report(from_date: date = Query(alias="from"), to_date: date = Query(alias="to"),
                       _user=Depends(require("revenue.view"))):
        if from_date > to_date:
            raise HTTPException(422, "Khoảng thời gian không hợp lệ.")
        data = upstream_revenue(f"/revenue/report?from={from_date.isoformat()}&to={to_date.isoformat()}")
        return validate_revenue_report(data)

    @app.post("/api/revenue/payments", status_code=201)
    def confirm_revenue_payment(body: PaymentConfirm, user=Depends(payment_manager)):
        data = upstream_revenue("/revenue/payments", "POST", body.model_dump(mode="json"))
        if data.get("ok") is not True or data.get("payment_id") != body.payment_id:
            raise HTTPException(502, "API doanh thu trả kết quả thanh toán không hợp lệ.")
        store.record_audit(user["id"], "revenue.payment.confirm")
        return data

    @app.post("/api/revenue/refunds", status_code=201)
    def create_revenue_refund(body: RefundCreate, user=Depends(payment_manager)):
        data = upstream_revenue("/revenue/refunds", "POST", body.model_dump(mode="json"))
        if data.get("ok") is not True or data.get("refund_id") != body.refund_id:
            raise HTTPException(502, "API doanh thu trả kết quả hoàn tiền không hợp lệ.")
        store.record_audit(user["id"], "revenue.refund.create")
        return data

    @app.patch("/api/inventory/{code}")
    def edit_inventory(code: str, body: InventoryUpdate, mode: Literal["MOCK", "LIVE"] = "MOCK", user=Depends(csrf_guard)):
        if not {"inventory.view", "inventory.edit"} <= set(user["permissions"]):
            raise HTTPException(403, FORBIDDEN)
        if mode != "MOCK":
            raise HTTPException(501, "Backend nhóm hiện chỉ có GET /inventory. Chưa triển khai ghi dữ liệu LIVE.")
        if code not in {i["code"] for i in demo["items"]}:
            raise HTTPException(404, "Không tìm thấy sản phẩm demo.")
        with store.connection(write=True) as db:
            current = db.execute("SELECT permissions,active FROM users WHERE id=?", (user["id"],)).fetchone()
            if not current["active"] or not {"inventory.view", "inventory.edit"} <= set(json.loads(current["permissions"])):
                raise HTTPException(403, FORBIDDEN)
            db.execute("INSERT INTO demo_inventory VALUES(?,?) ON CONFLICT(code) DO UPDATE SET quantity=excluded.quantity", (code, body.quantity))
            store.audit(db, user["id"], None, "inventory.demo.update")
        return {"ok": True, "source": "demo", "code": code, "quantity": body.quantity}

    @app.get("/api/health")
    def health(user=Depends(authenticated)):
        if not set(user["permissions"]) & {"dashboard.view", "cloud.view", "topology.view", "monitoring.view"}:
            raise HTTPException(403, FORBIDDEN)
        validate_mode("LIVE")
        return upstream("/health")

    @app.get("/api/monitoring/summary")
    def monitoring_summary(_user=Depends(require("monitoring.view"))):
        now = time.monotonic()
        with monitoring_cache_lock:
            cached = monitoring_cache["value"]
            if cached is not None and now < monitoring_cache["expires_at"]:
                return copy.deepcopy(cached)
        summary = _build_monitoring_summary(settings)
        with monitoring_cache_lock:
            monitoring_cache["value"] = summary
            monitoring_cache["expires_at"] = time.monotonic() + MONITORING_CACHE_SECONDS
        return copy.deepcopy(summary)

    def page_data(page_id, mode, user):
        if page_id not in store.pages:
            raise HTTPException(404, "Không tìm thấy trang.")
        if store.pages[page_id] not in user["permissions"]:
            raise HTTPException(403, FORBIDDEN)
        validate_mode(mode)
        grants = set(user["permissions"])
        payload = {"items": None, "health": None, "telemetry": None, "events": [], "errors": [],
                   "source": "demo" if mode == "MOCK" else "on-premises", "organization": demo["organization"],
                   "updatedAt": datetime.now(timezone.utc).isoformat()}
        needs_inventory = page_id in {"overview", "inventory", "sales"} and "inventory.view" in grants
        needs_health = page_id in {"overview", "cloud", "topology", "monitoring"}
        needs_monitoring = mode == "LIVE" and "monitoring.view" in grants
        if mode == "MOCK":
            if needs_inventory:
                payload["items"] = demo_items()
            if page_id in {"overview", "monitoring"} and "monitoring.view" in grants:
                payload["telemetry"], payload["events"] = demo["telemetry"], demo["events"]
        else:
            if needs_inventory:
                try:
                    result = upstream("/inventory")
                    payload["items"] = [{**item, "category": "Chưa phân loại", "location": "On-Premises", "icon": "package"} for item in result["items"]]
                except HTTPException as error:
                    payload["errors"].append(error.detail)
            if needs_health:
                try:
                    payload["health"] = upstream("/health")
                except HTTPException as error:
                    payload["errors"].append(error.detail)
            if needs_monitoring:
                payload["monitoring"] = _build_monitoring_summary(settings)
        return payload

    @app.get("/api/pages/{page_id}")
    def page(page_id: str, mode: Literal["MOCK", "LIVE"] = "MOCK", user=Depends(authenticated)):
        return page_data(page_id, mode, user)

    # Explicit, protected data endpoints for integrations and direct-API tests.
    for path, page_id in [("dashboard", "overview"), ("cloud", "cloud"), ("topology", "topology"), ("backup", "security"), ("monitoring", "monitoring")]:
        def make_endpoint(selected):
            def endpoint(mode: Literal["MOCK", "LIVE"] = "MOCK", user=Depends(authenticated)):
                return page_data(selected, mode, user)
            return endpoint
        app.add_api_route("/api/" + path, make_endpoint(page_id), methods=["GET"])

    # Only the static asset directory is mounted. No repo-wide file serving.
    # Production Nginx serves these files; keeping this route makes localhost
    # same-origin without needing Nginx or a Node proxy on a MacBook.
    app.mount("/assets", StaticFiles(directory=settings.static_root / "assets"), name="assets")

    @app.get("/", include_in_schema=False)
    def index():
        return FileResponse(settings.static_root / "index.html")

    return app
