"""Operator-only bootstrap/reset tool. No public registration endpoint."""
import argparse
import getpass
import re

from .settings import Settings
from .store import Store, StoreError


def main():
    parser = argparse.ArgumentParser(description="Quản trị tài khoản Minh Phát từ máy chủ")
    parser.add_argument("command", choices=["bootstrap", "reset-password", "seed-demo"])
    parser.add_argument("--username", default="superadmin")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-zA-Z0-9_.-]{3,40}", args.username):
        parser.error("Tên đăng nhập cần 3–40 ký tự: chữ, số, _, ., -")
    password = getpass.getpass("Mật khẩu mới (12–128 ký tự): ")
    if password != getpass.getpass("Nhập lại mật khẩu: "):
        parser.error("Hai mật khẩu không khớp")
    settings = Settings.from_env()
    if args.command == "seed-demo" and settings.environment != "local":
        parser.error("seed-demo chỉ được dùng trong môi trường localhost, không dùng trên production")
    store = Store(settings)
    try:
        if args.command == "bootstrap":
            store.create_user(args.username.lower(), "Quản trị viên hệ thống", password, "super_admin", must_change=False, bootstrap=True)
        elif args.command == "reset-password":
            user = next((u for u in store.list_users() if u["username"] == args.username.lower()), None)
            if not user:
                parser.error("Không tìm thấy tài khoản")
            store.reset_password(user["id"], password, actor=None)
        else:
            if not any(user["active"] and "users.manage" in user["permissions"] for user in store.list_users()):
                parser.error("Hãy bootstrap quản trị viên trước khi tạo tài khoản lab")
            names = {u["username"] for u in store.list_users()}
            for username, label, role in [("itadmin", "Quản trị IT", "it_admin"), ("director", "Giám đốc", "director"), ("warehouse", "Nhân viên kho", "warehouse"), ("accountant", "Kế toán", "accountant")]:
                if username not in names:
                    store.create_user(username, label, password, role, must_change=False)
                    print(f"Đã tạo tài khoản lab: {username}")
        print("Đã hoàn tất. Không lưu mật khẩu vào frontend hoặc lịch sử lệnh.")
    except StoreError as error:
        parser.error(error.message)


if __name__ == "__main__":
    main()
