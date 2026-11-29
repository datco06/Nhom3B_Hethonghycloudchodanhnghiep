# Minh Phát · Hybrid Cloud Dashboard

Dashboard HTML/CSS/JavaScript hiện tại được giữ lại, bổ sung **đăng nhập thật, quyền theo từng tài khoản và gateway Python FastAPI trên AWS**. Sáu màn hình cũ vẫn hoạt động; màn hình thứ bảy **Quản lý tài khoản** chỉ dành cho người có `users.manage`.

**Mặc định phải đăng nhập.** Chạy server tĩnh bằng `python3 -m http.server` riêng lẻ không cung cấp chức năng đăng nhập. Backend tài khoản trên AWS tách biệt backend nghiệp vụ FastAPI/SQLite On-Premises của nhóm.

## Chạy trên Mac / VS Code

Tại Terminal trong thư mục dự án:

```bash
cd /Users/nguyenquangdat/could-hydrid
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.lock
.venv/bin/python -m backend.manage bootstrap --username superadmin
.venv/bin/python -m uvicorn backend.app:create_app --factory --host 127.0.0.1 --port 8080 --reload
```

Lệnh `bootstrap` hỏi mật khẩu hai lần, không in mật khẩu hoặc lưu trong lịch sử lệnh. Chỉ dùng bootstrap khi database còn trống. Mật khẩu cần 12–128 ký tự. Nếu đã bootstrap, bỏ qua bước đó.

Mở **http://127.0.0.1:8080**, đăng nhập bằng tài khoản vừa tạo. Dùng đúng host/port này vì Origin và cookie được kiểm tra. `Ctrl+C` dừng server. Có thể dùng `npm run dev` thay lệnh Uvicorn khi đã có môi trường Python. Node không cần ở production.

Nếu dùng cổng/host khác, đặt `MP_PUBLIC_ORIGIN` tương ứng khi chạy. Chế độ local chỉ chấp nhận `localhost`, `127.0.0.1`, `::1`; không bind backend local ra Internet.

## Tạo tài khoản và quyền

Đăng nhập Super Admin → **Quản lý tài khoản** → **Tạo tài khoản**:

1. Điền tên đăng nhập, tên hiển thị, mật khẩu tạm thời.
2. Chọn nhãn vai trò. Bấm **Áp dụng mẫu quyền** nếu muốn dùng mẫu của vai trò đó.
3. Tích chính xác từng quyền riêng cho tài khoản; bỏ tích nghĩa là DENY.
4. Lưu. Người dùng mới phải đổi mật khẩu tạm thời trước khi vào dashboard.

Ví dụ: tạo `nhanvien01`, chỉ tích **Quản lý tồn kho**. Sau đăng nhập, tài khoản chỉ thấy mục đó. `#monitoring` bị từ chối, API giám sát trả 403.

| Vai trò mẫu | Quyền ban đầu |
| --- | --- |
| Super Admin | Cả 6 trang, quản lý tài khoản, sửa tồn kho |
| IT Admin | Cloud, Sơ đồ Hybrid Cloud, Sao lưu & bảo mật, Giám sát |
| Giám đốc | Tổng quan, Tồn kho chỉ xem |
| Nhân viên kho | Tồn kho chỉ xem; cấp thêm `inventory.edit` nếu cần |
| Kế toán / Tùy chỉnh | Không có quyền cho đến khi được cấp rõ ràng |

Vai trò chỉ là nhãn và mẫu ban đầu. Server chỉ kiểm tra danh sách quyền được lưu cho tài khoản; đổi nhãn sang Super Admin không tự cấp quyền quản trị. Không được khóa hoặc thu hồi quyền của quản trị viên cuối cùng, kể cả khi hai thao tác xảy ra đồng thời.

Có thể tạo thêm 4 tài khoản lab để so sánh Sidebar:

```bash
# Chỉ localhost; nhập mật khẩu lab riêng khi được hỏi.
.venv/bin/python -m backend.manage seed-demo
```

Tạo `itadmin`, `director`, `warehouse`, `accountant`, dùng mật khẩu bạn tự nhập; không ghi đè tài khoản trùng tên. Lệnh bị từ chối trong production. Không có mật khẩu mặc định trong ứng dụng.

