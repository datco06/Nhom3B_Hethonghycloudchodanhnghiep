# TV1 — Nhập/Xuất kho và lịch sử giao dịch

Trạng thái: **READY FOR INTEGRATION**. Phần này chỉ thay đổi source TV1 local; chưa deploy AWS và không sửa TV2.

## Những gì đã triển khai

- Gateway FastAPI:
  - `POST /api/inventory/import`
  - `POST /api/inventory/export`
  - `GET /api/inventory/transactions`
- Gateway dùng origin cố định và `MP_ONPREM_API_KEY`; browser không biết API key.
- POST kiểm tra session, `inventory.view`, `inventory.edit`, CSRF, Pydantic và giới hạn dữ liệu.
- Mapping lỗi timeout, upstream offline, API key sai, thiếu hàng và endpoint TV2 chưa hỗ trợ.
- Audit log AWS ghi `inventory.import`/`inventory.export` sau response thành công.
- LIVE GET `/api/inventory` và `/api/health` giữ nguyên.
- UI tồn kho có nút Nhập kho, Xuất kho, Lịch sử và modal responsive.
- MOCK không giả lập giao dịch nghiệp vụ; nút ghi chỉ hoạt động ở LIVE. Chức năng sửa số lượng demo cũ vẫn được giữ tách biệt.

## File đã sửa

- `docs/tv1/INVENTORY_SOURCE_ANALYSIS.md`
- `backend/settings.py`
- `backend/store.py`
- `backend/app.py`
- `assets/js/api-service.js`
- `assets/js/app.js`
- `assets/css/style.css`
- `assets/css/responsive.css`
- `assets/data/access-policy.json` (chỉ đổi nhãn permission hiện có)

## File tài liệu/test mới

- `docs/integration/INVENTORY_WRITE_CONTRACT.md`
- `docs/tv1/INVENTORY_RBAC_MATRIX.md`
- `docs/tv1/INVENTORY_TEST_RESULTS.md`
- `docs/tv1/INVENTORY_DEPLOYMENT.md`
- `docs/tv1/INVENTORY_TV2_HANDOFF.md`

## Giới hạn hiện tại

TV2 hiện mới được xác nhận có `GET /health` và `GET /inventory`. Vì vậy TV1 sẽ trả `501` an toàn khi TV2 chưa có ba endpoint ghi/lịch sử; không báo giao dịch thành công và không đổi dữ liệu LIVE giả.
