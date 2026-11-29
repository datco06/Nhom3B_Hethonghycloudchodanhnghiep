# Test kết quả — TV1 Nhập/Xuất kho

Kịch bản chạy chi tiết theo từng nghiệp vụ nằm tại [DEMO_TEST_SCRIPTS.md](./DEMO_TEST_SCRIPTS.md). Tài liệu này giữ bảng tổng hợp kết quả tự động và các điểm chờ nghiệm thu LIVE.

## Đã chạy

| Test | Kỳ vọng | Trạng thái |
|---|---|---|
| Python syntax/backend compile | Không lỗi cú pháp | PASS (`npm run check`) |
| JavaScript syntax | Không lỗi cú pháp | PASS (`npm run check`) |
| GET inventory/health regression | Không thay đổi contract | PASS (server/browser suite) |
| Anonymous POST | 401 | PASS (existing auth suite) |
| Thiếu `inventory.edit` | 403 | PASS (`test_inventory_gateway.py`) |
| POST thiếu CSRF | 403 | PASS (`test_inventory_gateway.py`) |
| Quantity 0/âm/thập phân | 422 | PASS (`test_inventory_gateway.py`) |
| Upstream TV2 timeout | 504, không retry | BLOCKED — cần test fixture timeout riêng |
| TV2 chưa hỗ trợ endpoint | 501, không giả thành công | PASS (`test_inventory_gateway.py`) |
| Upstream trả response sai schema | 502 | BLOCKED — cần fixture response sai schema |
| Mock UI không ghi LIVE | Không tạo giao dịch | PASS (UI giữ demo-only) |
| LIVE UI ghi thành công | Refresh lại GET inventory | BLOCKED đến khi TV2 triển khai contract |
| Lịch sử thật | Dữ liệu TV2, filter/pagination | BLOCKED đến khi TV2 triển khai contract |

## Kết quả chạy

- `npm run check`: PASS.
- `npm test`: 8 PASS.
- `npm run test:server`: 53 PASS.
- `npm run test:browser`: 28 PASS.

## Tiêu chí nghiệm thu sau khi TV2 sẵn sàng

- Import 10: before 40, after 50.
- Export 5: before 50, after 45.
- Export vượt tồn: 409, tồn không đổi.
- Cùng transaction ID retry: không tạo bản ghi thứ hai.
- Refresh browser: số lượng lấy lại từ LIVE GET.
- Lịch sử có đúng một giao dịch với người thực hiện và timestamp.
- Backup SQLite sau giao dịch vẫn integrity/FK đạt.
