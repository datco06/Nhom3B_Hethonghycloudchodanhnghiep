# Phân tích source trước khi sửa

Workspace được mở trong VSCode là `/Users/nguyenquangdat/could-hydrid`. Tại thời điểm khảo sát ban đầu thư mục chưa có `.git`; sau đó repository đã được khởi tạo để theo dõi thay đổi và bàn giao. Trong khảo sát, mặc định cũ còn trỏ peer `.2`; topology được giao xác định TV2 là `10.77.0.3`, nên mặc định TV1 đã được sửa về `.3`.

| Thành phần | File | Hiện trạng trước sửa | Thay đổi TV1 |
|---|---|---|---|
| Inventory UI | `assets/js/app.js`, `assets/css/style.css` | Có bảng đọc tồn kho, lọc, phân trang, CSV và modal chi tiết; sửa số lượng chỉ có MOCK | Thêm nút/modal Nhập, Xuất, Lịch sử; validation và trạng thái chờ TV2; giữ sửa MOCK cũ |
| Gateway API | `backend/app.py` | Có GET `/api/inventory`, `/api/health`; PATCH chỉ cho MOCK | Thêm ba endpoint Gateway cho import/export/history; map lỗi và validate response TV2 |
| Auth/RBAC | `backend/app.py`, `backend/store.py`, `assets/data/access-policy.json` | Session, Argon2, CSRF, permission `inventory.view`/`inventory.edit` đã có | Tái sử dụng permission hiện có; POST yêu cầu cả view + edit; ghi audit sau upstream success |
| CSRF | `backend/app.py`, `assets/js/auth-service.js` | `csrf_guard` cho mutation; client tự gửi token trong memory | Tái sử dụng nguyên cơ chế, không thêm token vào localStorage |
| Upstream HTTP | `backend/app.py`, `backend/settings.py` | Origin cố định; GET chưa gửi API key từ env | Gửi `MP_ONPREM_API_KEY` bằng header server-side; timeout/body limit; không log secret |
| Contract TV2 | Chưa có trước phiên này | Chỉ xác nhận `/health`, `/inventory`; write API chưa tồn tại/được xác minh | Tạo `docs/integration/INVENTORY_WRITE_CONTRACT.md`; TV2 handoff rõ phần còn thiếu |
| Test | `tests/server`, `tests/browser`, `tests/test_inventory_gateway.py` | Có test auth/UI/read-only | Thêm test RBAC/CSRF/key forwarding/501/502/504 và đưa test gateway vào pytest collection |