## Những chức năng được giữ lại

- Giao diện navy, Inter và Lucide cục bộ, dark/light mode, sidebar thu gọn / menu mobile.
- Sáu màn hình cũ: Tổng quan, Cloud, Sơ đồ Hybrid Cloud, Tồn kho, Sao lưu & bảo mật, Giám sát.
- Biểu đồ lưu lượng 24h / 7 ngày / 30 ngày; sơ đồ 7 node, hover/click, mô phỏng luồng dữ liệu.
- Tồn kho: tìm không dấu, bộ lọc, sắp xếp, phân trang, chi tiết và xuất CSV.
- Skeleton, empty state, lỗi kết nối, timeout, responsive và reduced motion.

Nội dung con của Tổng quan cũng theo quyền: Giám đốc không tải biểu đồ giám sát hay xem sơ đồ kỹ thuật; không có `inventory.view` thì API Tổng quan không trả danh sách tồn kho. Tìm kiếm toàn cục chỉ xuất hiện khi được xem kho.

## MOCK / LIVE và dữ liệu

**MOCK vẫn yêu cầu đăng nhập và quyền ở server.** Dữ liệu được đánh dấu mô phỏng. Người có `inventory.edit` có thể cập nhật số lượng demo trong hộp thoại chi tiết; thao tác chỉ ghi bảng demo riêng trên AWS, không sửa database nghiệp vụ.

**LIVE** chỉ hoạt động khi cả `CONFIG.liveApiEnabled` và `MP_LIVE_ENABLED` đều bật. Gateway kiểm tra phiên và quyền trước khi gọi hai endpoint cố định qua WireGuard:

```text
Trình duyệt → Nginx HTTPS → AWS Auth/RBAC Gateway → WireGuard → On-Premises FastAPI
```

Hợp đồng backend của nhóm được giữ nguyên:

```json
{ "status": "ok", "location": "on-premises" }
```

```json
{
  "source": "on-premises",
  "items": [
    { "code": "SP001", "name": "Laptop van phong", "quantity": 42 },
    { "code": "SP002", "name": "Man hinh", "quantity": 15 }
  ]
}
```

Trình duyệt không gọi IP VPN. Khi LIVE lỗi, không dùng demo thay thế. Chưa có API ghi kho LIVE nên quyền sửa không tạo ra thao tác ghi giả: server trả 501 cho yêu cầu ghi LIVE.

EC2, Nginx, VPN, S3, firewall và kết quả restore vẫn hiển thị chưa xác minh/chưa có giám sát khi không có bằng chứng đo thực tế. CPU/RAM/traffic MOCK có nhãn Demo Data; LIVE không bịa các chỉ số đó.

## Bám sát Phiếu giao đề 12

Đề tài **Thiết kế giải pháp hạ tầng Hybrid Cloud cho doanh nghiệp** được triển khai theo mô hình: dữ liệu nghiệp vụ nhạy cảm ở On-Premises, dịch vụ truy cập và Gateway ở AWS Public Cloud, kết nối giữa hai vùng qua WireGuard.

### Ma trận dữ liệu và dịch vụ

| Nhóm | Vị trí | Người truy cập | Lý do |
|---|---|---|---|
| Tồn kho, nhập/xuất, đơn hàng và thanh toán | SQLite tại TV2 On-Premises | Kho, Kinh doanh, Kế toán theo RBAC; AWS Gateway làm trung gian | Giữ dữ liệu nghiệp vụ nhạy cảm trong mạng nội bộ |
| Dashboard, Auth, Session, RBAC và API Gateway | AWS EC2/Nginx/FastAPI | Người dùng qua HTTPS; quản trị viên theo quyền | Cung cấp dịch vụ công khai nhưng kiểm soát tập trung |
| Bản sao khôi phục | Amazon S3 | IAM Role và người có `backup.view` | Tách bản sao khỏi máy nội bộ để phục hồi khi có sự cố |
| WireGuard, monitoring và audit | AWS + peer VPN | Kỹ thuật/IT theo quyền hạ tầng | Theo dõi kết nối, dịch vụ và sự cố |

