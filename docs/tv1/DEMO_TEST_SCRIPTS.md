# Kịch bản kiểm thử và demo — Hybrid Cloud Minh Phát

Tài liệu này là kịch bản chạy nghiệm thu theo luồng người dùng. Mỗi kịch bản phải ghi lại thời gian, tài khoản, chế độ (`LIVE`/`MOCK`), URL, ảnh màn hình hoặc log và kết quả thực tế.

## 1. Chuẩn bị trước khi demo

### Môi trường

- Dashboard: `https://could-hybrid.duckdns.org`
- AWS: Nginx + FastAPI Gateway + session/RBAC.
- WireGuard: AWS `10.77.0.1`, On-Premises `10.77.0.3`.
- On-Premises FastAPI: `http://10.77.0.3:8000`.
- Database nghiệp vụ: SQLite trên TV2.
- S3 backup: bucket `minhphat-hybrid-backup-2026`.

### Điều kiện hạ tầng

1. `minh-phat-auth.service`, Nginx và observer trên AWS đang chạy.
2. WireGuard có handshake mới với `10.77.0.3`.
3. FastAPI TV2 đang chạy và port `8000` chỉ nhận từ `10.77.0.1` qua `wg0`.
4. API key nằm ở biến môi trường backend; không nhập hoặc ghi key vào trình duyệt.
5. Có bản backup thử nghiệm và không chạy test ghi trên database production nếu chưa được duyệt.

### Dữ liệu chuẩn

| Mã | Tên | Tồn đầu phiên demo |
|---|---|---:|
| SP001 | Laptop văn phòng Dell Latitude | 45 |
| SP002 | Màn hình Dell UltraSharp 24" | 15 |

Tài khoản nên dùng:

- `superadmin`: xem toàn bộ trang và quyền quản trị.
- Tài khoản chỉ xem: có `inventory.view`, không có `inventory.edit`.
- Tài khoản nhân viên kho: có `inventory.view` và `inventory.edit`.

## 2. Quy ước kết quả

- **PASS**: kết quả thực tế đúng kỳ vọng và có bằng chứng.
- **FAIL**: hệ thống cho kết quả sai hoặc lộ dữ liệu/bí mật.
- **BLOCKED**: không chạy được vì thiếu TV2, VPN, quyền AWS hoặc fixture an toàn.
- **READY FOR DEMO**: đã có script và điều kiện, cần người demo chạy tại thời điểm nghiệm thu.

Không đánh dấu PASS cho tính năng chỉ hoạt động với MOCK khi đang báo cáo LIVE.

## 3. Kịch bản đăng nhập và phiên

### AUTH-01 — Đăng nhập hợp lệ

**Mục tiêu:** xác nhận session được tạo và người dùng vào đúng trang được cấp quyền.

1. Mở dashboard ở cửa sổ ẩn danh.
2. Nhập tài khoản hợp lệ và mật khẩu hợp lệ.
3. Nhấn **Đăng nhập**.
4. Kiểm tra cookie/session không chứa mật khẩu hoặc API key.
5. Tải lại trang.

**Kỳ vọng:** đăng nhập thành công, sidebar chỉ hiện các trang được cấp quyền, session còn hiệu lực sau reload. **PASS** khi giao diện và API đều xác nhận cùng một session.

### AUTH-02 — Sai thông tin và lỗi generic

1. Nhập sai mật khẩu hoặc tài khoản không tồn tại.
2. Gửi form nhiều lần trong thời gian ngắn.

**Kỳ vọng:** trả lỗi chung, không nói tài khoản có tồn tại hay không; có throttling; không lộ traceback. **PASS**.

### AUTH-03 — Đăng xuất và thu hồi session

1. Đăng nhập.
2. Nhấn **Đăng xuất**.
3. Dùng nút Back hoặc mở lại URL trang được bảo vệ.

**Kỳ vọng:** bị đưa về đăng nhập, API protected trả `401`, session cũ không dùng lại được. **PASS**.

## 4. Kịch bản RBAC và CSRF

### RBAC-01 — Người chỉ xem không được ghi tồn kho

