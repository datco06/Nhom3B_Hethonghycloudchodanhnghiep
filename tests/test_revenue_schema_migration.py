import sqlite3
from pathlib import Path


MIGRATION = Path(__file__).parents[1] / "docs" / "integration" / "REVENUE_SCHEMA.sql"


def test_revenue_migration_is_additive_and_keeps_existing_inventory_table(tmp_path):
    database = tmp_path / "business.sqlite3"
    with sqlite3.connect(database) as db:
        db.execute("CREATE TABLE products(code TEXT PRIMARY KEY, quantity INTEGER NOT NULL)")
        db.execute("INSERT INTO products VALUES ('SP001', 40)")
        db.executescript(MIGRATION.read_text(encoding="utf-8"))
        tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        assert {"products", "sales_orders", "sales_order_items", "payments", "refunds"} <= tables
        assert db.execute("SELECT code, quantity FROM products").fetchone() == ("SP001", 40)
        assert db.execute("PRAGMA user_version").fetchone()[0] == 2
        assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"


def test_revenue_migration_can_be_replayed_without_duplicate_schema(tmp_path):
    database = tmp_path / "business.sqlite3"
    with sqlite3.connect(database) as db:
        db.executescript(MIGRATION.read_text(encoding="utf-8"))
        db.executescript(MIGRATION.read_text(encoding="utf-8"))
        assert db.execute("SELECT COUNT(*) FROM sqlite_master WHERE type='table' AND name='sales_orders'").fetchone()[0] == 1
        assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
