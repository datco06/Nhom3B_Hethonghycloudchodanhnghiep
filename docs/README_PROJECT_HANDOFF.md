# Hybrid Cloud Minh Phát

> Bản bàn giao mở rộng được hợp nhất từ workspace audit. Source chạy hiện tại nằm trực tiếp ở `backend/`, `assets/`, `deployment/`, `scripts/` và `tests/` của repository này; các đường dẫn `outputs/source-tv1/` hoặc `/opt/...` bên dưới là snapshot/production reference dùng để đối chiếu, không phải thư mục runtime local.

Nền tảng quản lý tồn kho và doanh thu cho doanh nghiệp giả định Minh Phát, được triển khai theo mô hình Hybrid Cloud:

```text
Trình duyệt
    │ HTTPS
    ▼
AWS EC2 · Nginx
    │ reverse proxy / cùng nguồn /api/*
    ▼
FastAPI Gateway AWS · Session · RBAC · CSRF
    │ WireGuard 10.77.0.1 → 10.77.0.3 · X-API-Key từ environment
    ▼
FastAPI On-Premises TV2
    │ transaction nghiệp vụ
    ▼
SQLite tồn kho và doanh thu
```

README này là tài liệu khởi động, vận hành, kiểm thử và bàn giao cho workspace hiện tại. Workspace chứa bản snapshot và bằng chứng nghiệm thu; không tự động đồng bộ ngược mọi thay đổi mới trên production.

## Trạng thái hiện tại

Mốc tài liệu: **29/11/2026**.

| Hạng mục | Trạng thái | Ghi chú |
|---|---|---|
| Website Dashboard AWS | Đã triển khai | Nginx phục vụ frontend và chuyển tiếp API cùng nguồn |
| Auth và session | Đã triển khai | Cookie production HttpOnly, Secure, SameSite phù hợp |
| RBAC và CSRF | Đã triển khai | Backend kiểm tra độc lập với frontend |
| Tồn kho LIVE | Đã kết nối đọc | Dữ liệu nguồn từ TV2 qua WireGuard |
| Nhập/xuất kho LIVE | Phụ thuộc contract TV2 | Không được coi là hoàn thành nếu TV2 chưa có API ghi tương thích |
| Đơn bán hàng | Đã tích hợp | Tách biệt với xuất kho |
| Báo cáo doanh thu | Đã kết nối | Report, thanh toán và hoàn tiền lấy từ TV2 |
| Monitoring | Đã có gateway/collector | Chỉ số nào chưa có nguồn thật phải hiển thị unavailable, không dùng mock |
| Backup lên S3 | Đã có timer và kiểm tra | Lịch tạo snapshot phía TV2 cần được xác minh riêng |
| Restore SQLite/FastAPI | Đã kiểm tra cô lập | SQLite đạt checksum/integrity; FastAPI đọc bản restore đạt, còn RTO ứng dụng đầy đủ và cron TV2 cần diễn tập riêng |
| RPO/RTO | Chưa chốt chính thức | Cần doanh nghiệp xác nhận mục tiêu nghiệp vụ |

> Không đưa API key, mật khẩu, private key, cookie phiên hoặc dữ liệu cá nhân thật vào source, README, commit, ảnh chụp hay báo cáo.

## Đối chiếu Phiếu giao đề 12

Đề tài này được xây dựng theo **Phiếu giao đề 12 – Thiết kế giải pháp hạ tầng Hybrid Cloud cho doanh nghiệp**. Bài toán doanh nghiệp là: dữ liệu nội bộ nhạy cảm cần được giữ tại On-Premises, trong khi Dashboard, cổng truy cập và các dịch vụ công khai được triển khai trên Public Cloud.

### Phạm vi bài toán

Minh Phát có các phòng ban Kho, Kinh doanh, Kế toán, Giám đốc và Kỹ thuật. Dữ liệu tồn kho, đơn hàng và thanh toán được lưu tại máy On-Premises; AWS cung cấp điểm truy cập HTTPS, Gateway, xác thực, phân quyền, giám sát và nơi lưu bản sao. Người dùng không truy cập trực tiếp vào SQLite hoặc địa chỉ VPN.

### Phân loại dữ liệu và dịch vụ

| Nhóm dữ liệu/dịch vụ | Vị trí chính | Người được truy cập | Lý do lựa chọn |
|---|---|---|---|
| Tồn kho và lịch sử nhập/xuất | SQLite tại On-Premises TV2 | Kho, Kinh doanh theo quyền; Gateway AWS là đường trung gian | Giữ dữ liệu nghiệp vụ nhạy cảm ở nội bộ, hạn chế bề mặt công khai |
| Đơn bán hàng, thanh toán, hoàn tiền | SQLite nghiệp vụ tại TV2 | Kinh doanh tạo đơn; Kế toán xác nhận; Giám đốc xem báo cáo | Bảo đảm nghiệp vụ và tính nhất quán được xử lý gần nguồn dữ liệu |
| Xác thực, session, RBAC, audit | SQLite riêng trên AWS | Gateway và quản trị viên được cấp quyền | Phục vụ đăng nhập và kiểm soát truy cập mà không mở DB nội bộ |
| Dashboard và API Gateway | AWS EC2/Nginx/FastAPI | Người dùng qua HTTPS | Cung cấp dịch vụ truy cập từ Internet và tập trung kiểm tra bảo mật |
| Bản sao khôi phục | Amazon S3, prefix riêng | Role AWS và tài khoản có `backup.view` | Tách bản sao khỏi TV2 để khôi phục khi máy nội bộ gặp sự cố |
| WireGuard, monitoring và nhật ký vận hành | AWS + các peer VPN | Kỹ thuật/IT theo `monitoring.view`, `cloud.view`, `topology.view` | Theo dõi kết nối, trạng thái dịch vụ và điều tra sự cố |

### Kiến trúc hai vùng và ranh giới tin cậy

