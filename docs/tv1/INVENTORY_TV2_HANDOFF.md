# Handoff TV2 — API ghi tồn kho

TV1 đã chuẩn bị Gateway và UI nhưng không sửa source/database TV2. TV2 cần thực hiện phần dưới đây trên **database thử nghiệm riêng trước**.

## Endpoint cần có

- `POST /inventory/import`
- `POST /inventory/export`
- `GET /inventory/transactions?limit=20&offset=0`

Contract đầy đủ ở `docs/integration/INVENTORY_WRITE_CONTRACT.md`.

## Yêu cầu triển khai

1. Dùng SQLite transaction (`BEGIN IMMEDIATE`) cho thay đổi tồn kho và lịch sử.
2. Kiểm tra product tồn tại và export không vượt tồn.
3. Ghi `transaction_id` duy nhất/idempotency.
4. Trả `PRODUCT_NOT_FOUND` cho sản phẩm không tồn tại; trả `409` khi thiếu hàng hoặc xung đột; trả `501` nếu endpoint chưa bật.
5. Giữ `GET /health` và `GET /inventory` tương thích hiện tại.
6. Kiểm tra `X-API-Key` từ biến môi trường; không hard-code khóa.
7. Không expose SQLite hoặc endpoint ra Internet; chỉ cho phép AWS WireGuard peer.
8. Chạy test trên bản sao database, gửi log đã lọc secret và response mẫu cho TV1.

## Không được làm

- Không sửa database production khi chưa có backup và phê duyệt.
- Không trả API key trong response/log.
- Không tự đổi field contract sau khi TV1 bắt đầu integration test.
