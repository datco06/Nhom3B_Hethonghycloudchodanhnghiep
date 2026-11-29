# Phân tích dữ liệu Frontend Minh Phát Hybrid Cloud

Ngày phân tích: **06/11/2026**. Phạm vi: mã nguồn đang có trong workspace; không khảo sát trực tiếp máy AWS, WireGuard hoặc laptop của thành viên 2/3. Các tham chiếu `file:dòng` là vị trí tại thời điểm phân tích.

## 1. Kết luận và quy ước

| Nội dung | Kết quả từ mã nguồn |
| --- | --- |
| Module chức năng | **8**: 7 trang trong policy + 1 module đăng nhập/phiên/đổi mật khẩu |
| Nghiệp vụ cần On-Premises hiện tại | Tồn kho sản phẩm; không thấy đơn hàng, khách hàng, nhà cung cấp, tài chính hay nhật ký nhập/xuất |
| API upstream mà AWS thực sự gọi | **2 GET**: `/health`, `/inventory` |
| SQL nghiệp vụ On-Premises đã có trong repo | Không tìm thấy; chỉ có schema tài khoản/demo ở AWS |
| Đề xuất trong bộ bàn giao | **3 bảng mới**: `categories`, `locations`, `products`; không phải bảng đã tồn tại |
| Số liệu mẫu đã đối chiếu | 12 sản phẩm, 328 đơn vị, 6 nhóm, 2 vị trí; 2 sắp hết, 1 hết hàng |
| Hai nguồn mock | `mock-data.js` và `demo.json` có nội dung tương đương tại lần kiểm tra này |
| API mở rộng | 3 GET đề xuất ở hợp đồng, chưa được frontend/gateway gọi, không bắt buộc giai đoạn 1 |

**HIỆN CÓ**: quan sát được trong source. **ĐỀ XUẤT**: thiết kế phục vụ triển khai sau, chưa thực hiện. **CẦN XÁC NHẬN**: không đủ bằng chứng trong workspace. Trường “bắt buộc cho view” không đồng nghĩa bắt buộc upstream; adapter có thể bổ sung dữ liệu trình bày.

## 2. Danh mục module và chủ sở hữu

| ID | Module / quyền | Chức năng, dữ liệu đầu vào | Nơi xử lý trong mã | Nơi lưu phù hợp |
| --- | --- | --- | --- | --- |
| M01 | Tổng quan `#overview` / `dashboard.view` | Card tổng hợp, bảng 5 sản phẩm, sơ đồ, traffic, sự kiện; phần con còn kiểm tra quyền riêng | `assets/js/app.js:127` `stats`, `:140` `overviewView`; `backend/app.py:288` | Kho ở On-Premises; cấu hình/giám sát theo chủ thể, không gom vào DB kho |
| M02 | Hạ tầng `#cloud` / `cloud.view` | AWS/EC2/Ubuntu/Nginx, instance/IP, `health`; nhiều nhãn cố định | `assets/js/app.js:203` `cloudView`; `assets/js/config.js:9` | Cấu hình AWS; không phải bảng nghiệp vụ thành viên 2 |
| M03 | Sơ đồ `#topology` / `topology.view` | 7 node, IP, health, mô phỏng 6 bước; không gửi request khi chạy mô phỏng | `assets/js/app.js:155`, `:209`, `:211`, `:254`, `:306` | Cấu hình kiến trúc; IP/handshake do thành viên 3 xác minh |
| M04 | Tồn kho `#inventory` / `inventory.view`, tùy chọn `inventory.edit` | Danh sách, tổng hợp, tìm/lọc/sort/phân trang, chi tiết, CSV, sửa số lượng MOCK | `assets/js/app.js:172`, `:182`, `:190`, `:282`, `:294`; `assets/js/api-service.js:67` | Dữ liệu thật ở On-Premises; sửa MOCK ở AWS `demo_inventory` |
| M05 | Sao lưu/bảo mật `#security` / `backup.view` | S3, backup/restore, RPO/RTO và checklist; hiện không có object backup động | `assets/js/app.js:217` `securityView` | Thành viên 3 phụ trách bằng chứng backup; không phải dữ liệu kho |
| M06 | Giám sát `#monitoring` / `monitoring.view` | CPU/RAM/disk, sparklines, traffic, trạng thái dịch vụ, sự kiện | `assets/js/app.js:150`, `:177`, `:230`; `assets/js/charts.js:4` | Nguồn giám sát tương ứng; chưa có adapter LIVE |
| M07 | Tài khoản `#users` / `users.manage` | Danh sách users, tạo, gán vai trò/quyền, lock/unlock, reset mật khẩu | `assets/js/users-view.js:7`, `:18`, `:44`; `assets/js/app.js:515` | **AWS**, tuyệt đối không tái tạo tại On-Premises |
| M08 | Đăng nhập/phiên/đổi mật khẩu, ngoài Sidebar | Login, `/me`, cookie, CSRF, logout, buộc đổi mật khẩu | `assets/js/auth-service.js:14`; `assets/js/app.js:428` trở đi; `backend/app.py:121` | **AWS** |

