-- ĐỀ XUẤT cho SQLite NGHIỆP VỤ của thành viên 2, ngày 06/11/2026.
-- Không phải schema đã tồn tại; không phải migration DB của nhóm.
-- Chỉ chạy trên DB lab MỚI. Không chạy lên auth.sqlite3 hoặc DB production.
-- Ba bảng: categories, locations, products. Không tạo users/sessions/RBAC.
-- Các field category/location/icon dựa trên mock; ID/FK là thiết kế đề xuất.
-- quantity là tổng số lượng cho một SKU, không phải tồn từng kho.
-- CẦN XÁC NHẬN ý nghĩa location trước khi dùng cho nghiệp vụ nhiều kho.
-- Dùng SQLite >= 3.24 (ON CONFLICT DO NOTHING).
-- Phần seed bên dưới là DỮ LIỆU MẪU, không phải số liệu doanh nghiệp thật.

-- Phải bật foreign_keys trên MỖI connection của ứng dụng, trước transaction.
PRAGMA foreign_keys = ON;

BEGIN IMMEDIATE;

CREATE TABLE IF NOT EXISTS categories (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
        CHECK (typeof(name) = 'text' AND length(trim(name)) > 0)
);

CREATE TABLE IF NOT EXISTS locations (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
        CHECK (typeof(name) = 'text' AND length(trim(name)) > 0)
);