### Hai vùng mạng và ranh giới tin cậy

```text
Browser ──HTTPS──> AWS EC2/Nginx ──> FastAPI Gateway
                                      │ Session · RBAC · CSRF
                                      │ WireGuard + X-API-Key
                                      ▼
                              TV2 FastAPI :8000
                                      │ transaction nghiệp vụ
                                      ▼
                              SQLite On-Premises

                              AWS IAM Role ──> Amazon S3 backup
```

Public Internet không truy cập trực tiếp SQLite, FastAPI TV2 hoặc địa chỉ VPN. Gateway chỉ gọi `MP_ONPREM_ORIGIN` cố định; API key chỉ tồn tại ở backend AWS.

### Đối chiếu yêu cầu và kiểm thử nghiệm thu

| Yêu cầu | Trạng thái |
|---|---|
| Phân loại tối thiểu 3 nhóm dữ liệu/dịch vụ | Đạt về thiết kế; ma trận ở trên và RBAC trong `docs/tv1/INVENTORY_RBAC_MATRIX.md` |
| Kiến trúc, luồng dữ liệu, ranh giới tin cậy, kết nối an toàn | Đạt; xem `docs/tv1/INVENTORY_SOURCE_ANALYSIS.md` và `docs/AUTH-RBAC.md` |
| Hai vùng mạng, dịch vụ ở mỗi vùng, kiểm soát luồng | Đạt phần chính qua EC2 + TV2 FastAPI + WireGuard; cần lưu bằng chứng firewall TV2 trực tiếp |
| Backup/đồng bộ và khôi phục | Backup 02:00, checksum/S3 và FastAPI đọc bản restore cô lập đã có; cron TV2 và RTO đầy đủ cần diễn tập riêng |

| Mã | Kịch bản | Trạng thái |
|---|---|---|
| KT1 | AWS gọi `/health` và `/inventory` của TV2 qua WireGuard | **PASS** |
| KT2 | Máy ngoài vùng không đọc dữ liệu nội bộ; API key sai/thiếu bị từ chối | **PASS có điều kiện**; cần bằng chứng firewall TV2 |
| KT3 | Ngắt liên kết, nối lại và đối chiếu dữ liệu sau phục hồi | **Chưa đóng**; chưa diễn tập ngắt/reconnect WireGuard production |

Phân công minh chứng: SV1 phụ trách phân loại và kiến trúc; SV2 phụ trách TV2/FastAPI/SQLite/WireGuard; SV3 phụ trách triển khai và backup/restore; SV4 phụ trách kiểm thử mất liên kết và phân quyền. Chi tiết vận hành, checklist và bằng chứng nằm trong [README bàn giao đầy đủ](docs/README_PROJECT_HANDOFF.md).

**Câu hỏi bảo vệ:** Đặt dữ liệu tại nội bộ không tự động làm hệ thống an toàn hơn. An toàn còn phụ thuộc WireGuard, firewall, API Key, RBAC, CSRF, IAM tối thiểu, backup có kiểm tra, giám sát và diễn tập khôi phục.

## Cấu trúc chính

```text
index.html
assets/
  css/style.css, responsive.css, auth.css
  js/app.js                  # View cũ, router có kiểm tra phiên/quyền
  js/auth-service.js         # Cookie session + CSRF; token không lưu localStorage
  js/permissions.js          # Lọc menu theo policy và phiên hiện tại
  js/users-view.js           # Tạo/khóa tài khoản, checkbox quyền, reset mật khẩu
  js/api-service.js          # Adapter dữ liệu từng trang, giữ MOCK/LIVE
  js/config.js, mock-data.js, charts.js
  data/access-policy.json    # Policy dùng chung frontend + server, không có secret
  data/demo.json             # Snapshot dữ liệu mẫu công khai, không phải dữ liệu thật
  fonts/, vendor/, images/
backend/
  app.py                     # API auth/users + gateway phân quyền dữ liệu
  store.py                   # SQLite, Argon2id, session, transaction quản trị
  settings.py, manage.py
  requirements.txt, requirements.lock, requirements-dev.txt
deployment/
  nginx-demo.conf            # HTTP showcase: chặn toàn bộ /api/*
  nginx-auth.conf.example    # HTTPS: mọi /api/* qua gateway, không bypass
  auth.env.example, minh-phat-auth.service
docs/AUTH-RBAC.md             # Hướng dẫn chi tiết localhost → AWS HTTPS
docs/README_PROJECT_HANDOFF.md # README bàn giao, kiến trúc, KT1–KT3 và vận hành
tests/server/, tests/browser/, tests/api-service.test.js
```