Nguồn routing tập trung: `assets/data/access-policy.json` (7 phần tử `pages`, 8 quyền, 6 role template). `assets/js/permissions.js:7` tải policy; `app.js:29`–`:35` lọc menu và điều kiện LIVE. Profile/thông báo/cấu hình/hướng dẫn là dialog, không tính thêm module hoặc bảng.

## 3. Luồng lấy dữ liệu thực tế

| Nhánh | Request thực tế | Nguồn / shape | Ghi chú |
| --- | --- | --- | --- |
| Mặc định `authRequired: true` | `/api/auth/me`, sau đó `/api/pages/{id}?mode=MOCK` hoặc `LIVE` | AWS kiểm tra phiên/quyền, trả payload tổng hợp | `api-service.js:43`–`:47`, `app.js:338`–`:359` |
| Trang users | `/api/pages/users?mode=MOCK`, sau đó `/api/users` | Identity SQLite AWS + policy | Không chuyển sang On-Premises |
| Public demo chủ động tắt auth | Đọc module `mock-data.js` đã import; không gọi upstream | JS mock trên trình duyệt | Không phải chế độ vận hành dữ liệu thật |
| Nhánh data service cũ/độc lập LIVE | `/api/health` và `/api/inventory` cùng nguồn | `normalizeInventory` gán metadata mặc định | Vẫn có trong `api-service.js:21`–`:64`; không phải đường mặc định của dashboard đã đăng nhập |
| AWS → On-Premises | `settings.upstream_origin + '/inventory'` hoặc `'/health'` | HTTP GET, `Accept: application/json` | `backend/app.py:222`–`:247`; không forward phiên người dùng |

### Payload phục vụ các view (AWS tổng hợp, không bắt thành viên 2 trả nguyên object này)

| Trường | Kiểu khi có dữ liệu | Khi chưa có/lỗi | Bắt buộc trong payload view | Nguồn / nơi dùng |
| --- | --- | --- | --- | --- |
| `items` | `InventoryItem[]` | `null` = không tải/không được lấy; `[]` = kho rỗng hợp lệ | Có, được nullable | `backend/app.py:295`, `:309`; `app.js:127`, `:172`, `:182` |
| `health` | `{status:'ok', location:'on-premises'}` | `null` | Có, nullable | `backend/app.py:231`, `:315`; `app.js:133`, `:205`, `:214` |
| `telemetry` | Object ở mục 6 | `null` | Có, nullable | Mock từ `demo.json`; LIVE giữ null (`backend/app.py:295`–`:317`) |
| `events` | `Event[]` | `[]` | Có | `app.js:177`; không phải bảng audit của AWS |
| `errors` | `string[]` | `[]` | Có | `app.js:113`; lỗi từng endpoint upstream có thể nằm trong HTTP 200 payload |
| `source` | `'demo'` hoặc `'on-premises'` | Không dùng để khẳng định mọi tài nguyên đều đã đo | Có | `backend/app.py:296`, `api-service.js:51` |
| `organization` | Object ở mục 7 | Hiện luôn từ mock | Có khi dùng workspace dialog | `backend/app.py:296`, `app.js:268` |
| `updatedAt` | String ISO 8601 UTC từ AWS; adapter đổi thành `Date` trong JS | Không phải timestamp dữ liệu SQLite | Có | `backend/app.py:297`, `api-service.js:47`, `app.js:15` |

