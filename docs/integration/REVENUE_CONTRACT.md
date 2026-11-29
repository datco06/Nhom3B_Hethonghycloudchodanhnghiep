# Contract doanh thu TV1 ↔ TV2

Đây là contract đề xuất cho MVP. TV1 chỉ gọi qua Gateway AWS → WireGuard → FastAPI TV2. Browser không biết origin, không thấy `X-API-Key` và không truy cập SQLite.

## Endpoints TV1

- `POST /api/revenue/orders` — quyền `sales.create` + session + CSRF.
- `GET /api/revenue/orders?from=YYYY-MM-DD&to=YYYY-MM-DD&limit=20&offset=0` — quyền `revenue.view`.
- `GET /api/revenue/report?from=YYYY-MM-DD&to=YYYY-MM-DD` — quyền `revenue.view`.
- `POST /api/revenue/payments` — quyền `payments.manage` + session + CSRF.
- `POST /api/revenue/refunds` — quyền `payments.manage` + session + CSRF.

TV2 dùng các path nội bộ tương ứng `/revenue/orders`, `/revenue/report`, `/revenue/payments`, `/revenue/refunds`. Nếu chưa có endpoint, Gateway trả `501` và UI hiển thị chờ tích hợp; tuyệt đối không tạo số liệu giả.

## Tạo đơn bán hàng

```json
{
  "order_id": "SO-20261120-0001",
  "customer_name": "Khách hàng A",
  "occurred_at": "2026-11-20T09:15:00Z",
  "status": "CONFIRMED",
  "items": [{"product_code": "SP001", "quantity": 2, "unit_price": 15000000}],
  "note": "Đơn bán hàng"
}
```

Response tối thiểu: `ok`, `order_id`, `status`, `total_value`, `created_at`. Tạo đơn không tự động gọi xuất kho.

## Thanh toán và hoàn tiền

Thanh toán:

```json
{"payment_id":"PAY-20261120-0001","order_id":"SO-20261120-0001","amount":30000000,"paid_at":"2026-11-20T09:30:00Z","method":"BANK_TRANSFER"}
```

Hoàn tiền:

```json
{"refund_id":"REF-20261120-0001","order_id":"SO-20261120-0001","amount":5000000,"refunded_at":"2026-11-20T10:00:00Z","reason":"Khách trả một phần hàng"}
```

## Báo cáo

```json
{
  "period": {"from":"2026-11-01","to":"2026-11-20"},
  "total_order_value": 30000000,
  "recognized_revenue": 30000000,
  "collected_amount": 25000000,
  "refund_amount": 5000000,
  "orders_count": 1,
  "daily": [{"date":"2026-11-20","recognized_revenue":30000000,"collected_amount":25000000,"refund_amount":5000000}]
}
```

TV2 phải tính trong transaction, kiểm tra idempotency, không lấy số lượng tồn kho từ browser và không coi `EXPORT` là doanh thu.