Database local ở `var/auth.sqlite3` (gitignored); production phải đặt ngoài web root, ví dụ `/var/lib/minh-phat-auth/auth.sqlite3`. Backend chỉ serve `index.html` và `assets/`, không serve cả repository.

## Kiểm thử

```bash
.venv/bin/python -m pip install -r backend/requirements-dev.txt
npm ci
npm test
npm run test:server
npm run check
npm run test:browser
```

Browser test dùng Chrome trên Mac; đổi `CHROME_PATH` nếu cần. Playwright tự chạy server trên `127.0.0.1:8080` với database tạm và tài khoản test riêng, rồi dừng server/xóa database khi xong. Dừng dev server cổng 8080 trước khi chạy. Không deploy `tests/serve_auth.py` hoặc dùng mật khẩu fixture cho tài khoản thật.

Test bao gồm 12 trường hợp bắt buộc: chưa đăng nhập, đúng menu cho từng vai trò, quyền tùy chỉnh, URL trái quyền, API 403, thu hồi quyền, đăng xuất, reload giữ phiên và không nhấp nháy nội dung trái quyền; đồng thời kiểm tra CSRF, cookie, hash mật khẩu, khóa/reset, quản trị viên cuối cùng và các tương tác dashboard cũ.

## Triển khai AWS

**Đọc [hướng dẫn Authentication/RBAC và triển khai HTTPS](docs/AUTH-RBAC.md)** trước khi thay Nginx đang chạy. Tài liệu ghi rõ lệnh nào chạy trên Mac và Ubuntu AWS, cách copy static/backend, tạo service, cấp chứng chỉ, bootstrap admin, cập nhật và nghiệm thu LIVE.

Không triển khai đăng nhập thật trên HTTP Public IP. Nếu chưa có HTTPS, chỉ dùng bản giới thiệu công khai **MOCK** (`authRequired: false`, LIVE tắt và Nginx chặn `/api/*`), không có tài khoản hoặc dữ liệu nhạy cảm. Đây là chế độ showcase tách biệt, không phải cơ chế phân quyền. Sau khi có HTTPS, giữ `authRequired: true` như source mặc định.

Để xem riêng bản static trên Mac sau khi chủ động đặt `authRequired: false`, dùng `npm run dev:demo` hoặc `python3 scripts/serve_demo.py`. Helper chỉ serve index/assets; không chạy HTTP server toàn repository vì dự án hiện đã có database tài khoản local.

Mẫu Basic Auth trực tiếp sang On-Premises trước đây đã được thay thế. Không để bất kỳ proxy API nội bộ nào đi vòng qua gateway RBAC.

## Kết quả kiểm tra bàn giao

Ngày **02/11/2026**, đã chạy thành công **45 kiểm thử backend, 27 kiểm thử trình duyệt và 8 kiểm thử data service**; kiểm tra cú pháp JavaScript và biên dịch Python đều đạt. Đã kiểm tra sáu màn hình cũ tại 320–1920 px, login/admin trên mobile, đối chiếu ảnh giao diện và các tài khoản có quyền khác nhau.

Đăng nhập/RBAC được kiểm thử với FastAPI/SQLite thật trên localhost; API On-Premises LIVE dùng fixture. Chưa SSH, đổi Nginx hoặc triển khai đăng nhập lên EC2 đang chạy. Cấu hình Nginx/TLS/systemd cần nghiệm thu trên Ubuntu theo hướng dẫn trước khi dùng tài khoản thật qua Internet.
