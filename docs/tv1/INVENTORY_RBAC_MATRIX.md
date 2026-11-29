# RBAC — Nhập/Xuất kho

TV1 tái sử dụng permission hiện có `inventory.edit`, không tự thêm permission mới hoặc migration database.

| Vai trò/mẫu | Xem tồn kho | Nhập/Xuất LIVE | Xem lịch sử | Ghi chú |
|---|---:|---:|---:|---|
| Super Admin | Có | Có | Có | Theo grants thực tế của tài khoản |
| IT Admin | Không mặc định | Không | Không | Không tự cấp quyền nghiệp vụ |
| Giám đốc | Có | Không mặc định | Có | Chỉ đọc nếu chưa cấp `inventory.edit` |
| Nhân viên kho | Có | Không mặc định | Có | Quản trị viên cấp thêm `inventory.edit` khi cần |
| Tài khoản tùy chỉnh | Theo grants | Cần cả `inventory.view` + `inventory.edit` | Cần `inventory.view` | Backend là nguồn quyết định |

## Enforcement

- UI chỉ hiển thị nút ghi khi có `inventory.edit`.
- Backend kiểm tra session và permission cho từng request.
- POST bắt buộc CSRF hợp lệ.
- Gọi trực tiếp API với header giả mạo không bypass được RBAC.
- Thu hồi quyền có hiệu lực ngay ở request kế tiếp vì Store đọc quyền mới từ database.
- Gateway ghi audit action sau giao dịch upstream thành công.

Nếu doanh nghiệp muốn role Nhân viên kho được nhập/xuất mặc định, đó là thay đổi chính sách production riêng; cần phê duyệt trước khi sửa role template.