CREATE TABLE IF NOT EXISTS products (
    code TEXT NOT NULL PRIMARY KEY
        CHECK (typeof(code) = 'text' AND length(trim(code)) > 0),
    name TEXT NOT NULL
        CHECK (typeof(name) = 'text' AND length(trim(name)) > 0),
    -- ĐỀ XUẤT giới hạn lab 1 tỷ, cùng giới hạn form sửa MOCK hiện có.
    -- AWS hiện đọc được tới JS MAX_SAFE_INTEGER; đây là giới hạn chặt hơn,
    -- cần thống nhất với thành viên 2, không khẳng định đã có trong API đọc.
    quantity INTEGER NOT NULL
        CHECK (typeof(quantity) = 'integer'
               AND quantity BETWEEN 0 AND 1000000000),
    category_id INTEGER
        CHECK (category_id IS NULL OR typeof(category_id) = 'integer'),
    location_id INTEGER
        CHECK (location_id IS NULL OR typeof(location_id) = 'integer'),
    -- Icon chỉ là metadata trình bày, không có secret. NULL được phép.
    -- Whitelist này là đề xuất từ những icon sản phẩm hiện có + fallback.
    icon TEXT
        CHECK (icon IS NULL OR icon IN (
            'laptop', 'monitor', 'keyboard', 'mouse', 'network',
            'hard-drive', 'printer', 'router', 'headphones', 'package'
        )),
    FOREIGN KEY (category_id) REFERENCES categories(id)
        ON UPDATE CASCADE ON DELETE SET NULL,
    FOREIGN KEY (location_id) REFERENCES locations(id)
        ON UPDATE CASCADE ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
CREATE INDEX IF NOT EXISTS idx_products_location ON products(location_id);

-- Không lưu status, total_products, total_quantity, source, RPO/RTO,
-- timestamp giả, telemetry, credential hoặc phiên người dùng trong DB này.
-- Trạng thái còn/sắp hết/hết hàng được suy ra từ quantity ở frontend.
-- So sánh code/name mặc định phân biệt hoa thường; code duy nhất toàn DB.
-- SQLite có thể ép chuỗi số sang INTEGER do affinity: API vẫn phải kiểm tra
-- JSON number nguyên thật, không bool/string, trước khi nhận dữ liệu ghi.

-- ===== DỮ LIỆU MẪU TÙY CHỌN CHO LAB MỚI =====
-- Không UPDATE hoặc REPLACE record trùng khi chạy lại cùng schema.
-- IF NOT EXISTS không nâng cấp/correct schema có sẵn; dùng DB mới cho test.
INSERT INTO categories(name) VALUES
    ('Máy tính'), ('Màn hình'), ('Phụ kiện'),
    ('Thiết bị mạng'), ('Lưu trữ'), ('Máy in')
ON CONFLICT(name) DO NOTHING;

INSERT INTO locations(name) VALUES ('Hà Nội'), ('Đà Nẵng')
ON CONFLICT(name) DO NOTHING;

INSERT INTO products(code, name, quantity, category_id, location_id, icon) VALUES
    ('SP001', 'Laptop văn phòng Dell Latitude', 42,
     (SELECT id FROM categories WHERE name = 'Máy tính'),
     (SELECT id FROM locations WHERE name = 'Hà Nội'), 'laptop'),
    ('SP002', 'Màn hình Dell UltraSharp 24”', 15,
     (SELECT id FROM categories WHERE name = 'Màn hình'),
     (SELECT id FROM locations WHERE name = 'Hà Nội'), 'monitor'),
    ('SP003', 'Bàn phím Logitech MX Keys', 68,
     (SELECT id FROM categories WHERE name = 'Phụ kiện'),
     (SELECT id FROM locations WHERE name = 'Đà Nẵng'), 'keyboard'),
    ('SP004', 'Chuột không dây Logitech M331', 8,
     (SELECT id FROM categories WHERE name = 'Phụ kiện'),
     (SELECT id FROM locations WHERE name = 'Hà Nội'), 'mouse'),
    ('SP005', 'Switch mạng TP-Link 24 cổng', 23,
     (SELECT id FROM categories WHERE name = 'Thiết bị mạng'),
     (SELECT id FROM locations WHERE name = 'Đà Nẵng'), 'network'),
    ('SP006', 'Ổ cứng SSD Samsung 1TB', 36,
     (SELECT id FROM categories WHERE name = 'Lưu trữ'),
     (SELECT id FROM locations WHERE name = 'Hà Nội'), 'hard-drive'),
    ('SP007', 'Máy in HP LaserJet Pro', 0,
     (SELECT id FROM categories WHERE name = 'Máy in'),
     (SELECT id FROM locations WHERE name = 'Đà Nẵng'), 'printer'),
    ('SP008', 'Router Wi-Fi TP-Link AX3000', 19,
     (SELECT id FROM categories WHERE name = 'Thiết bị mạng'),
     (SELECT id FROM locations WHERE name = 'Hà Nội'), 'router'),
    ('SP009', 'Laptop Lenovo ThinkPad E14', 27,
     (SELECT id FROM categories WHERE name = 'Máy tính'),
     (SELECT id FROM locations WHERE name = 'Đà Nẵng'), 'laptop'),
    ('SP010', 'Màn hình LG 27” QHD', 7,
     (SELECT id FROM categories WHERE name = 'Màn hình'),
     (SELECT id FROM locations WHERE name = 'Hà Nội'), 'monitor'),
    ('SP011', 'Ổ cứng WD Elements 2TB', 31,
     (SELECT id FROM categories WHERE name = 'Lưu trữ'),
     (SELECT id FROM locations WHERE name = 'Đà Nẵng'), 'hard-drive'),
    ('SP012', 'Tai nghe Logitech H390', 52,
     (SELECT id FROM categories WHERE name = 'Phụ kiện'),
     (SELECT id FROM locations WHERE name = 'Hà Nội'), 'headphones')
ON CONFLICT(code) DO NOTHING;

COMMIT;

-- ===== QUERY THAM KHẢO, KHÔNG TẠO THÊM BẢNG =====
-- API v1 phải bọc kết quả bằng {"source":"on-premises","items":[...]}.
-- Tên JSON phải là code/name/quantity, không là product_code/stock_qty.
-- SELECT code, name, quantity FROM products ORDER BY code;

-- Metadata mở rộng ĐỀ XUẤT; gateway hiện bỏ metadata này (G02).
-- SELECT p.code, p.name, p.quantity,
--        COALESCE(c.name, 'Chưa phân loại') AS category,
--        COALESCE(l.name, 'On-Premises') AS location,
--        COALESCE(p.icon, 'package') AS icon
-- FROM products AS p
-- LEFT JOIN categories AS c ON c.id = p.category_id
-- LEFT JOIN locations AS l ON l.id = p.location_id
-- ORDER BY p.code;

-- Kiểm tra lab: 12 SKU / 328 đơn vị / 6 categories / 2 locations.
-- SELECT COUNT(*) AS product_count, SUM(quantity) AS total_quantity FROM products;
-- SELECT COUNT(*) FROM products WHERE quantity BETWEEN 1 AND 10; -- 2
-- SELECT COUNT(*) FROM products WHERE quantity = 0; -- 1
-- PRAGMA foreign_key_check; -- không có dòng
-- PRAGMA integrity_check;   -- ok