Trường con có thể bị chặn theo quyền: chỉ lấy inventory trên overview/inventory nếu có `inventory.view`; telemetry/events MOCK chỉ cấp trên overview/monitoring nếu có `monitoring.view`. LIVE chỉ gọi health cho overview/cloud/topology/monitoring (`backend/app.py:298`–`:317`).

## 4. Từ điển dữ liệu tồn kho

### 4.1. Dữ liệu đã quan sát

| Trường | Kiểu JS/JSON | Yêu cầu thực tế | Khóa/quan hệ hiện tại | Vị trí sử dụng |
| --- | --- | --- | --- | --- |
| `source` (root) | String, chính xác `'on-premises'` khi LIVE | Bắt buộc trong response upstream | Không là cột sản phẩm | `backend/app.py:235`; `api-service.js:10` |
| `items` (root) | Array object | Bắt buộc, cho phép `[]` | Danh sách toàn bộ sản phẩm; không có pagination API | `backend/app.py:235` |
| `items[].code` | String khác rỗng/không toàn whitespace | **Bắt buộc**; duy nhất trong response, so sánh có phân biệt hoa thường hiện tại | Khóa định danh nghiệp vụ; đề xuất PK `products.code` | `backend/app.py:237`–`:242`; `app.js:174`, `:283`, `:289`, `:299` |
| `items[].name` | String khác rỗng/không toàn whitespace | **Bắt buộc** | Không có quan hệ FK trong source | `api-service.js:13`; `app.js:174`; tìm kiếm ở `api-service.js:74` |
| `items[].quantity` | JSON number nguyên không âm; Python `int` chính xác, không phải bool; JS safe integer | **Bắt buộc**, đọc cho phép 0..9007199254740991 | Hiện một số lượng cho mỗi code, không có bảng giao dịch hay tồn theo nhiều kho | `backend/app.py:239`; `api-service.js:13`, `:67`; `app.js:184`–`:185` |
| `items[].category` | String | Có trong cả hai mock, view cần string; upstream v1 **không bắt buộc** | Hiện chỉ là tên lặp; FK chưa tồn tại. **Đề xuất** `products.category_id → categories.id` | `mock-data.js:2`; `app.js:174`, `:186`; `charts.js:23` |
| `items[].location` | String | Có trong mock, upstream v1 **không bắt buộc** | Hiện chỉ là nhãn Hà Nội/Đà Nẵng; **đề xuất** FK location tùy chọn | `app.js:174`, `:286`; `demo.json:9` |
| `items[].icon` | String tên icon Lucide | Có trong mock; chỉ là trình bày, không cần cho API v1 | Không là tài khoản/tài sản; đề xuất nullable trong DB nếu nhóm muốn giữ metadata | `app.js:174`, `:286`; `demo.json:8` |

**Adapter đang làm mất metadata:** `backend/app.py:242` chỉ giữ 3 field lõi, `:310` gán `category='Chưa phân loại'`, `location='On-Premises'`, `icon='package'`. `api-service.js:17` làm tương tự cho nhánh độc lập. Do đó trả sáu field từ On-Premises hiện chưa đủ: AWS sẽ loại/ghi đè ba metadata. Xem G02 trong báo cáo.

### 4.2. Thống kê và trường dẫn xuất (không cần cột DB/API riêng)

