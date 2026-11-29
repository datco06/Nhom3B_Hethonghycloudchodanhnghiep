# Contract ghi tồn kho TV1 ↔ TV2

Trạng thái: **READY FOR INTEGRATION**. Đây là contract mà TV1 Gateway đã triển khai; TV2 cần triển khai cùng path, payload và mã lỗi trước khi mở ghi LIVE. Không sửa database hoặc source TV2 trong phần bàn giao này.

## Luồng và bảo mật

Browser chỉ gọi các endpoint cùng nguồn `/api/*`. AWS Backend kiểm tra session, RBAC và CSRF, sau đó gọi origin cố định `MP_ONPREM_ORIGIN` qua WireGuard và gửi `X-API-Key` từ biến môi trường `MP_ONPREM_API_KEY`. API key không bao giờ đi qua browser, không nằm trong JavaScript và không được ghi log.

## Nhập kho

`POST /inventory/import`

```json
{
  "transaction_id": "IMP-20261118-0001",
  "product_code": "SP001",
  "quantity": 10,
  "supplier": "Nha cung cap A",
  "note": "Nhap them hang"
}
```

## Xuất kho

`POST /inventory/export`

```json
{
  "transaction_id": "EXP-20261118-0001",
  "product_code": "SP001",
  "quantity": 5,
  "reference": "DH001",
  "note": "Xuat hang cho khach"
}
```

## Response thành công

Hai endpoint trả cùng dạng:

```json
{
  "ok": true,
  "transaction_id": "EXP-20261118-0001",
  "product_code": "SP001",
  "type": "EXPORT",
  "quantity": 5,
  "before_quantity": 50,
  "after_quantity": 45,
  "created_at": "2026-11-18T10:05:00Z"
}
```

## Lịch sử

`GET /inventory/transactions?limit=20&offset=0`

```json
{
  "items": [
    {
      "transaction_id": "EXP-20261118-0001",
      "type": "EXPORT",
      "product_code": "SP001",
      "product_name": "San pham 001",
      "quantity": 5,
      "before_quantity": 50,
      "after_quantity": 45,
      "performed_by": "warehouse",
      "created_at": "2026-11-18T10:05:00Z",
      "reference": "DH001",
      "note": "Xuat hang cho khach"
    }
  ],
  "total": 1,
  "limit": 20,
  "offset": 0
}
```

## Quy tắc bắt buộc phía TV2

- `quantity` là số nguyên dương; không nhận 0, số âm hoặc số thập phân.
- Product phải tồn tại.
- Import/export và bản ghi lịch sử nằm trong **cùng SQLite transaction**.
- Export vượt tồn kho trả `409` và không thay đổi dữ liệu.
- `transaction_id` là idempotency key; retry cùng ID phải trả kết quả cũ hoặc conflict có chủ đích, không tạo bản ghi thứ hai.
- Product không tồn tại trả `404` với `{"code":"PRODUCT_NOT_FOUND"}`.
- Endpoint chưa triển khai trả `501`.
- API key sai trả `401` hoặc `403`.
- Không trả traceback, đường dẫn SQLite hoặc secret.

## Mapping Gateway AWS

| TV1 Gateway | TV2 | Người dùng |
|---|---|---|
| `POST /api/inventory/import` | `POST /inventory/import` | 201/200 thành công |
| `POST /api/inventory/export` | `POST /inventory/export` | 201/200 thành công |
| `GET /api/inventory/transactions` | `GET /inventory/transactions` | 200 |
| Chưa đăng nhập | Không gọi TV2 | 401 |
| Thiếu `inventory.edit` | Không gọi TV2 | 403 |
| CSRF sai/thiếu | Không gọi TV2 | 403 |
| TV2 chưa hỗ trợ | 501 | 501 |
| TV2 timeout | Không xác định trạng thái | 504, không tự retry POST |

TV1 chỉ chuyển sang trạng thái giao dịch thành công sau khi TV2 trả response hợp lệ và sau đó tải lại `GET /inventory`. Nếu POST timeout, UI phải giữ trạng thái “chưa xác định”, không tự gửi lại.
