"""Safely inspect/apply the additive TV2 revenue schema on an explicit SQLite DB.

Default mode is read-only. Applying requires --apply and --backup so an operator
must create a recoverable copy before changing the business database.
"""
import argparse
import sqlite3
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
MIGRATION = ROOT / "docs" / "integration" / "REVENUE_SCHEMA.sql"
EXPECTED = {
    "sales_orders": {"order_id", "customer_name", "occurred_at", "status", "created_by"},
    "sales_order_items": {"order_id", "product_code", "quantity", "unit_price"},
    "payments": {"payment_id", "order_id", "amount", "paid_at", "method", "status", "created_by"},
    "refunds": {"refund_id", "order_id", "amount", "refunded_at", "reason", "status", "created_by"},
}


def inspect(db):
    if db.execute("PRAGMA integrity_check").fetchone()[0] != "ok":
        raise RuntimeError("SQLite integrity_check không đạt; dừng trước khi migration")
    result = {}
    for table, columns in EXPECTED.items():
        row = db.execute("SELECT name FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone()
        if row:
            found = {item[1] for item in db.execute(f"PRAGMA table_info({table})")}
            missing = columns - found
            if missing:
                raise RuntimeError(f"Bảng {table} đã tồn tại nhưng thiếu cột: {', '.join(sorted(missing))}")
            result[table] = "compatible"
        else:
            result[table] = "missing"
    return result


def backup_database(source, destination):
    destination.parent.mkdir(parents=True, exist_ok=True)
    with sqlite3.connect(source) as src, sqlite3.connect(destination) as dst:
        src.backup(dst)


def main():
    parser = argparse.ArgumentParser(description="Kiểm tra hoặc áp dụng migration doanh thu TV2")
    parser.add_argument("database", type=Path)
    parser.add_argument("--apply", action="store_true", help="áp dụng migration sau khi backup")
    parser.add_argument("--backup", type=Path, help="đường dẫn backup bắt buộc khi dùng --apply")
    args = parser.parse_args()
    database = args.database.resolve()
    if not database.is_file():
        raise SystemExit(f"Không tìm thấy SQLite DB: {database}")
    if args.apply and not args.backup:
        raise SystemExit("--apply bắt buộc đi kèm --backup /đường/dẫn/backup.sqlite3")
    with sqlite3.connect(database) as db:
        print("Schema trước migration:", inspect(db))
        if not args.apply:
            print("CHECK ONLY: chưa thay đổi database")
            return
        backup_database(database, args.backup.resolve())
        db.executescript(MIGRATION.read_text(encoding="utf-8"))
        print("Schema sau migration:", inspect(db))
        print(f"Đã backup trước thay đổi tại: {args.backup.resolve()}")


if __name__ == "__main__":
    main()