| Hiển thị | Công thức hiện tại | Vị trí |
| --- | --- | --- |
| Tổng sản phẩm | `items.length` (số SKU, không phải tổng số lượng) | `app.js:135`, `:185` |
| Tổng hàng tồn | Tổng `quantity` trên toàn bộ items | `app.js:129`, `:184` |
| Nhóm sản phẩm | Số tên category khác nhau bằng `Set` | `app.js:135` |
| Hết hàng | `quantity === 0`, key `out` | `api-service.js:67` |
| Sắp hết | `1 <= quantity <= 10`, key `low`; ngưỡng từ CONFIG | `api-service.js:68`; `config.js:13` |
| Còn hàng | `quantity > 10`, key `available` | `api-service.js:68` |
| Cần bổ sung trên overview | `quantity <= 10`, **bao gồm hết hàng** | `app.js:130`; mock ra 3, còn card sắp hết riêng ra 2 |
| Biểu đồ danh mục | Gom theo `category`, cộng quantity, chuẩn hóa chiều dài theo nhóm lớn nhất | `charts.js:20`–`:25`; không đổi theo filter bảng |
| Bảng “gần đây” overview | 5 phần tử đầu của `items`, **không sort theo thời gian** | `app.js:145`; không có `createdAt` cho sản phẩm |

Không thấy trường `price`, `cost`, `unit`, `supplier_id`, `customer_id`, `order_id`, `stock_status`, tồn đầu kỳ, doanh thu hoặc employee record. Không tạo bảng/cột cho chúng trong schema bàn giao. Chữ “đơn vị” là nhãn UI cố định, chưa có đơn vị tính từng SKU.

### 4.3. Tìm kiếm, lọc, biểu mẫu và xuất dữ liệu

| Thao tác | Trường/kiểu | Hành vi hiện tại | DB/request có cần mới không? |
| --- | --- | --- | --- |
| Tìm kho/toàn cục | `query: string` | Tìm trong code + name, lowercase, bỏ dấu và chuyển đ→d | Không; lọc JS tại `api-service.js:71`–`:76`, `app.js:401` |
| Bộ lọc tồn | `stock: all/available/low/out` | Tính bằng quantity và ngưỡng; không phải trạng thái server | Không |
| Bộ lọc danh mục | `category: 'all'` hoặc tên | Danh sách từ items hiện tại; không gọi `/categories` | Không cần endpoint categories riêng |
| Sắp xếp | `code-asc`, `name-asc`, `quantity-desc`, `quantity-asc` | JS localeCompare tiếng Việt hoặc số | API v1 không nhận sort |
| Phân trang | `pageNumber: integer`, page size 8 | Slice mảng đã lọc | API phải trả **toàn bộ danh sách** trong phạm vi lab; không tự trả một trang |
| Chi tiết | `code: string` | Tìm trong mảng đã tải | Không gọi `/inventory/{code}` GET |
| Sửa số lượng | `quantity: integer`, form 0..1000000000 | `PATCH /api/inventory/{code}?mode=MOCK`, có `inventory.edit` + CSRF | Ghi **AWS demo_inventory**; LIVE trả 501, chưa có upstream PATCH |
| Thêm/xóa sản phẩm | Không có form/handler nghiệp vụ | Không quan sát thấy | Không yêu cầu POST/DELETE ở giai đoạn 1 |
| Xuất CSV | code, name, quantity, category, source | Xuất toàn bộ kết quả đã lọc/sort, không chỉ trang đang xem | Browser tự tạo file; không cần API export |

Biểu đồ và card trang kho dùng toàn bộ `state.data.items`, không dùng riêng kết quả bộ lọc. Các giới hạn form/mock không tự trở thành giới hạn chính thức của API đọc LIVE.

## 5. Health, Cloud, topology và backup

