# Monitoring hệ thống (TV1)

## Trạng thái

MVP đã hoàn thiện ở source TV1 và đã triển khai trên AWS. Monitoring là API cùng nguồn, yêu cầu session và permission `monitoring.view` ở backend; frontend chỉ hiển thị dữ liệu trả về từ API, không cấp quyền và không thay thế lỗi bằng số liệu MOCK trong chế độ LIVE.

## Kiến trúc

`Dashboard → GET /api/monitoring/summary → FastAPI AWS`

- `ec2`: CPU, RAM, disk và uptime của máy AWS. Ưu tiên `psutil`, có fallback Linux tối thiểu cho môi trường phát triển.
- `services`: kiểm tra hai unit cố định `nginx` và `minh-phat-auth` bằng `systemctl is-active`; backend không nhận tên service hoặc shell command từ trình duyệt và không cần sudo.
- `on_premises`: probe cố định `/health` qua `MP_ONPREM_ORIGIN` với `MP_ONPREM_API_KEY` chỉ ở backend.
- `inventory_api`: probe cố định `/inventory` bằng cùng API key; payload tồn kho không được trả trong summary.
- Probe phân biệt `offline` (timeout/kết nối) với `error` (HTTP 401/403, HTTP khác hoặc sai contract). HTTP 403 được ghi là lỗi xác thực, không phải VPN offline.
- Summary được cache 5 giây trong process để tránh tạo quá nhiều request tới On-Premises.
- Ngưỡng cảnh báo frontend được cấu hình công khai trong `assets/js/config.js` (`monitoringWarningThreshold=80`, `monitoringCriticalThreshold=90`); không phải secret.

## File thay đổi

- `backend/app.py`: đọc metric host, kiểm tra systemd, probe upstream an toàn, cache và endpoint `/api/monitoring/summary`.
- `backend/requirements.txt`, `backend/requirements.lock`: thêm `psutil`.
- `assets/js/api-service.js`: tải summary khi trang Monitoring ở LIVE; giữ lỗi thực tế, không fallback MOCK.
- `assets/js/app.js`: card CPU/RAM/disk, trạng thái service, On-Premises/Inventory API, ngưỡng cảnh báo và tự refresh 15 giây.
- `assets/css/style.css`: trạng thái unavailable và chi tiết probe.
- `tests/server/test_monitoring.py`: auth/RBAC, shape, cache, timeout, HTTP 403 và không lộ payload.

## Chạy local

```bash
python3 -m venv .venv
.venv/bin/pip install -r backend/requirements.txt
.venv/bin/python -m pytest -q
npm test
npm run check
npm run test:browser
```

Để xem trang trong local, chạy `npm run dev` và đăng nhập tài khoản có `monitoring.view` (ví dụ `superadmin` trong test fixture). API summary không dùng được khi chưa đăng nhập.

## Triển khai AWS (chỉ sau khi duyệt)

1. Sao lưu `backend/app.py`, `backend/requirements*.txt`, `assets/js/app.js`, `assets/js/api-service.js`, `assets/css/style.css` và cấu hình service.
2. Cài dependency trong virtualenv production:

   ```bash
   sudo /opt/minh-phat/.venv/bin/pip install -r /opt/minh-phat/backend/requirements.txt
   ```

3. Đồng bộ các file source vào `/opt/minh-phat/backend` và `/srv/minh-phat-preview/assets`.
4. Kiểm tra rồi restart service:

   ```bash
   sudo /opt/minh-phat/.venv/bin/python -m compileall -q /opt/minh-phat/backend
   sudo systemctl restart minh-phat-auth
   sudo systemctl is-active minh-phat-auth
   sudo nginx -t && sudo systemctl reload nginx
   ```

5. Đăng nhập tài khoản có `monitoring.view`, chọn LIVE và gọi `GET /api/monitoring/summary`. Không đặt API key trong frontend và không chạy test ghi tồn kho.

## Rollback

Khôi phục bản sao các file đã backup, chạy `compileall`, `systemctl restart minh-phat-auth`, `nginx -t && systemctl reload nginx`. Không cần migration và không thay đổi SQLite tồn kho, WireGuard hoặc RBAC policy.

## Xác minh

Đã PASS 53 test server, 8 test JavaScript, 28 test browser và syntax/compile check. LIVE On-Premises chỉ được xác minh khi TV2 đang bật FastAPI, WireGuard có handshake mới và API key đúng; nếu upstream timeout/403, UI hiển thị trạng thái tương ứng và không tạo trạng thái Online giả.