1. Đăng nhập bằng tài khoản chỉ có `inventory.view`.
2. Mở **Quản lý tồn kho**.
3. Kiểm tra nút **Nhập kho** và **Xuất kho**.
4. Gọi trực tiếp `POST /api/inventory/import` hoặc `POST /api/inventory/export` bằng session đó.

**Kỳ vọng:** nút ghi không hiển thị; API trả `403`; tồn kho không đổi. **PASS**.

### RBAC-02 — Thu hồi quyền có hiệu lực ngay

1. Đăng nhập tài khoản có `inventory.edit` ở trình duyệt A.
2. Quản trị viên thu hồi quyền trong trình duyệt B.
3. Từ trình duyệt A gọi lại API ghi.

**Kỳ vọng:** request mới bị `403` dù session cũ chưa đóng. **PASS**.

### CSRF-01 — POST thiếu hoặc sai CSRF

1. Giữ session hợp lệ.
2. Gửi POST không có CSRF hoặc có Origin không hợp lệ.

**Kỳ vọng:** request bị từ chối theo quy ước bảo vệ hiện tại, không gọi TV2 và không đổi database. **PASS**.

## 5. Kịch bản tồn kho LIVE

### INV-01 — Đọc tồn kho thật

1. Đăng nhập tài khoản có `inventory.view`.
2. Chọn chế độ **LIVE**.
3. Mở **Quản lý tồn kho** và nhấn **Làm mới dữ liệu**.
4. Đối chiếu SP001/SP002 với `GET /inventory` TV2.

**Kỳ vọng:** banner ghi dữ liệu từ API On-Premises; số lượng trùng TV2; không có request trực tiếp từ browser tới `10.77.0.3`; API key không xuất hiện trong DevTools. **PASS**.

### INV-02 — Tìm kiếm, lọc, sắp xếp và phân trang

1. Tìm theo `SP001`, tên có dấu và tên không dấu.
2. Lọc `Còn hàng`, lọc danh mục, đổi thứ tự tăng/giảm.
3. Chuyển trang và mở chi tiết sản phẩm.

**Kỳ vọng:** kết quả đúng, không lỗi JavaScript, không thay đổi dữ liệu server. **PASS**.

### INV-03 — Nhập kho 10 sản phẩm

**Dữ liệu:** `SP001`, số lượng `10`, nhà cung cấp `NCC A`, ghi chú `Nhập hàng demo`.

1. Chọn SP001 → **Nhập kho**.
2. Nhập dữ liệu hợp lệ và xác nhận một lần.
3. Chờ thông báo thành công.
4. Không sửa biến JavaScript hoặc số lượng hiển thị.
5. Nhấn **Làm mới dữ liệu**.

**Kỳ vọng:** TV2 trả `ok=true`, `before_quantity=45`, `after_quantity=55`; bảng lấy lại số `55` từ API thật; lịch sử có đúng một giao dịch `IMPORT`. **READY FOR DEMO** — chỉ chạy khi TV2 và database test đã sẵn sàng.

### INV-04 — Xuất kho 5 sản phẩm

**Dữ liệu:** `SP001`, số lượng `5`, mã đơn `DH-DEMO-001`.

1. Chọn SP001 → **Xuất kho**.
2. Nhập `5`, mã đơn và ghi chú.
3. Xác nhận.
4. Làm mới dữ liệu.

**Kỳ vọng:** `before_quantity=55`, `after_quantity=50`, giao dịch `EXPORT` xuất hiện đúng một lần. **READY FOR DEMO**.

### INV-05 — Chặn số lượng không hợp lệ

Lần lượt thử `0`, `-1`, `1.5`, chuỗi rỗng, số vượt giới hạn cấu hình.

**Kỳ vọng:** frontend báo lỗi, không gửi POST; nếu cố tình gọi API trực tiếp, backend trả `422`. **PASS**.

### INV-06 — Xuất vượt tồn kho

1. Chọn sản phẩm có tồn `50`.
2. Nhập số lượng `51`.
3. Xác nhận.

**Kỳ vọng:** TV2 trả `409` với lỗi nghiệp vụ; tồn kho không đổi; không hiện thông báo thành công giả. **PASS/READY FOR DEMO** tùy đã chạy trên fixture test.