| Dữ liệu | Kiểu, bắt buộc | Giá trị/nguồn thực tế | Nơi dùng | Có cần bảng On-Premises không? |
| --- | --- | --- | --- | --- |
| `health.status` | String bắt buộc | Chính xác `'ok'` để AWS chấp nhận | `backend/app.py:231`, `app.js:133` | Không; kết quả runtime |
| `health.location` | String bắt buộc | Chính xác `'on-premises'` | `backend/app.py:232` | Không; nhãn runtime, khác `items[].location` |
| `cloudPublicIp` | String tùy chọn | Rỗng mặc định | `config.js:9`, `app.js:205` | Không |
| `cloudVpnIp` / `onPremVpnIp` | String cấu hình | Hiện `.1` / `.2`; topology mới yêu cầu `.1` / `.3` | `config.js:10`, `:11`, `app.js:157`–`:159` | Không |
| `instance` | String cấu hình | `CLOUD-WEB-01` | `config.js:12` | Không |
| EC2/Nginx/OS/provider | Text cố định | AWS, EC2, Ubuntu Server, Nginx | `app.js:203`–`:206` | Không có nguồn đo LIVE |
| VPN, firewall, S3/restore status | Chưa có object dữ liệu động | Các nhãn “Chưa xác minh/Chưa có giám sát/Chưa tích hợp” | `app.js:155`, `:217` | Không tạo bảng giả để mô phỏng bằng chứng |
| RPO/RTO | Text mục tiêu, 24 giờ/4 giờ | Đề xuất hardcode, không phải số đã đạt | `app.js:218` | Chưa cần lưu nghiệp vụ |
| Lịch/lưu giữ backup | Text chính sách | 02:00, 7 ngày/4 tuần, restore hằng tháng | `app.js:220`–`:223` | **CẦN XÁC NHẬN** thành viên 3 |

API health phản hồi không chứng minh EC2, Nginx, handshake WireGuard, firewall hoặc S3 hoạt động. Source cũng không cho biết `/health` upstream đã thử đọc SQLite hay chỉ trả process liveness; hợp đồng đề xuất readiness có kiểm tra DB phải được thành viên 2 xác nhận.

## 6. Giám sát và sự kiện (mock đã có, LIVE chưa nối)

| Field | Kiểu / điều kiện để view hiện tại chạy | Bắt buộc khi gửi object | Nguồn / consumer |
| --- | --- | --- | --- |
| `telemetry.cpu` | Number, UI dùng phần trăm | Có nếu gửi telemetry; đề xuất validate 0..100 | `mock-data.js:18`, `app.js:237` |
| `telemetry.memory` / `disk` | Number phần trăm | Như trên | `demo.json:102`–`:103` |
| `telemetry.resources` | Array object; nếu thiếu dùng fallback ở app, nhưng không có history sẽ lỗi sparkline khi telemetry có giá trị | Nên gửi đủ 3 resource hợp lệ | `app.js:232`–`:237` |
| `resources[].key` | String key `cpu`, `memory`, `disk` | Có | Truy cập `t[k]` ở `app.js:237` |
| `resources[].icon` | Tên Lucide, string | Có để hiện icon | `mock-data.js:20`–`:22` |
| `resources[].label` / `detail` | String | Có để có nhãn và mô tả | `app.js:237` |
| `resources[].tone` | String class theme, mẫu purple/cyan/blue | Có cho màu; nên whitelist ở adapter | `charts.js:28` |
| `resources[].history` | `number[]`, cần ≥2 điểm, hiện khoảng 0..32 để vừa sparkline | Có khi telemetry khác null | `charts.js:29`; source không cung cấp timestamp cho từng điểm |
| `telemetry.traffic` | Object với key `24h`, `7d`, `30d` | Có nếu telemetry khác null | `app.js:150`–`:152` |
| `traffic[period].labels` | `string[]` mốc trục X, ≥2 | Có; **không bắt buộc bằng số điểm dữ liệu** | `charts.js:16` |
| `traffic[period].incoming` / `outgoing` | `number[]` Mbps; cùng số điểm, ≥2 | Có; UI y-axis hardcode 0..80 | `charts.js:7`–`:15` |
| `events[].icon` | String tên Lucide | Có cho icon | `app.js:179` |
| `events[].title` / `detail` | String | Có cho nội dung | `app.js:179`, `mock-data.js:31` |
| `events[].time` | String mẫu HH:mm, **không có ngày/timezone** | Có cho hiển thị | `app.js:179` |
| `events[].tone` | String class theme | Có cho màu | `mock-data.js:32`–`:35` |