```text
VÙNG CLOUD / PUBLIC ACCESS                         VÙNG NỘI BỘ / ON-PREMISES
┌──────────────────────────────┐                  ┌───────────────────────────┐
│ Browser                       │                  │ TV2 / máy chủ nội bộ      │
│   HTTPS                      │                  │ WireGuard 10.77.0.3       │
└──────────────┬───────────────┘                  │ FastAPI :8000             │
               │                                  │ SQLite tồn kho/doanh thu  │
┌──────────────▼───────────────┐                  └─────────────▲─────────────┘
│ Nginx + FastAPI Gateway AWS  │                                │
│ EC2 / WireGuard 10.77.0.1  │──────── VPN + API Key ──────────┘
│ Session · RBAC · CSRF       │
└──────────────┬───────────────┘
               │ IAM Role
        ┌──────▼──────┐
        │ Amazon S3   │  Bản sao DB + SHA-256 + manifest
        └─────────────┘
```

Ranh giới tin cậy nằm ở ba lớp: (1) HTTPS và session giữa trình duyệt với AWS, (2) Gateway/RBAC/CSRF trước khi chuyển tiếp, và (3) WireGuard + `X-API-Key` giữa AWS và TV2. Public Internet không được truy cập trực tiếp vào SQLite, FastAPI TV2 hoặc cổng nghiệp vụ nội bộ.

### Đối chiếu bốn yêu cầu bắt buộc

| Yêu cầu Phiếu 12 | Cách đề tài đáp ứng | Trạng thái bằng chứng |
|---|---|---|
| 1. Phân loại ít nhất 3 nhóm dữ liệu/dịch vụ, lập ma trận vị trí, người truy cập và lý do | Bảng phân loại ở trên, kết hợp ma trận RBAC theo vai trò | **Đạt về thiết kế** |
| 2. Vẽ kiến trúc, luồng dữ liệu, ranh giới tin cậy, kết nối an toàn và so sánh với mô hình hoàn toàn nội bộ | Sơ đồ AWS–WireGuard–TV2–S3, HTTPS, API Key, RBAC và bảng so sánh On-Premises/Public Cloud/Hybrid | **Đạt** |
| 3. Dựng hai vùng mạng, chạy dịch vụ ở mỗi vùng và kiểm soát luồng | AWS EC2/Nginx/FastAPI Gateway và TV2 FastAPI/SQLite qua WireGuard; AWS chỉ gọi origin cố định | **Đạt phần chính; cần bổ sung ảnh/log firewall TV2** |
| 4. Sao lưu/đồng bộ dữ liệu, xử lý mất liên kết và phục hồi sau khi nối lại | Snapshot TV2, SHA-256, manifest, S3, kiểm tra SQLite và FastAPI restore cô lập | **Đạt backup/restore; KT3 ngắt–nối VPN thật còn thiếu** |

### Kiểm thử nghiệm thu tối thiểu

| Mã | Kịch bản | Kết quả hiện có |
|---|---|---|
| **KT1** | Luồng được cấp phép giữa AWS và TV2 hoạt động qua WireGuard; `/health` và `/inventory` trả dữ liệu đúng | **PASS** – API LIVE và handshake WireGuard đã có bằng chứng |
| **KT2** | Máy ngoài vùng không đọc trực tiếp dữ liệu nội bộ; API key sai/thiếu bị từ chối | **PASS có điều kiện** – cổng AWS nội bộ không public, key sai trả 403; firewall TV2 cần minh chứng trực tiếp |
| **KT3** | Ngắt liên kết, quan sát trạng thái lỗi, nối lại, rồi kiểm tra dữ liệu mẫu sau phục hồi | **CHƯA ĐÓNG** – đã thử lỗi upstream cô lập nhưng chưa diễn tập ngắt/reconnect WireGuard production |

Không dùng ảnh giao diện hoặc dữ liệu mock để thay cho KT1–KT3. Mỗi ca phải ghi thời gian, môi trường, lệnh kiểm tra, expected, actual và bằng chứng.

### Phân công và minh chứng cá nhân

| Vai trò theo Phiếu 12 | Phần việc trong đề tài | Minh chứng cần nộp |
|---|---|---|
| **SV1** | Phân loại dữ liệu, lựa chọn Hybrid Cloud, thiết kế kiến trúc và luồng dữ liệu | Bảng phân loại, sơ đồ kiến trúc, so sánh mô hình, giải thích ranh giới tin cậy |
| **SV2** | Cấu hình vùng On-Premises, FastAPI, SQLite, WireGuard và firewall | Cấu hình service, route/handshake, API contract, log FastAPI và firewall |
| **SV3** | Triển khai dịch vụ, backup/sync và phục hồi | Log snapshot, checksum, manifest, S3, ảnh/JSON restore và thời gian thực hiện |
| **SV4** | Kiểm thử mất liên kết, quyền truy cập và nghiệm thu | Kịch bản KT1–KT3, kết quả PASS/FAIL/BLOCKED, log trước/sau khi nối lại |

Một thành viên có thể đảm nhiệm nhiều vai trò, nhưng hồ sơ cuối phải ghi rõ ai thực hiện phần nào và đính kèm bằng chứng tương ứng.

### Sản phẩm bàn giao và câu hỏi bảo vệ

Hồ sơ nên gồm README này, sơ đồ kiến trúc, ma trận dữ liệu/RBAC, cấu hình hoặc script triển khai, API contract, bằng chứng KT1–KT3, backup/restore, báo cáo kiểm thử và hướng dẫn rollback.

**Câu hỏi chuẩn bị:** Đặt dữ liệu tại nội bộ có tự động làm hệ thống an toàn hơn không? **Không.** On-Premises chỉ là một lớp giảm phơi lộ dữ liệu. Mức an toàn thực tế còn phụ thuộc vào WireGuard, firewall, API Key, RBAC, CSRF, mã hóa, IAM tối thiểu, backup có kiểm tra, giám sát và diễn tập khôi phục. Nếu máy nội bộ bị chiếm quyền hoặc backup/public policy sai, dữ liệu vẫn có thể bị lộ.

### Kết luận bám đề

Đề tài **đúng chủ đề và đã đáp ứng phần lớn yêu cầu thiết kế/triển khai Hybrid Cloud**. Bản audit hiện ghi nhận trạng thái **CONDITIONALLY READY**, không phải “đạt tuyệt đối”: backup 02:00, checksum/S3 và FastAPI đọc bản restore cô lập đã có bằng chứng; còn cần hoàn tất log cron TV2, firewall trực tiếp, IAM tối thiểu và một ca ngắt–nối WireGuard thật để đóng toàn bộ KT3.