### INV-07 — Idempotency và double submit

1. Gửi cùng `transaction_id` hai lần hoặc double-click nút xác nhận.
2. Kiểm tra lịch sử và số lượng.

**Kỳ vọng:** chỉ có một thay đổi; lần lặp trả kết quả idempotent hoặc conflict có chủ đích; nút bị khóa khi đang loading. **READY FOR DEMO**.

### INV-08 — Timeout sau POST

1. Ngắt tạm đường tới TV2 ngay sau khi gửi POST.
2. Quan sát giao diện.

**Kỳ vọng:** hiển thị trạng thái `Pending/Unknown`, không tự retry POST; người dùng phải tra trạng thái giao dịch trước khi thử lại. **BLOCKED** nếu chưa có endpoint tra trạng thái idempotency.

## 6. Kịch bản lịch sử giao dịch

### HIST-01 — Hiển thị giao dịch thật

1. Mở **Lịch sử giao dịch**.
2. Kiểm tra mã giao dịch, loại, mã sản phẩm, trước/sau, người thực hiện, thời điểm và ghi chú.

**Kỳ vọng:** dữ liệu lấy từ TV2, không dùng `MOCK`; mỗi giao dịch chỉ xuất hiện một lần. **READY FOR DEMO**.

### HIST-02 — Lọc, tìm kiếm và phân trang

1. Lọc `IMPORT`, sau đó `EXPORT`.
2. Tìm `SP001`.
3. Đổi `limit`/trang.

**Kỳ vọng:** query hợp lệ, tổng số và offset chính xác; input ngoài giới hạn trả `422`. **READY FOR DEMO**.

### HIST-03 — TV2 chưa hỗ trợ lịch sử

1. Tắt route lịch sử trong mock upstream test.
2. Mở lịch sử ở LIVE.

**Kỳ vọng:** hiển thị “Chờ tích hợp On-Premises” hoặc lỗi `501/503`; không tạo giao dịch giả. **PASS** nếu không fallback MOCK.

## 7. Kịch bản Monitoring LIVE

### MON-01 — Quyền truy cập monitoring

1. Gọi `GET /api/monitoring/summary` khi chưa đăng nhập.
2. Gọi bằng tài khoản thiếu `monitoring.view`.
3. Gọi bằng tài khoản có `monitoring.view`.

**Kỳ vọng:** lần lượt `401`, `403`, `200`; response không chứa API key hoặc payload inventory đầy đủ. **PASS**.

### MON-02 — Số liệu AWS và service

1. Mở **Giám sát hệ thống** ở LIVE.
2. Kiểm tra CPU, RAM, disk, uptime, Nginx và FastAPI.
3. Đối chiếu một lần với `top`/`systemctl` trên AWS.

**Kỳ vọng:** số liệu là số đo thật, có thời điểm cập nhật; ngưỡng `80%` là Warning và `90%` là Critical; refresh 15 giây. **PASS**.

### MON-03 — On-Premises online

1. Bật WireGuard và FastAPI TV2.
2. Nhấn làm mới Monitoring.

**Kỳ vọng:** On-Premises `online`, có latency, inventory API `online`, WireGuard có handshake. **PASS**.

### MON-04 — Phân biệt timeout, 403 và offline

1. Timeout `/health`.
2. Trả `403` do API key sai.
3. Tắt route hoặc ngắt WireGuard.

**Kỳ vọng:** timeout là `offline/timeout`; `403` là lỗi xác thực; không gán mọi lỗi thành VPN offline; UI không tự chuyển sang Online hoặc MOCK. **PASS**.

### MON-05 — Cache và không lộ bí mật

1. Gọi summary liên tiếp trong 5 giây.
2. Kiểm tra log backend, browser Network và HTML.

**Kỳ vọng:** upstream không bị gọi quá mức; không có `X-API-Key`, traceback hoặc secret trong log/browser. **PASS**.

## 8. Kịch bản backup và bảo mật

### SEC-01 — Firewall On-Premises

Trên TV2 chạy:

```bash
sudo ufw status verbose
sudo ss -lntp | grep ':8000'
sudo wg show
ip route get 10.77.0.1
```