Mẫu có 24h=25 điểm, 7d=7 điểm, 30d=30 điểm; mỗi chuỗi có 7 nhãn trục. CPU/RAM/disk mock lần lượt 24/46/32%. Không có series timestamp, host ID, loại đơn vị nguồn hoặc timestamp quan sát trong source.

**Không gửi số liệu thật vào shape này rồi coi là đã hỗ trợ LIVE:** view vẫn hardcode “Demo Data”, “Kịch bản demo”, “mô phỏng”; sparkline có thang 0..32 và traffic 0..80. Cần adapter + quy ước thời gian/host/đơn vị và sửa nhãn theo nguồn sau khi được yêu cầu. Không tạo bảng telemetry/events trong SQL nghiệp vụ chỉ để khớp mock.

## 7. Tổ chức, tài khoản, phiên và permission

### Tổ chức (cấu hình minh họa)

| Field | Kiểu / yêu cầu của dialog | Nơi dùng | Phân loại |
| --- | --- | --- | --- |
| `organization.name` | String | `app.js:271` | Mock, không chứng minh bảng company tồn tại |
| `employees` | Integer 120 | `app.js:271` | Tổng quy mô minh họa, không phải 120 record |
| `offices` | `string[]` Hà Nội/Đà Nẵng | `.join()` ở `app.js:271` | Danh sách minh họa |
| `departments` | `string[]` sáu phòng ban | `.join()` ở `app.js:271` | Không có màn hình CRUD phòng ban |

### Identity AWS: chỉ phân tích, không đưa vào SQLITE_SCHEMA.sql

| Dữ liệu | Field / kiểu | Bắt buộc hoặc vai trò | Nơi dùng |
| --- | --- | --- | --- |
| User API | `id: integer`, `username: string`, `displayName: string` | ID chính + tên hiển thị/đăng nhập; username 3..40 ký tự theo pattern, displayName tối đa 100 | `users-view.js:10`, `:21`; `backend/app.py:22`, `:36`; `store.py:104` |
| User quyền | `role: string`, `roleLabel: string`, `permissions: string[]` | Nhãn role được suy ra; quyền riêng mới có hiệu lực | `users-view.js:14`, `:32`; `store.py:105`–`:108` |
| User trạng thái | `active: boolean`, `mustChangePassword: boolean`, `createdAt: integer epoch seconds` | Lock, bắt đổi password, audit thời gian tạo; không phải field sản phẩm | `store.py:107`–`:108`; `app.js:348` |
| Session envelope | `user: object`, `csrfToken: string`, `expiresAt: integer epoch seconds`; `/me` thêm `liveEnabled: boolean` | Phiên + CSRF trong bộ nhớ JS; cookie HttpOnly nhận ở server | `auth-service.js:42`, `backend/app.py:159`–`:169` |
| Login form | `username: string`, `password: string input bí mật` | POST AWS, không gửi On-Premises | `auth-service.js:51` |
| Đổi mật khẩu | `currentPassword`, `newPassword`; confirm chỉ client | Form validation 12..128 cho mật khẩu mới; POST AWS | `auth-service.js:64`; `backend/app.py:60` |
| Tạo/sửa account | `displayName`, `role`, `permissions`; tạo thêm username/password | Server kiểm quyền `users.manage`; danh sách permission không phải quyền tự khai của người gọi | `users-view.js:18`–`:39` |
| Reset password | `password` tạm thời; confirmation chỉ UI | POST AWS, thu hồi phiên | `users-view.js:44`–`:52` |
| Policy | permission `{code,label}`; role `{id,label,permissions[]}`; page `{id,permission,label,icon,eyebrow,title,description}` | Metadata tĩnh dùng chung; không phải bảng Role SQL riêng | `access-policy.json`, `permissions.js:7` |

