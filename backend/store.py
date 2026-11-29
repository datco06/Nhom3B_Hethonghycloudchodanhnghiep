"""SQLite identity store. Permissions are read fresh on every request.

Roles are creation templates, never an implicit source of extra permissions.
All account mutations and the last-manager invariant use an IMMEDIATE transaction.
"""
from contextlib import contextmanager
from pathlib import Path
import hashlib
import json
import os
import secrets
import sqlite3
import time
import re

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

HASHER = PasswordHasher()  # Argon2id defaults: 64 MiB, t=3, p=4.
DUMMY_HASH = HASHER.hash(secrets.token_urlsafe(32))


class StoreError(Exception):
    def __init__(self, message, status=400):
        self.message, self.status = message, status


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def check_password(password):
    if not 12 <= len(password) <= 128:
        raise StoreError("Mật khẩu cần từ 12 đến 128 ký tự.", 422)


class Store:
    def __init__(self, settings):
        self.settings = settings
        self.path = settings.database.resolve()
        self.policy = json.loads((settings.static_root / "assets/data/access-policy.json").read_text())
        self.permissions = {p["code"] for p in self.policy["permissions"]}
        self.roles = {r["id"]: r for r in self.policy["roles"]}
        self.pages = {p["id"]: p["permission"] for p in self.policy["pages"]}
        self.path.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        with self.connection() as db:
            db.executescript("""
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
                    display_name TEXT NOT NULL,
                    password_hash TEXT NOT NULL,
                    role TEXT NOT NULL,
                    permissions TEXT NOT NULL DEFAULT '[]',
                    active INTEGER NOT NULL DEFAULT 1,
                    must_change_password INTEGER NOT NULL DEFAULT 0,
                    created_at INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS sessions (
                    token_hash TEXT PRIMARY KEY,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    csrf TEXT NOT NULL,
                    expires_at INTEGER NOT NULL
                );
                CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
                CREATE TABLE IF NOT EXISTS login_attempts (
                    bucket TEXT PRIMARY KEY, attempts INTEGER NOT NULL,
                    window_start INTEGER NOT NULL
                );
                CREATE TABLE IF NOT EXISTS demo_inventory (
                    code TEXT PRIMARY KEY, quantity INTEGER NOT NULL CHECK(quantity >= 0)
                );
                CREATE TABLE IF NOT EXISTS audit (
                    id INTEGER PRIMARY KEY, actor_id INTEGER, target_id INTEGER,
                    action TEXT NOT NULL, created_at INTEGER NOT NULL
                );
            """)
        os.chmod(self.path, 0o600)

    @contextmanager
    def connection(self, write=False):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys=ON")
        try:
            if write:
                db.execute("BEGIN IMMEDIATE")
            yield db
            db.commit()
        except BaseException:
            db.rollback()
            raise
        finally:
            db.close()

    def validate_permissions(self, permissions):
        if len(permissions) != len(set(permissions)) or not set(permissions) <= self.permissions:
            raise StoreError("Danh sách quyền không hợp lệ.", 422)
        if "inventory.edit" in permissions and "inventory.view" not in permissions:
            raise StoreError("Quyền sửa tồn kho cần đi kèm quyền xem tồn kho.", 422)
        return sorted(permissions)

    def user(self, row):
        return {"id": row["id"], "username": row["username"], "displayName": row["display_name"],
                "role": row["role"], "roleLabel": self.roles[row["role"]]["label"],
                "permissions": json.loads(row["permissions"]), "active": bool(row["active"]),
                "mustChangePassword": bool(row["must_change_password"]), "createdAt": row["created_at"]}

    def list_users(self):
        with self.connection() as db:
            return [self.user(row) for row in db.execute("SELECT * FROM users ORDER BY id")]

    def audit(self, db, actor, target, action):
        db.execute("INSERT INTO audit(actor_id,target_id,action,created_at) VALUES(?,?,?,?)", (actor, target, action, int(time.time())))

    def record_audit(self, actor, action):
        """Record a gateway action after a successful upstream operation."""
        with self.connection(write=True) as db:
            self.audit(db, actor, None, action)

    def _require_manager(self, db, actor):
        # Actor None is restricted to the local operator CLI/bootstrap.
        if actor is None:
            return
        row = db.execute("SELECT permissions,active,must_change_password FROM users WHERE id=?", (actor,)).fetchone()
        if not row or not row["active"] or row["must_change_password"] or "users.manage" not in json.loads(row["permissions"]):
            raise StoreError("Bạn không có quyền truy cập chức năng này", 403)

    def create_user(self, username, display_name, password, role="custom", permissions=None, actor=None, must_change=True, bootstrap=False):
        if not re.fullmatch(r"[a-zA-Z0-9_.-]{3,40}", username) or not display_name.strip() or len(display_name) > 100:
            raise StoreError("Tên đăng nhập hoặc tên hiển thị không hợp lệ.", 422)
        if role not in self.roles:
            raise StoreError("Vai trò không hợp lệ.", 422)
        permissions = self.validate_permissions(self.roles[role]["permissions"] if permissions is None else permissions)
        check_password(password)
        password_hash = HASHER.hash(password)
        try:
            with self.connection(write=True) as db:
                self._require_manager(db, actor)
                if bootstrap and db.execute("SELECT COUNT(*) FROM users").fetchone()[0]:
                    raise StoreError("Hệ thống đã được khởi tạo; hãy tạo tài khoản qua quản trị.", 409)
                result = db.execute("INSERT INTO users(username,display_name,password_hash,role,permissions,must_change_password,created_at) VALUES(?,?,?,?,?,?,?)",
                                    (username.lower(), display_name.strip(), password_hash, role, json.dumps(permissions), int(must_change), int(time.time())))
                self.audit(db, actor, result.lastrowid, "user.create")
                return self.user(db.execute("SELECT * FROM users WHERE id=?", (result.lastrowid,)).fetchone())
        except sqlite3.IntegrityError as error:
            raise StoreError("Tên đăng nhập đã tồn tại.", 409) from error

    def _check_manager(self, db, user_id, active, permissions):
        managers = sum(1 for row in db.execute("SELECT * FROM users WHERE id != ? AND active=1", (user_id,)) if "users.manage" in json.loads(row["permissions"]))
        if not managers and (not active or "users.manage" not in permissions):
            raise StoreError("Không thể khóa hoặc thu hồi quyền của tài khoản quản trị cuối cùng.", 409)

    def update_user(self, user_id, actor, *, permissions=None, role=None, active=None, display_name=None):
        if display_name is not None and (not display_name.strip() or len(display_name) > 100):
            raise StoreError("Tên hiển thị không hợp lệ.", 422)
        if role is not None and role not in self.roles:
            raise StoreError("Vai trò không hợp lệ.", 422)
        if permissions is not None:
            permissions = self.validate_permissions(permissions)
        with self.connection(write=True) as db:
            self._require_manager(db, actor)
            row = db.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()
            if not row:
                raise StoreError("Không tìm thấy tài khoản.", 404)
            # Changing the role label alone never silently changes custom grants.
            grants = json.loads(row["permissions"]) if permissions is None else permissions
            enabled = bool(row["active"]) if active is None else active
            self._check_manager(db, user_id, enabled, grants)
            db.execute("UPDATE users SET permissions=?,role=?,active=?,display_name=? WHERE id=?",
                       (json.dumps(grants), role or row["role"], int(enabled), display_name or row["display_name"], user_id))
            if not enabled:
                db.execute("DELETE FROM sessions WHERE user_id=?", (user_id,))
            self.audit(db, actor, user_id, "user.update")
            return self.user(db.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone())

    def reset_password(self, user_id, password, actor):
        check_password(password)
        password_hash = HASHER.hash(password)
        with self.connection(write=True) as db:
            self._require_manager(db, actor)
            if not db.execute("SELECT id FROM users WHERE id=?", (user_id,)).fetchone():
                raise StoreError("Không tìm thấy tài khoản.", 404)
            db.execute("UPDATE users SET password_hash=?,must_change_password=1 WHERE id=?", (password_hash, user_id))
            db.execute("DELETE FROM sessions WHERE user_id=?", (user_id,))
            self.audit(db, actor, user_id, "password.reset")

    def change_password(self, user_id, current, new):
        check_password(new)
        if secrets.compare_digest(current, new):
            raise StoreError("Mật khẩu mới phải khác mật khẩu hiện tại.", 422)
        with self.connection() as db:
            row = db.execute("SELECT * FROM users WHERE id=?", (user_id,)).fetchone()
        try:
            HASHER.verify(row["password_hash"], current)
        except (VerificationError, InvalidHashError) as error:
            raise StoreError("Mật khẩu hiện tại không đúng.", 400) from error
        new_hash = HASHER.hash(new)
        with self.connection(write=True) as db:
            # Avoid applying a concurrent change based on an obsolete password.
            result = db.execute("UPDATE users SET password_hash=?,must_change_password=0 WHERE id=? AND password_hash=?", (new_hash, user_id, row["password_hash"]))
            if result.rowcount != 1:
                raise StoreError("Mật khẩu vừa thay đổi. Vui lòng đăng nhập lại.", 409)
            db.execute("DELETE FROM sessions WHERE user_id=?", (user_id,))
            self.audit(db, user_id, user_id, "password.change")

    def authenticate(self, username, password, client_ip):
        now = int(time.time())
        # IP-wide bucket prevents bypassing the limit by rotating usernames.
        bucket = digest(client_ip)
        with self.connection(write=True) as db:
            db.execute("DELETE FROM login_attempts WHERE window_start < ?", (now - 900,))
            row = db.execute("SELECT * FROM login_attempts WHERE bucket=?", (bucket,)).fetchone()
            if row and row["attempts"] >= self.settings.login_limit:
                raise StoreError("Đã thử đăng nhập quá nhiều lần. Vui lòng thử lại sau 15 phút.", 429)
            db.execute("INSERT INTO login_attempts VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1", (bucket, now))
            row = db.execute("SELECT * FROM users WHERE username=?", (username,)).fetchone()
        try:
            HASHER.verify(row["password_hash"] if row else DUMMY_HASH, password)
            valid = row is not None and row["active"]
        except (VerificationError, InvalidHashError):
            valid = False
        if not valid:
            raise StoreError("Tên đăng nhập hoặc mật khẩu không đúng.", 401)
        with self.connection(write=True) as db:
            current = db.execute("SELECT * FROM users WHERE id=?", (row["id"],)).fetchone()
            if not current["active"] or current["password_hash"] != row["password_hash"]:
                raise StoreError("Tên đăng nhập hoặc mật khẩu không đúng.", 401)
            if HASHER.check_needs_rehash(current["password_hash"]):
                db.execute("UPDATE users SET password_hash=? WHERE id=?", (HASHER.hash(password), row["id"]))
            db.execute("DELETE FROM login_attempts WHERE bucket=?", (bucket,))
            self.audit(db, row["id"], row["id"], "auth.login")
            return self.user(current)

    def create_session(self, user_id, old_token=None):
        token, csrf = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        expires = int(time.time()) + self.settings.session_seconds
        with self.connection(write=True) as db:
            db.execute("DELETE FROM sessions WHERE expires_at <= ?", (int(time.time()),))
            if old_token:
                db.execute("DELETE FROM sessions WHERE token_hash=?", (digest(old_token),))
            db.execute("INSERT INTO sessions VALUES(?,?,?,?)", (digest(token), user_id, csrf, expires))
        return token, csrf, expires

    def session(self, token):
        if not token or len(token) > 128:
            return None
        with self.connection() as db:
            row = db.execute("SELECT users.*,sessions.csrf,sessions.expires_at FROM sessions JOIN users ON users.id=sessions.user_id WHERE token_hash=? AND expires_at>? AND active=1", (digest(token), int(time.time()))).fetchone()
        return (self.user(row), row["csrf"], row["expires_at"]) if row else None

    def logout(self, token):
        with self.connection(write=True) as db:
            db.execute("DELETE FROM sessions WHERE token_hash=?", (digest(token),))