**Kỳ vọng:** UFW active, mặc định deny inbound, FastAPI bind `10.77.0.3:8000`, chỉ `10.77.0.1` được phép qua `wg0`, handshake mới. **PASS** theo bằng chứng TV2 đã cung cấp.

### SEC-02 — HTTPS và reverse proxy

1. Mở `http://could-hybrid.duckdns.org`.
2. Mở `https://could-hybrid.duckdns.org`.

**Kỳ vọng:** HTTP chuyển hướng 308 sang HTTPS; HTTPS trả 200; API key không nằm trong URL. **PASS**.

### SEC-03 — S3 public access và encryption

Trong S3 Console mở bucket `minhphat-hybrid-backup-2026` → **Permissions**.

**Kỳ vọng:** Block all public access bật, không có bucket policy public, Object Ownership là Bucket owner enforced, ACL public rỗng. Kiểm tra `head-object` của backup mới nhất có `ServerSideEncryption=AES256`. **PASS**.

### SEC-04 — IAM least privilege

1. Mở IAM role `MinhPhatEC2BackupRole` bằng tài khoản audit.
2. Ghi lại attached/inline policy.
3. Đối chiếu resource bucket/prefix.

**Kỳ vọng:** chỉ có quyền cần cho upload/kiểm tra object trên prefix backup; không có `iam:*`, `s3:DeleteBucket`, `s3:PutBucketPolicy` hoặc quyền quản trị rộng. **PENDING AUDIT** khi chưa đọc được policy.

### SEC-05 — Backup và restore

1. Xác nhận timer S3 đang active.
2. Đối chiếu SHA-256 và manifest.
3. Restore vào thư mục test riêng.
4. Chạy `PRAGMA integrity_check` và foreign-key check.

**Kỳ vọng:** backup mới có đủ DB/hash/manifest; restore không sửa DB production; integrity trả `ok`. **PASS** với bản nghiệm thu đã chạy.

## 9. Kịch bản UI và khả năng sử dụng

### UI-01 — Modal và trạng thái loading

1. Mở/đóng modal Nhập và Xuất.
2. Gửi form chậm bằng network throttling.

**Kỳ vọng:** nút Hủy hoạt động; nút xác nhận bị khóa khi đang gửi; có loading, success, validation error và network error.

### UI-02 — XSS và dữ liệu bất thường

1. Dùng tên sản phẩm/ghi chú chứa `<script>alert(1)</script>` trong fixture test.
2. Mở bảng, chi tiết và lịch sử.

**Kỳ vọng:** nội dung được escape, không thực thi script, không phá layout.

### UI-03 — Responsive

Chạy ở 375px, 768px và desktop; mở tất cả sáu trang.

**Kỳ vọng:** không overflow ngang, modal dùng được bằng bàn phím, bảng có thể cuộn; browser suite phải PASS.

## 10. Lệnh chạy kiểm thử tự động

```bash
cd /Users/nguyenquangdat/could-hydrid
python3 -m pytest -q
npm test
npm run check
npm run test:browser
```

Kết quả gần nhất của TV1: Python server **53 PASS**, JavaScript **8 PASS**, Browser **28 PASS**. Các kịch bản ghi dữ liệu LIVE vẫn phải chạy trên database test độc lập hoặc có phê duyệt rõ ràng.

## 11. Mẫu biên bản nghiệm thu

| ID | Người chạy | Thời gian | Môi trường | Kết quả | Bằng chứng | Ghi chú |
|---|---|---|---|---|---|---|
| INV-01 |  |  | LIVE/MOCK |  | ảnh/log |  |
| INV-03 |  |  | LIVE |  | transaction ID |  |
| INV-04 |  |  | LIVE |  | transaction ID |  |
| HIST-01 |  |  | LIVE |  | ảnh/API response |  |
| MON-03 |  |  | LIVE |  | summary/handshake |  |
| SEC-01 |  |  | TV2 |  | ufw/wg/ss |  |
| SEC-03 |  |  | AWS |  | S3 Console |  |
| SEC-05 |  |  | test restore |  | hash/integrity |  |