| Bảng **đã có** tại AWS | PK / field quan trọng | Quan hệ hiện có |
| --- | --- | --- |
| `users` | PK `id`, UNIQUE `username`; display_name, password_hash, role, permissions JSON-text, active, must_change_password, created_at | role/permissions theo policy + validation, không có bảng role FK |
| `sessions` | PK `token_hash`; user_id, csrf, expires_at | **FK** user_id → users.id, ON DELETE CASCADE |
| `login_attempts` | PK `bucket`; attempts, window_start | Không FK |
| `demo_inventory` | PK `code`; quantity | Ghi đè số lượng mock, không có FK đến SQLite On-Premises |
| `audit` | PK `id`; actor_id, target_id, action, created_at | actor/target là ID logic; source không khai báo FK cho hai cột này |

DDL gốc ở `backend/store.py:47`–`:78`. Không trích giá trị password hash, token, CSRF hoặc cookie thực vào tài liệu. Không có FK xuyên hai file database/hai máy. `createdAt` tài khoản không liên quan thứ tự “tồn kho gần đây”.

## 8. Đề xuất mô hình nghiệp vụ tối thiểu

| Bảng **đề xuất** | Cột | Quan hệ | Cơ sở từ frontend |
| --- | --- | --- | --- |
| `categories` | id INTEGER PK; name TEXT NOT NULL UNIQUE | Một nhóm có nhiều products | Category lặp và biểu đồ nhóm; `charts.js:23` |
| `locations` | id INTEGER PK; name TEXT NOT NULL UNIQUE | Một nhãn vị trí có nhiều products | Location trong mock/chi tiết; `app.js:174`, `:286` |
| `products` | code TEXT PK NOT NULL; name TEXT NOT NULL; quantity INTEGER NOT NULL; category_id/location_id nullable FK; icon nullable TEXT | Mỗi code tối đa một nhóm, một nhãn vị trí | Mỗi mock item có đúng một quantity/category/location |

Các ID categories/locations là khóa kỹ thuật **mới đề xuất**, không phải field có sẵn trong JSON. Serializer JOIN trả tên category/location, không bắt frontend nhận ID. Constraint/DDL/seed ở [SQLITE_SCHEMA.sql](SQLITE_SCHEMA.sql).

**CẦN XÁC NHẬN:** location có thật là nơi giữ toàn bộ số lượng của SKU không, hay chỉ là văn phòng phụ trách? Frontend không chứng minh một SKU có nhiều số dư theo kho. Vì vậy không tự tạo bảng stock_balances, warehouses hoặc giao dịch nhập/xuất. Nếu nghiệp vụ nhiều kho được xác nhận, phải thiết kế bổ sung và thống nhất cách cộng tổng trước.

Metadata optional; v1 hoàn toàn chạy được chỉ với products.code/name/quantity. Hai bảng danh mục giúp giữ dữ liệu mock hiện có để hỗ trợ mở rộng, không làm tăng số API bắt buộc. SQL này là đề xuất khởi tạo DB lab mới, không phải migration cho database đang dùng của thành viên 2.

## 9. Giới hạn của phân tích

Không có backend thành viên 2 hoặc SQLite nghiệp vụ thực trong workspace, nên không xác nhận tên module FastAPI, đường dẫn DB, bảng hiện hữu, service authentication, VPN route hoặc kết quả backup. Các API/số liệu thiếu được liệt kê thành **14 điểm G01–G14** tại [INTEGRATION_GAP_REPORT.md](INTEGRATION_GAP_REPORT.md); hợp đồng phase 1 chỉ cần hai GET tại [FASTAPI_CONTRACT.md](FASTAPI_CONTRACT.md).
