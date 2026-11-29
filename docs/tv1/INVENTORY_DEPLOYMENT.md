# Triển khai TV1 — Nhập/Xuất kho

## Trạng thái

Code local đã sẵn sàng kiểm thử. Chưa deploy production, chưa restart systemd và chưa thay đổi permission/IAM/VPN.

## Biến môi trường backend

Giữ secret ngoài source:

```text
MP_ENV=production
MP_PUBLIC_ORIGIN=https://could-hybrid.duckdns.org
MP_STATIC_ROOT=/srv/minh-phat-preview
MP_ONPREM_ORIGIN=http://10.77.0.3:8000
MP_ONPREM_API_KEY=<secret TV2, lưu trong file env root:0600>
```

Không đưa `MP_ONPREM_API_KEY` vào `assets/js/config.js`, HTML, query string hoặc log.

## Trước khi deploy

1. TV2 triển khai contract trong `docs/integration/INVENTORY_WRITE_CONTRACT.md` trên database thử nghiệm.
2. Sao lưu `app.py`, `settings.py`, `store.py`, static assets và auth DB.
3. Chạy `npm run check`, `npm test`, `npm run test:server`, `npm run test:browser`.
4. Kiểm tra API key trên backend bằng request test không ghi secret ra terminal.
5. Chạy integration test với mock upstream trước.
6. Kiểm tra GET `/api/inventory` và `/api/health` không thay đổi.
7. Deploy theo quy trình đã phê duyệt rồi restart backend một lần.
8. Kiểm tra health, login, RBAC và rollback nếu có lỗi.

## Rollback

Khôi phục các file source/static từ bản sao trước deploy, khởi động lại service và xác minh GET inventory/health. Không xóa database hoặc marker backup.