## Mục lục

- [Mục tiêu và phạm vi](#mục-tiêu-và-phạm-vi)
- [Đối chiếu Phiếu giao đề 12](#đối-chiếu-phiếu-giao-đề-12)
- [Kiến trúc](#kiến-trúc)
- [Luồng nghiệp vụ](#luồng-nghiệp-vụ)
- [Cấu trúc workspace](#cấu-trúc-workspace)
- [Đường dẫn production](#đường-dẫn-production)
- [API và hợp đồng tích hợp](#api-và-hợp-đồng-tích-hợp)
- [Xác thực và phân quyền](#xác-thực-và-phân-quyền)
- [Cấu hình môi trường](#cấu-hình-môi-trường)
- [Chạy local an toàn](#chạy-local-an-toàn)
- [Triển khai AWS](#triển-khai-aws)
- [Vận hành TV2 và WireGuard](#vận-hành-tv2-và-wireguard)
- [Backup và restore](#backup-và-restore)
- [Monitoring](#monitoring)
- [Kiểm thử](#kiểm-thử)
- [Demo theo vai trò](#demo-theo-vai-trò)
- [Xử lý sự cố](#xử-lý-sự-cố)
- [Rollback](#rollback)
- [Bảo mật](#bảo-mật)
- [Việc cần hoàn thiện](#việc-cần-hoàn-thiện)
- [Tài liệu liên quan](#tài-liệu-liên-quan)

## Mục tiêu và phạm vi

### Mục tiêu kỹ thuật

1. Cho người dùng truy cập Dashboard bằng HTTPS.
2. Giữ xác thực, session, RBAC và CSRF ở backend AWS.
3. Không cho trình duyệt truy cập trực tiếp SQLite hoặc IP VPN.
4. Chuyển các request nghiệp vụ được phép qua WireGuard tới TV2.
5. Để TV2 là nguồn dữ liệu tồn kho và doanh thu nghiệp vụ.
6. Có backup SQLite kèm SHA-256 và manifest trên S3.
7. Có kiểm thử lỗi xác thực, phân quyền, upstream, idempotency và dữ liệu không hợp lệ.

### Phạm vi TV1

- FastAPI Gateway trên AWS.
- Frontend HTML/CSS/JavaScript ES6.
- Nginx reverse proxy và HTTPS.
- Session authentication, RBAC, CSRF và audit.
- Proxy cố định tới TV2 qua WireGuard.
- Dashboard tồn kho, doanh thu, backup và monitoring.
- Test, deployment script, tài liệu vận hành và rollback.

### Phạm vi TV2

- FastAPI nội bộ tại `10.77.0.3:8000`.
- SQLite nguồn nghiệp vụ.
- API key nội bộ qua header `X-API-Key`.
- Transaction nhập/xuất, đơn hàng, thanh toán và hoàn tiền.
- Cron/scheduler tạo snapshot và manifest.

### Phạm vi TV3 hoặc người vận hành mạng

- Peer WireGuard, firewall, routing và handshake.
- Kiểm tra cổng chỉ mở trên mạng VPN.
- Hỗ trợ chứng minh backup/restore và tình trạng máy chủ.

## Kiến trúc

### Thành phần

| Thành phần | Vai trò | Dữ liệu chính |
|---|---|---|
| Browser | Hiển thị Dashboard và gửi request cùng nguồn | Không lưu secret, không truy cập SQLite |
| Nginx trên EC2 | TLS termination, static files, reverse proxy | Không xử lý nghiệp vụ |
| FastAPI Gateway AWS | Auth, RBAC, CSRF, validation, upstream proxy | Auth DB, audit, cấu hình environment |
| WireGuard | Mạng riêng AWS–On-Premises | Peer key và route |
| FastAPI TV2 | Nghiệp vụ nguồn và kiểm tra transaction | SQLite tồn kho/doanh thu |
| S3 | Lưu bản sao backup | DB, `.sha256`, manifest |
| Collector AWS | Đọc trạng thái service, VPN, backup, tài nguyên | Dữ liệu monitoring ngắn hạn |

### Luồng request

```mermaid
sequenceDiagram
    participant U as Người dùng
    participant N as Nginx AWS
    participant G as FastAPI Gateway
    participant W as WireGuard
    participant T as FastAPI TV2
    participant D as SQLite TV2

    U->>N: HTTPS /api/* + session cookie
    N->>G: Chuyển tiếp loopback
    G->>G: Session + RBAC + CSRF + Pydantic validation
    G->>W: Origin cố định + X-API-Key từ environment
    W->>T: Request qua 10.77.0.3:8000
    T->>D: Transaction nghiệp vụ
    D-->>T: Kết quả và lịch sử
    T-->>G: JSON + HTTP status
    G-->>N: JSON đã lọc lỗi nội bộ
    N-->>U: Kết quả cùng nguồn
```

### Nguyên tắc dữ liệu

- SQLite nghiệp vụ nằm ở TV2.
- Auth DB nằm riêng ở AWS.
- Frontend chỉ gọi endpoint `/api/*` cùng nguồn.
- API key TV2 chỉ được đọc ở backend AWS.
- Không tin số lượng, giá trị hoặc quyền do browser tự gửi mà chưa validate.
- Giao dịch ghi dữ liệu cần transaction và idempotency key/transaction ID.
- Timeout sau POST là trạng thái **chưa xác định**, không tự retry nếu chưa biết idempotency đã được bảo đảm.

## Luồng nghiệp vụ

### Tồn kho

1. Người dùng có `inventory.view` mở trang Quản lý tồn kho.
2. Gateway kiểm tra session và quyền.
3. Gateway gọi TV2 `/inventory` qua WireGuard.
4. TV2 đọc SQLite và trả mã sản phẩm, tên và số lượng.
5. Dashboard hiển thị số liệu LIVE và nguồn `On-Premises`.

Xuất kho không tự tạo doanh thu. Xuất vì điều chuyển, hỏng, nội bộ hoặc nghiệp vụ khác phải được phân biệt với đơn bán hàng.

### Tạo đơn bán hàng

1. Kinh doanh có `sales.create` tạo đơn gồm mã đơn, khách hàng, sản phẩm, số lượng, đơn giá và thời gian.
2. Gateway validate số nguyên dương, giới hạn độ dài và product code.
3. TV2 ghi đơn trong SQLite với trạng thái ban đầu phù hợp, thường là `PENDING`.
4. Retry cùng transaction ID trả kết quả idempotent hoặc conflict có chủ đích.

### Thanh toán và doanh thu

1. Kế toán có `revenue.view` xem báo cáo.
2. Kế toán có `payments.manage` xác nhận thanh toán hoặc tạo hoàn tiền.
3. `/revenue/report` tổng hợp theo khoảng ngày.
4. Đơn hủy không được tính như đơn bán hợp lệ.
5. Hoàn tiền được tách khỏi doanh thu ghi nhận và thực thu.

Các chỉ tiêu:

- **Tổng giá trị đơn**: tổng giá trị đơn hợp lệ theo kỳ, không tính đơn hủy.
- **Doanh thu ghi nhận**: giá trị đơn đã đạt trạng thái nghiệp vụ hợp lệ.
- **Thực thu**: khoản thanh toán đã xác nhận.
- **Hoàn tiền**: khoản đã hoàn, hiển thị riêng và không biến thành doanh thu mới.

### Monitoring

- Health API được phân biệt với trạng thái VPN.
- HTTP 403 từ TV2 là lỗi xác thực API key, không phải tự động kết luận VPN offline.
- Timeout/connection error hiển thị unavailable hoặc lỗi kết nối.
- CPU, RAM, disk có ngưỡng warning 80% và critical 90% nếu collector cung cấp số liệu.
- Dữ liệu không có nguồn thật phải hiển thị `Chưa có dữ liệu`, không thay bằng số mô phỏng trong LIVE.

### Backup

1. TV2 tạo DB snapshot nhất quán.
2. TV2 tạo SHA-256 và manifest.
3. AWS staging chờ đủ ba tệp.
4. AWS kiểm tra checksum và SQLite read-only.
5. AWS upload lên S3 bằng IAM Role.
6. Marker `.done` chỉ ghi sau khi cả ba upload thành công.
7. Dashboard chỉ hiển thị bộ backup đủ tệp và kết quả kiểm tra.

## Cấu trúc workspace

```text
.
├── README.md                         # Tài liệu tổng thể này
├── outputs/
│   ├── source-tv1/                   # Snapshot source TV1 đã bàn giao
│   │   ├── backend/                  # FastAPI Gateway và helper
│   │   ├── frontend/                 # HTML/JS phục vụ Dashboard
│   │   └── ops/                      # Collector, systemd unit, verify script
│   ├── docs/tv1/                     # Tài liệu kiến trúc, test, bảo mật, runbook
│   ├── *.zip                         # Gói bàn giao và bằng chứng
│   └── bao-cao-hybrid-cloud-minh-phat-tv1.pdf
├── work/
│   ├── live-reference/               # Bản khảo sát production đã thu thập
│   ├── candidate/                    # Bản ứng viên trước triển khai
│   ├── audit-20261117/               # Audit và test độc lập
│   ├── restore-tv2-20261118/         # Bộ restore SQLite kiểm thử
│   ├── deploy-tv1.sh                 # Script triển khai TV1 có rollback
│   └── baseline.sha256               # Checksum baseline
└── fill_report.py                    # Tiện ích tạo báo cáo cá nhân DOCX
```

`work/` có thể chứa dữ liệu khảo sát, ảnh hoặc artefact trung gian. Không coi toàn bộ thư mục này là source production và không copy mù toàn bộ vào EC2.

`outputs/source-tv1/` là snapshot bàn giao theo thời điểm audit. Khi triển khai lại, phải đối chiếu với source đang chạy trên EC2, kiểm tra Git/diff và xác nhận các route mới (đặc biệt doanh thu và monitoring) đã có trong bản sẽ phát hành.

## Đường dẫn production

| Hạng mục | Đường dẫn/giá trị |
|---|---|
| Domain | `https://could-hybrid.duckdns.org` |
| Backend TV1 | `/opt/minh-phat/backend/` |
| Frontend TV1 | `/srv/minh-phat-preview/` |
| Auth DB | `/var/lib/minh-phat-auth/auth.sqlite` |
| Auth service | `minh-phat-auth.service` |
| Nginx | `nginx.service` |
| WireGuard AWS | `wg-quick@wg0.service`, `10.77.0.1` |
| WireGuard TV2 | `10.77.0.3` |
| TV2 FastAPI | `http://10.77.0.3:8000` |
| S3 bucket | `minhphat-hybrid-backup-2026` |
| S3 prefix | `onprem-backups/` |

Đường dẫn IP, service name và bucket phải được xác minh lại trước mỗi lần triển khai mới. Không đưa giá trị secret vào README.

## API và hợp đồng tích hợp

### AWS Gateway

| Method | Endpoint | Quyền/điều kiện |
|---|---|---|
| POST | `/api/auth/login` | JSON username/password; tạo session |
| GET | `/api/auth/me` | Session hợp lệ |
| GET | `/api/auth/permissions` | Session hợp lệ |
| POST | `/api/auth/logout` | Session + CSRF theo cơ chế hiện tại |
| POST | `/api/auth/change-password` | Session + CSRF |
| GET | `/api/users` | `users.manage` |
| POST/PATCH | `/api/users...` | `users.manage` + CSRF |
| GET | `/api/health` | Session và quyền Dashboard/Cloud/Topology/Monitoring |
| GET | `/api/inventory` | `inventory.view` |
| PATCH | `/api/inventory/{code}` | `inventory.view` + `inventory.edit`; chỉ Demo nếu TV2 chưa hỗ trợ ghi LIVE |
| GET | `/api/pages/{page_id}` | Permission của trang |
| GET | `/api/backup` | `backup.view` |
| GET | `/api/monitoring/summary` | `monitoring.view` |
| POST | `/api/revenue/orders` | `sales.create` |
| GET | `/api/revenue/orders` | `revenue.view` hoặc quyền báo cáo tương ứng |
| GET | `/api/revenue/report` | `revenue.view` |
| POST | `/api/revenue/payments` | `payments.manage` |
| POST | `/api/revenue/refunds` | `payments.manage` |

### TV2 internal API

| Method | Endpoint | Mục đích |
|---|---|---|
| GET | `/health` | Kiểm tra FastAPI và vị trí nguồn |
| GET | `/inventory` | Đọc tồn kho từ SQLite |
| POST | `/inventory/import` | Nhập kho nếu contract đã bật |
| POST | `/inventory/export` | Xuất kho nếu contract đã bật |
| GET | `/inventory/transactions` | Lịch sử nhập/xuất nếu đã bật |
| POST | `/revenue/orders` | Tạo đơn bán hàng |
| GET | `/revenue/orders` | Danh sách đơn |
| GET | `/revenue/report` | Tổng hợp doanh thu |
| POST | `/revenue/payments` | Xác nhận thanh toán |
| POST | `/revenue/refunds` | Ghi hoàn tiền |

TV2 phải xác nhận endpoint thật, schema, status code và idempotency trước khi coi tích hợp là LIVE. Gateway không được giả thành công nếu TV2 trả `501`, `503`, timeout hoặc contract chưa có.

### Quy ước lỗi

| Mã | Ý nghĩa |
|---|---|
| 401 | Chưa đăng nhập hoặc session không hợp lệ |
| 403 | Thiếu quyền, sai Origin/CSRF hoặc TV2 từ chối API key |
| 409 | Xung đột nghiệp vụ, thiếu tồn kho, giao dịch trùng có chủ đích |
| 422 | Request không hợp lệ theo Pydantic/schema |
| 501 | Upstream chưa hỗ trợ endpoint |
| 503/504 | TV2/VPN/upstream không sẵn sàng hoặc timeout |

## Xác thực và phân quyền

### Quyền chính

| Permission | Ý nghĩa |
|---|---|
| `dashboard.view` | Tổng quan hệ thống |
| `cloud.view` | Hạ tầng Cloud |
| `topology.view` | Sơ đồ Hybrid Cloud |
| `inventory.view` | Xem tồn kho |
| `inventory.edit` | Ghi tồn kho; chỉ cấp khi backend và TV2 hỗ trợ |
| `backup.view` | Xem backup và trạng thái restore |
| `monitoring.view` | Xem số liệu giám sát |
| `revenue.view` | Xem đơn và báo cáo doanh thu |
| `sales.create` | Tạo đơn bán hàng |
| `payments.manage` | Xác nhận thanh toán và hoàn tiền |
| `users.manage` | Quản lý tài khoản và quyền |

### Gợi ý quyền theo vai trò

| Vai trò | Nên cấp |
|---|---|
| Quản trị/IT | Quyền hạ tầng cần thiết, `users.manage` theo chính sách nội bộ |
| Giám đốc | `dashboard.view`, `inventory.view`, `revenue.view` |
| Kế toán | `revenue.view`, `payments.manage`; thêm `dashboard.view` nếu cần vào tổng quan |
| Kinh doanh | `dashboard.view`, `inventory.view`, `sales.create` |
| Kho vận | `inventory.view`; `inventory.edit` chỉ khi được phê duyệt |

Vai trò chỉ là nhãn. Gateway đọc quyền lưu trên từng tài khoản ở mỗi request. Đổi nhãn role không được xem là tự động cấp hoặc thu hồi quyền nếu cơ chế store hiện tại không thực hiện điều đó.

## Cấu hình môi trường

Các biến cần có ở backend production:

```dotenv
MP_ENV=production
MP_PUBLIC_ORIGIN=https://could-hybrid.duckdns.org
MP_ONPREM_ORIGIN=http://10.77.0.3:8000
MP_LIVE_ENABLED=true
MP_STATIC_ROOT=/srv/minh-phat-preview
MP_AUTH_DB=/var/lib/minh-phat-auth/auth.sqlite
# MP_ONPREM_API_KEY được nạp từ secret manager hoặc file quyền 0600; không ghi giá trị vào README.
```

Quy tắc:

- File environment thuộc root hoặc service account phù hợp, mode tối thiểu `0600`.
- Không ghi API key vào command line, shell history, JavaScript, HTML, log hoặc screenshot.
- Không nhận upstream URL từ browser.
- Không đổi `MP_ONPREM_ORIGIN` sang host tùy ý để “test nhanh”.
- Sau khi đổi key, restart đúng service và kiểm tra biến đã nạp trong tiến trình mà không in giá trị secret.

## Chạy local an toàn

### Chuẩn bị

Source snapshot không kèm một `requirements.txt` production đầy đủ ở root. Trước khi dựng môi trường mới, cần lấy dependency lock từ môi trường triển khai hoặc bổ sung file requirements đã được phê duyệt.

Ví dụ tạo virtualenv riêng:

```bash
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
# Cài dependency theo requirements đã được phê duyệt
```

### Chạy backend thử nghiệm

```bash
cd outputs/source-tv1
source ../../.venv/bin/activate
uvicorn backend.app:app --host 127.0.0.1 --port 18080
```

Không trỏ local test vào SQLite production hoặc TV2 production nếu chưa có phê duyệt. Dùng auth DB và database thử nghiệm riêng.

### Kiểm tra cú pháp

```bash
python -m compileall outputs/source-tv1/backend
```

JavaScript:

```bash
node --check outputs/source-tv1/frontend/assets/js/app.js
node --check outputs/source-tv1/frontend/assets/js/api-service.js
```

Nếu máy không có `node`, dùng runtime Node được cấp bởi workspace dependencies hoặc chạy test JavaScript trong CI.

## Triển khai AWS

Không deploy trực tiếp khi chưa có backup, diff và rollback. Các lệnh dưới đây là runbook; hãy thay đúng host/key/service theo môi trường thật.

### 1. Kiểm tra trước deploy

```bash
git status --short
git diff --check
sha256sum -c work/baseline.sha256
python -m compileall outputs/source-tv1/backend
```

Kiểm tra không có secret:

```bash
rg -n --hidden -g '!*.pyc' \
  '(API_SECRET_KEY|MP_ONPREM_API_KEY|BEGIN (RSA|OPENSSH|EC) PRIVATE KEY|X-API-Key)' .
```

Lệnh này chỉ tìm dấu hiệu; không copy secret vào output hoặc commit.

### 2. Backup file production

Trên EC2:

```bash
stamp=$(date -u +%Y%m%dT%H%M%SZ)
sudo mkdir -m 0700 -p "/var/backups/minh-phat/$stamp"
sudo cp -a /opt/minh-phat/backend/app.py \
  /srv/minh-phat-preview/index.html \
  /srv/minh-phat-preview/assets/js/app.js \
  "/var/backups/minh-phat/$stamp/"
```

Nếu thay `api-service.js`, backup file đó riêng trước khi chép.

### 3. Chép và kiểm tra

```bash
scp -i "$HOME/Downloads/minhphat-cloud-key.pem" \
  outputs/source-tv1/backend/app.py ubuntu@<EC2_HOST>:/tmp/app.py.new

ssh -i "$HOME/Downloads/minhphat-cloud-key.pem" ubuntu@<EC2_HOST> \
  'sudo install -o root -g root -m 0644 /tmp/app.py.new /opt/minh-phat/backend/app.py && rm -f /tmp/app.py.new'
```

Nên dùng script triển khai có staging, checksum và rollback thay vì chép từng file bằng tay khi triển khai nhiều file.

### 4. Restart và smoke test

```bash
sudo nginx -t
sudo systemctl daemon-reload
sudo systemctl restart minh-phat-auth.service
sudo systemctl is-active minh-phat-auth.service nginx wg-quick@wg0.service
curl -I --max-time 10 https://could-hybrid.duckdns.org/
```

Test API cần session phù hợp; không dùng `curl` public để kết luận endpoint protected đã hoạt động nếu request không có cookie.

## Vận hành TV2 và WireGuard

### Kiểm tra service

Trên TV2:

```bash
sudo systemctl status minhphat-api.service --no-pager
sudo systemctl is-active wg-quick@wg0.service
sudo wg show
sudo ss -lntp | grep ':8000'
```

Kết quả tối thiểu:

- FastAPI active và lắng nghe `10.77.0.3:8000`.
- WireGuard có peer và handshake gần đây.
- Firewall chỉ cho phép nguồn VPN cần thiết tới TCP 8000.
- `/health` với API key đúng trả 200.
- Thiếu hoặc sai API key trả 401/403.

### Đổi API key an toàn

Không dán key vào command line hoặc chat. Tạo key trên máy quản trị:

```bash
umask 077
openssl rand -hex 32 > "$HOME/.minhphat-api-key.new"
chmod 600 "$HOME/.minhphat-api-key.new"
```

TV2 nạp key vào nguồn cấu hình thật, restart FastAPI và kiểm tra `/health`/`/inventory`. Sau khi TV2 báo đã sẵn sàng, TV1 nạp cùng key vào environment backend bằng script đồng bộ tương tác. Chỉ xóa file trung gian sau khi hai bên đã xác nhận thành công.

## Backup và restore

### Kiểm tra timer AWS

```bash
sudo systemctl list-timers minhphat-s3-upload.timer minhphat-observe.timer --all --no-pager
sudo journalctl -u minhphat-s3-upload.service -n 50 --no-pager
```

Timer upload AWS quan sát được chạy theo chu kỳ **5 phút**. Đây là chu kỳ upload/collector phía AWS, không tự khẳng định TV2 tạo snapshot mỗi 5 phút. Lịch TV2 phải được xác minh bằng `crontab`, systemd timer hoặc scheduler thực tế.

### Kiểm tra cron TV2

```bash
sudo crontab -l
systemctl is-active cron.service
sudo journalctl -u cron.service --since today --no-pager
sudo stat -c '%y %n' /root/minh-phat-onprem-lab/auto_backup.py \
  /root/minh-phat-onprem-lab/backup_automation.log
```

Đối chiếu timezone, thời điểm tạo DB, checksum, manifest, retry và tuổi snapshot. Không đánh dấu backup đạt chỉ vì file script tồn tại.

### Restore độc lập

Quy trình tối thiểu:

1. Tải ba tệp của cùng một bộ: `.db`, `.db.sha256`, `.manifest.txt`.
2. Đặt vào thư mục tạm mode `0700`.
3. Kiểm tra `sha256sum --check`.
4. Mở SQLite read-only.
5. Chạy `PRAGMA integrity_check` và `PRAGMA foreign_key_check`.
6. Đối chiếu schema, số bản ghi và manifest.
7. Chỉ sau đó mới chạy FastAPI thử nghiệm bằng bản copy, bind loopback và cổng khác.
8. Dừng tiến trình thử nghiệm, không thay DB production.

Bản restore độc lập không đồng nghĩa đã kiểm thử RTO của toàn bộ ứng dụng. Phải đo thêm thời gian cài runtime, nạp cấu hình, khởi động service, kiểm tra API và kết nối Gateway.

## Monitoring

### Kiểm tra trực tiếp

```bash
sudo systemctl status minhphat-observe.timer minhphat-observe.service --no-pager
sudo journalctl -u minhphat-observe.service -n 30 --no-pager
sudo systemctl status nginx minh-phat-auth wg-quick@wg0 --no-pager
```

### Diễn giải trạng thái

| Trạng thái | Ý nghĩa |
|---|---|
| `online`/`running` | Nguồn kiểm tra phản hồi đúng |
| `offline` | Không kết nối hoặc không phản hồi trong timeout |
| `error` | Có phản hồi nhưng lỗi xác thực/schema/HTTP |
| `stale` | Có dữ liệu cũ nhưng quá ngưỡng tuổi |
| `unknown`/`unavailable` | Chưa có nguồn đo hoặc không đủ quyền |

Không suy luận VPN offline chỉ từ HTTP 403. Không suy luận backup thành công chỉ từ timer active. Không suy luận EC2 khỏe chỉ từ `/health` TV2.

## Kiểm thử

### Smoke test sau deploy

```bash
curl -fsSI --max-time 10 https://could-hybrid.duckdns.org/
curl -fsS --max-time 10 https://could-hybrid.duckdns.org/assets/js/app.js
sudo nginx -t
sudo systemctl is-active minh-phat-auth nginx wg-quick@wg0
```

### Auth/RBAC

- Chưa đăng nhập gọi endpoint protected → 401.
- User thiếu permission → 403.
- Sai Origin/CSRF với POST/PATCH → bị từ chối.
- Thu hồi permission → request kế tiếp bị chặn.
- `users.manage` là điều kiện riêng cho quản lý tài khoản.
- Cookie không được lưu trong `localStorage`.

### Inventory

- `/api/inventory` trả `source=on-premises` và danh sách mã duy nhất.
- Quantity phải là số nguyên không âm.
- TV2 offline hiển thị lỗi/unavailable, không chuyển sang mock trong LIVE.
- PATCH inventory chỉ được ghi Demo nếu TV2 chưa cung cấp contract ghi LIVE.

### Revenue

- Tạo đơn hợp lệ → 201 và tổng giá trị đúng.
- Cùng transaction ID → idempotent hoặc conflict được quy định.
- Đơn hủy không tính doanh thu.
- Xác nhận thanh toán → thực thu tăng đúng.
- Thanh toán trùng không tạo thêm giao dịch.
- Hoàn tiền không vượt số đã thu → 409 nếu vi phạm.
- Report rỗng → số 0 và trạng thái empty, không tự sinh số liệu.
- Sai quyền Kinh doanh/Kế toán → 403.

### Upstream và mạng

- API key sai → lỗi an toàn, không lộ secret.
- TV2 trả 403 → Gateway không nhầm thành user RBAC 403.
- Timeout → 503/504 phù hợp; POST timeout không retry mù.
- Host upstream luôn là origin cấu hình, không lấy từ browser.
- WireGuard handshake và HTTP health được kiểm tra ở hai lớp riêng.

### Backup/restore

- Đủ ba tệp cùng một bộ.
- Checksum đúng.
- SQLite integrity và foreign key đúng.
- Upload lỗi không ghi marker thành công.
- Retry không tạo bản backup giả hoặc đọc file đang ghi.
- Restore thử nghiệm không chạm DB production.

### Lệnh kiểm tra source

```bash
python -m compileall outputs/source-tv1/backend
git diff --check
unzip -t outputs/minh-phat-tv1-ban-giao.zip
```

Kết quả chi tiết và bằng chứng nằm trong `outputs/docs/tv1/06-TEST-RESULTS.md` và thư mục full audit.

## Demo theo vai trò

### Kinh doanh

1. Đăng nhập tài khoản có `sales.create`.
2. Mở trang tạo đơn bán hàng.
3. Chọn sản phẩm, nhập số lượng, đơn giá, khách hàng và mã đơn.
4. Xác nhận; kiểm tra HTTP/result và đơn xuất hiện trong danh sách.
5. Không xác nhận thanh toán thay Kế toán.

### Kế toán

1. Đăng nhập tài khoản có `revenue.view` và `payments.manage`.
2. Mở Báo cáo doanh thu.
3. Chọn khoảng ngày và tải report.
4. Đối chiếu tổng giá trị đơn, doanh thu ghi nhận, thực thu và hoàn tiền.
5. Chọn đơn `PENDING` để xác nhận thanh toán.
6. Thử thao tác lần hai để chứng minh idempotency/conflict.
7. Hoàn một phần và kiểm tra số tiền hoàn tách riêng.

### Kho vận

1. Đăng nhập với `inventory.view`.
2. Mở tồn kho và lịch sử.
3. Đối chiếu mã sản phẩm và quantity với TV2.
4. Không tự coi xuất kho là doanh thu.

### Giám đốc

1. Đăng nhập với `revenue.view` và các quyền xem được cấp.
2. Xem báo cáo theo ngày/tháng.
3. Không thực hiện thanh toán nếu không có `payments.manage`.

### IT/Quản trị

1. Kiểm tra service, WireGuard, monitoring và backup.
2. Quản lý tài khoản chỉ khi có `users.manage`.
3. Không dùng quyền quản trị để bỏ qua CSRF, Origin hoặc validation.

## Xử lý sự cố

| Hiện tượng | Kiểm tra trước | Cách xử lý an toàn |
|---|---|---|
| Website không mở | DNS, security group, Nginx, HTTPS | Không restart hàng loạt; xem `nginx -t` và journal |
| 401 trên API | Session cookie, thời hạn phiên | Đăng nhập lại; không chia sẻ cookie |
| 403 trên API | Permission, Origin, CSRF, API key TV2 | Xác định lớp từ chối trước khi sửa quyền |
| Tồn kho trống | `/api/health`, `/api/inventory`, WireGuard | Không chuyển LIVE sang mock; xác minh TV2 |
| Doanh thu không có số | Khoảng ngày, report TV2, quyền `revenue.view` | Kiểm tra dữ liệu đơn thật; không nhập số thủ công vào frontend |
| Thu tiền bị từ chối | Trạng thái đơn, payment đã có chưa | Refresh report; không bấm lặp trên đơn đã COMPLETED |
| Health “Chưa kết nối” nhưng report có data | Gọi trực tiếp `/api/health` | Sửa health probe của luồng page, không kết luận TV2 offline ngay |
| Backup chưa đủ bộ | DB, checksum, manifest và mtime | Chờ snapshot hoàn tất; không upload file đang ghi |
| Handshake cũ | `wg show`, byte transfer và HTTP | Đối chiếu nhiều tín hiệu; handshake cũ riêng lẻ chưa đủ kết luận |

## Rollback

### Nguyên tắc

- Dừng rollout nếu smoke test thất bại.
- Giữ bản backup bất biến.
- Khôi phục đúng file đã thay, không xóa database.
- Restart đúng service, rồi kiểm tra Nginx và endpoint.
- Ghi lại thời điểm, người thực hiện và kết quả.

### Rollback thủ công tối thiểu

```bash
sudo systemctl stop minhphat-observe.timer || true
sudo cp -a /var/backups/minh-phat/<STAMP>/app.py /opt/minh-phat/backend/app.py
sudo cp -a /var/backups/minh-phat/<STAMP>/index.html /srv/minh-phat-preview/index.html
sudo cp -a /var/backups/minh-phat/<STAMP>/app.js /srv/minh-phat-preview/assets/js/app.js
sudo systemctl restart minh-phat-auth.service
sudo nginx -t
sudo systemctl is-active minh-phat-auth nginx wg-quick@wg0
```

Không dùng `git reset --hard`, `rm -rf` hoặc ghi đè rộng nếu chưa xác định chính xác target. Script `work/deploy-tv1.sh` có logic staging/rollback cho các đợt triển khai đã được thiết kế.

## Bảo mật

### Bắt buộc

- HTTPS hợp lệ trước khi dùng tài khoản thật.
- Cookie session `HttpOnly`, `Secure`, `SameSite` và `Path=/`.
- Password hash bằng Argon2id.
- CSRF cho mọi request ghi.
- RBAC ở backend, không tin frontend.
- API key TV2 chỉ ở environment backend.
- WireGuard chỉ định peer và route cần thiết.
- Firewall TV2 chỉ mở TCP 8000 từ IP VPN được phép.
- S3 Block Public Access và IAM least privilege.
- Backup checksum, manifest, mode file hạn chế và staging `0700`.
- Log không chứa password, API key, cookie hoặc request body nhạy cảm.

### Không được làm

- Đưa secret vào Git, README, ảnh chụp hoặc chat.
- Cho browser gọi `10.77.0.3:8000` trực tiếp.
- Nhận URL upstream từ request browser.
- Cấp `inventory.edit`, `payments.manage` hoặc `users.manage` theo kiểu mặc định cho mọi user.
- Đánh dấu PASS khi chỉ có mock.
- Tự retry POST sau timeout chưa rõ trạng thái.
- Sửa DB production để làm đẹp demo.
- Restart cả EC2/WireGuard khi chỉ cần sửa frontend.

## Việc cần hoàn thiện

1. Chốt mã sinh viên, lớp và mã đề tài trong báo cáo cá nhân.
2. Chốt RPO/RTO theo yêu cầu doanh nghiệp.
3. Xác nhận lịch tạo snapshot TV2 bằng bằng chứng cron/systemd thật.
4. Diễn tập restore FastAPI với DB đã restore trên cổng riêng.
5. Chốt contract nhập/xuất kho LIVE và kiểm thử transaction cạnh tranh.
6. Hoàn thiện monitoring thật cho mọi thẻ đang hiển thị unavailable.
7. Audit IAM, Security Group, S3 Block Public Access và EBS theo quyền tối thiểu.
8. Chuẩn hóa `requirements.txt`/lockfile và quy trình CI.
9. Tạo test tự động không chạm database production.
10. Thiết lập quy trình rotate API key định kỳ qua kênh bảo mật ngoài chat.

## Tài liệu liên quan

### Tài liệu TV1

- [Kiến trúc](outputs/docs/tv1/01-ARCHITECTURE.md)
- [Trạng thái triển khai](outputs/docs/tv1/02-DEPLOYMENT-STATUS.md)
- [Ma trận RBAC](outputs/docs/tv1/03-RBAC-MATRIX.md)
- [Backup và restore](outputs/docs/tv1/04-BACKUP-RESTORE.md)
- [Audit bảo mật](outputs/docs/tv1/05-SECURITY-AUDIT.md)
- [Kết quả kiểm thử](outputs/docs/tv1/06-TEST-RESULTS.md)
- [Ước tính chi phí](outputs/docs/tv1/07-COST-ESTIMATE.md)
- [Runbook vận hành](outputs/docs/tv1/08-OPERATIONS-RUNBOOK.md)
- [Changelog](outputs/docs/tv1/09-CHANGELOG.md)
- [Việc còn lại](outputs/docs/tv1/10-REMAINING-ISSUES.md)
- [Nghiệm thu backup TV2](outputs/docs/tv1/11-NGHIEM-THU-BACKUP-TV2.md)

### Full-system audit

- [README audit](outputs/docs/tv1/full-system-audit/README.md)
- [Kế hoạch test](outputs/docs/tv1/full-system-audit/02-FULL-TEST-PLAN.md)
- [Kết quả test](outputs/docs/tv1/full-system-audit/03-TEST-RESULTS.md)
- [Audit RBAC](outputs/docs/tv1/full-system-audit/07-RBAC-AUDIT.md)
- [Audit backup/restore](outputs/docs/tv1/full-system-audit/06-BACKUP-RESTORE-AUDIT.md)
- [Đánh giá Hybrid Cloud](outputs/docs/tv1/full-system-audit/08-HYBRID-CLOUD-ASSESSMENT.md)
- [Kết luận cuối](outputs/docs/tv1/full-system-audit/10-FINAL-VERDICT.md)
- [Bằng chứng kiểm thử](outputs/docs/tv1/full-system-audit/11-TEST-EVIDENCE/README.md)

### Gói bàn giao

- `outputs/source-tv1/`, `outputs/docs/tv1/` và các script `.py`/`.sh` là phần source và tài liệu được phép đưa lên Git.
- Các gói `.zip`, database SQLite và `.pdf` trong `outputs/` chỉ là artefact bàn giao cục bộ; bị loại khỏi GitHub bởi `.gitignore` vì có dữ liệu backup, bằng chứng vận hành hoặc thông tin hạ tầng.
- Khi nộp hồ sơ offline, dùng `outputs/minh-phat-tv1-ban-giao.zip`, `outputs/TV2-restore-test-20261118.zip`, `outputs/MinhPhat_Full_System_Audit_20261118.zip` và `outputs/bao-cao-hybrid-cloud-minh-phat-tv1.pdf` theo kênh riêng, không đưa vào repository công khai.

## Quy tắc bàn giao cuối

Trước khi nói hệ thống “đạt” hoặc “LIVE”:

1. Có bằng chứng cho từng endpoint và role quan trọng.
2. Tách rõ phần TV1 đã làm, phần TV2 đã xác nhận và phần còn blocked.
3. Không dùng ảnh giao diện thay cho kiểm thử backend.
4. Không dùng mock để chứng minh dữ liệu thật.
5. Không ghi secret vào tài liệu.
6. Có backup, checksum, diff và rollback.
7. Ghi rõ ngày kiểm tra, môi trường, dữ liệu thử và giới hạn.

