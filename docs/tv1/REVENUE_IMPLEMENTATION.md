# TV1 — Báo cáo doanh thu

Trạng thái: **READY FOR INTEGRATION**. Source TV1 và test Gateway đã hoàn thiện ở local; chưa deploy AWS và chưa chạy migration trên SQLite thật của TV2.

## Kiến trúc

Browser chỉ gọi `/api/*` cùng nguồn. FastAPI Gateway kiểm tra session, RBAC và CSRF rồi gọi origin TV2 cố định qua WireGuard, gửi `X-API-Key` từ biến môi trường backend. SQLite nghiệp vụ vẫn nằm ở TV2; không có đường truy cập SQLite từ trình duyệt.

## File thay đổi

- `backend/app.py`: model Pydantic, dependency `sales.create`/`payments.manage`, Gateway orders/report/payments/refunds, validate response và mapping lỗi.
- `assets/data/access-policy.json`: quyền `revenue.view`, `sales.create`, `payments.manage`; role Giám đốc, Kế toán, Kinh doanh và menu tương ứng.
- `assets/js/api-service.js`: service gọi báo cáo, danh sách đơn, tạo đơn, thanh toán và hoàn tiền.
- `assets/js/app.js`: trang Đơn bán hàng, trang Báo cáo doanh thu, bộ lọc ngày, metrics, biểu đồ theo ngày và thao tác thanh toán/hoàn tiền.
- `assets/css/style.css`, `assets/css/responsive.css`: form, metrics, bảng và responsive dark theme.
- `docs/integration/REVENUE_CONTRACT.md`: contract TV1 ↔ TV2.
- `docs/integration/REVENUE_SCHEMA.sql`: migration additive cho DB nghiệp vụ (chỉ chạy trên bản sao/test sau backup).
- `tests/server/test_auth.py`, `tests/test_revenue_gateway.py`: kiểm thử RBAC, CSRF, contract, đơn, thanh toán, hoàn tiền, lỗi upstream và dữ liệu rỗng.

## Semantics báo cáo

- `total_order_value`: tổng dòng hàng của đơn không hủy.
- `recognized_revenue`: chỉ đơn `CONFIRMED`.
- `collected_amount`: thanh toán `CONFIRMED` trừ hoàn tiền `CONFIRMED`.
- Đơn `CANCELLED`, payment thất bại/chờ và giao dịch hoàn tiền không được tính như bán hàng thông thường.
- `EXPORT` tồn kho không tự tạo đơn bán hàng.

## TV2 cần hoàn thiện

TV2 cần kiểm tra schema hiện có trước migration, backup DB, chạy `REVENUE_SCHEMA.sql` trên DB thử nghiệm rồi triển khai bốn path nội bộ `/revenue/orders`, `/revenue/report`, `/revenue/payments`, `/revenue/refunds` với transaction SQLite, idempotency và kiểm tra trạng thái. Nếu endpoint chưa có, Gateway trả `501`; UI không hiện số liệu giả.

## Kiểm thử local

```bash
.venv/bin/python -m pytest -q
npm test
npm run check
```

Kết quả hiện tại: **57 pytest PASS, 8 Node test PASS, syntax/compile PASS**. Các bài Gateway dùng HTTP server giả lập riêng, không ghi DB nghiệp vụ thật.

## Trước khi deploy

1. TV2 xác nhận schema và contract bằng dữ liệu test.
2. Chạy kiểm tra chỉ-đọc trước: `python3 scripts/migrate_revenue.py /path/to/business.sqlite3`.
3. Khi đã có backup và phê duyệt, áp dụng có backup bắt buộc: `python3 scripts/migrate_revenue.py /path/to/business.sqlite3 --apply --backup /path/to/business.before-revenue.sqlite3`.
4. Kiểm tra restore thử DB TV2, `PRAGMA integrity_check` và idempotency.
5. Cấu hình `MP_LIVE_ENABLED=true`, `MP_ONPREM_ORIGIN` và `MP_ONPREM_API_KEY` trên AWS secret/environment, không đưa key vào frontend.
6. Chạy smoke test qua WireGuard, review `git diff`, rồi mới triển khai theo quy trình production đã phê duyệt.

Rollback: phục hồi bản source trước thay đổi và restart service theo quy trình AWS; không xóa bảng migration nếu đã có dữ liệu, hãy dùng migration có version và kế hoạch rollback của TV2.
