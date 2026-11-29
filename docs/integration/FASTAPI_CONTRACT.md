# Hợp đồng FastAPI giữa AWS và On-Premises

Phiên bản bàn giao **06/11/2026**. Phân biệt **HIỆN CÓ trong gateway AWS** với **CẦN TRIỂN KHAI/XÁC NHẬN ở thành viên 2**: repo không chứa ứng dụng FastAPI nghiệp vụ hay DB thật của thành viên 2. Tài liệu không khẳng định các URL private đang hoạt động.

## 1. Phạm vi và địa chỉ

| Hop / bên phụ trách | URL | Trạng thái |
| --- | --- | --- |
| Browser → AWS | `https://<domain-cua-nhom>/api/...` | Thiết kế same-origin + phiên HttpOnly/RBAC đã có trong source; HTTPS thực **CẦN XÁC NHẬN** |
| AWS gateway → thành viên 2 | `http://10.77.0.3:8000` | Địa chỉ đích theo yêu cầu mới; chỉ qua WireGuard |
| Thành viên 3 | VPN `10.77.0.2` | VPN/backup; không coi là máy chủ nghiệp vụ |
| AWS Cloud | VPN `10.77.0.1` | Peer được phép đọc API nghiệp vụ |
| Mặc định source AWS sau cập nhật | `http://10.77.0.3:8000` | Đã khớp topology TV2; `.2` là peer VPN/backup |

**Giai đoạn 1 đã xác nhận 2 API upstream: GET `/health`, GET `/inventory`.** Các API ghi/lịch sử ở `INVENTORY_WRITE_CONTRACT.md` là phần mở rộng TV1 đã chuẩn bị, nhưng chỉ hoạt động LIVE sau khi TV2 triển khai contract trên database thử nghiệm.

## 2. Bảo vệ hai lớp

| Lớp | Trách nhiệm và bằng chứng từ source |
| --- | --- |
| Người dùng → AWS | Login, cookie HttpOnly, CSRF cho thao tác ghi; quyền được lấy lại từ SQLite. `backend/app.py:121`–`:148`, `assets/js/auth-service.js:14` |
| Nginx → gateway | `/api/* → 127.0.0.1:8001`, không bypass gateway. `deployment/nginx-auth.conf.example:38`–`:50` là mẫu, không chứng minh cấu hình EC2 thực tế |
| AWS → On-Premises | Gửi `Accept` và `X-API-Key` từ `MP_ONPREM_API_KEY` ở backend; không gửi cookie người dùng. Production fail closed nếu thiếu key |
| Kiểm soát giai đoạn 1 **đề xuất** | Bind FastAPI vào interface VPN `.3`; firewall chỉ cho nguồn `.1` tới TCP 8000, WireGuard peer/AllowedIPs xác minh đúng danh tính peer. Không mở 8000 trên WAN/LAN không tin cậy; thử từ peer `.2` phải bị chặn nếu không được cấp |
| Nếu cần xác thực service ở tầng ứng dụng | **CẦN XÁC NHẬN** chọn mTLS hoặc credential service chỉ đọc. Gateway hiện chưa hỗ trợ; cần adapter phía AWS trước khi bật yêu cầu đó trên On-Premises. Không dùng cookie/CSRF của người dùng thay service identity |
| Backup của thành viên 3 | Cấp quyền đọc bản sao nhất quán theo kênh riêng được thống nhất; không tự cho `.2` quyền gọi 8000 chỉ vì cùng VPN |

Không tự tin tưởng `X-Role`, `X-Permissions` hoặc danh sách quyền từ browser. Các response On-Premises không cần chứa permission/username. WireGuard kiểm soát peer ở lớp mạng; RBAC ở AWS kiểm soát từng người dùng. Thiếu kiểm tra peer/firewall hoặc thiếu service-auth đã thống nhất là **chưa đạt nghiệm thu**, không phải lý do tắt RBAC.

Không chép khóa private, token, cookie, password hoặc thông tin xác thực thật vào tài liệu/log. CORS không cần mở vì browser không gọi trực tiếp IP VPN. SQLite không có cổng public; chỉ tiến trình FastAPI/backup được cấp quyền filesystem mới đọc file.

## 3. GET `/health` — bắt buộc giai đoạn 1

| Thuộc tính | Hợp đồng |
| --- | --- |
| URL thành viên 2 | `http://10.77.0.3:8000/health` |
| Request | Không query parameter, không body; `Accept: application/json`; kiểm soát peer hoặc service identity như mục 2 |
| Mục đích | AWS kiểm tra API nội bộ; không suy ra tình trạng EC2, VPN handshake, S3, firewall |
| Response thành công | HTTP 200, `Content-Type: application/json` |
| Consumer | AWS `/api/health` hoặc page payload của overview/cloud/topology/monitoring; `app.js:133`, `:205`, `:214`, `:238` |
| Bằng chứng gateway | `backend/app.py:231`–`:234`, `:281`–`:286`, `:299`, `:313`–`:317` |

```json
{
  "status": "ok",
  "location": "on-premises"
}
```

| Field | Kiểu | Bắt buộc | Quy tắc |
| --- | --- | --- | --- |
| `status` | String | Có | Giá trị chính xác `ok` để gateway chấp nhận |
| `location` | String | Có | Giá trị chính xác `on-premises`; đây là tên môi trường, không phải Hà Nội/Đà Nẵng |

**ĐỀ XUẤT semantics readiness:** chỉ trả 200 sau khi mở được DB cấu hình và đọc thử một truy vấn nhẹ trên bảng `products`; DB rỗng hợp lệ vẫn healthy. Mã AWS chỉ xác minh hai field, không biết upstream có kiểm DB chưa. Thành viên 2 phải xác nhận semantics này bằng thử DB không mở được. Không trả `status:'ok'` kèm HTTP 200 khi DB bị hỏng/không đọc được nếu chọn readiness.

| HTTP upstream | Trường hợp / response lỗi đề xuất | AWS hiện làm gì |
| --- | --- | --- |
| 200 | API/DB readiness đạt | Giữ đúng hai field |
| 503 | Không mở/đọc DB: `{"detail":"Dịch vụ dữ liệu nội bộ chưa sẵn sàng."}` | Direct `/api/health` thành 502; page payload đưa lỗi vào `errors[]` |
| 500 | Lỗi không dự kiến, thông báo chung | Như trên; không lộ stack trace/DB path |
| 401/403 | Chỉ khi bổ sung service-auth ở application | Hiện thành 502; không hiểu là người dùng AWS mất quyền |
| Không HTTP response | Máy ngủ, VPN đứt, mất mạng | Timeout thành 504 hoặc lỗi kết nối thành 502 ở direct gateway |

## 4. GET `/inventory` — bắt buộc giai đoạn 1

| Thuộc tính | Hợp đồng |
| --- | --- |
| URL thành viên 2 | `http://10.77.0.3:8000/inventory` |
| Request | Không body, không query bắt buộc; đọc toàn bộ danh sách lab; `Accept: application/json` |
| Mục đích | Trả số lượng hiện tại của từng SKU từ SQLite, không từ mảng hardcode trong API |
| Response thành công | HTTP 200; object `source` + `items`, không trả array root, không bọc thêm `data` |
| Thứ tự đề xuất | `ORDER BY code`; source không có timestamp sản phẩm để định nghĩa “gần đây” |
| Consumer | Kho + overview có `inventory.view`, card/CSV/chart dùng cùng mảng; `api-service.js:43`, `app.js:127`, `:172`, `:182`, `charts.js:20` |
| Bằng chứng gateway | `backend/app.py:235`–`:243`, `:258`–`:263`, `:298`–`:310` |

```json
{
  "source": "on-premises",
  "items": [
    { "code": "SP001", "name": "Laptop văn phòng Dell Latitude", "quantity": 42 },
    { "code": "SP002", "name": "Màn hình Dell UltraSharp 24”", "quantity": 15 }
  ]
}
```

| Field | Kiểu JSON / kiểu Python cần trả | Bắt buộc | Quy tắc nguồn hiện tại |
| --- | --- | --- | --- |
| `source` | String | Có | Chính xác `on-premises` |
| `items` | Array | Có | Cho phép `[]` nếu DB đọc thành công nhưng không có sản phẩm |
| `items[].code` | String / `str` | Có | Không rỗng/whitespace; không trùng code; gateway không tự trim/đổi hoa thường |
| `items[].name` | String / `str` | Có | Không rỗng/whitespace; UTF-8, giữ tiếng Việt |
| `items[].quantity` | Number nguyên / `int`, không `bool` | Có | 0..9007199254740991 theo validator AWS. Không trả `"42"`, `42.5`, `true`, `null` hoặc số âm |

Giới hạn **đề xuất SQL lab**: mỗi SKU tối đa 1000000000, khớp form sửa MOCK nhưng chặt hơn API đọc hiện tại. **CẦN XÁC NHẬN** nếu dữ liệu nhóm cần giới hạn khác. Tổng tất cả quantity cũng phải nằm trong safe integer JS nếu muốn card tổng chính xác; gateway hiện chưa kiểm tra tổng.

| HTTP upstream | Trường hợp / body đề xuất | Hành vi cần giữ |
| --- | --- | --- |
| 200, items có dòng | Đọc DB thành công | Không đổi `source` thành demo |
| 200, `items:[]` | Đọc DB thành công, chưa có hàng | UI hiện 0 và empty state, không coi là lỗi |
| 503 | DB bị khóa quá timeout/không khả dụng: `{"detail":"Dữ liệu tồn kho tạm thời chưa khả dụng."}` | Không trả mảng rỗng giả để che lỗi |
| 500 | Lỗi code/query không dự kiến: `{"detail":"Không thể đọc dữ liệu tồn kho."}` | Không gửi SQL/stack trace/file path |
| 405 | Method ngoài GET chưa hỗ trợ | Không triển khai write ngầm |
| 401/403 | Tùy service-auth đã thống nhất | Không bỏ kiểm soát chỉ để tránh lỗi gateway |

GET không có input search/filter nên không cần 422 cho thao tác thông thường. Nếu thêm parameter sau này, 422/400 dùng khi input sai, không âm thầm đổi shape phân trang mà frontend chưa hỗ trợ.

### Mapping SQLite đề xuất → JSON v1

```sql
SELECT code, name, quantity FROM products ORDER BY code;
```

SQL trả row; FastAPI serializer phải chuyển quantity thành số nguyên JSON và bọc `source/items`. Không trả toàn bộ SQLite row dưới dạng tuple/chuỗi hoặc file `.db`. Không yêu cầu endpoint `/categories`, `/locations`, `/summary` để UI hiện tại chạy.

## 5. Metadata mở rộng — chỉ là đề xuất tương thích

Mục tiêu giữ phân nhóm, địa điểm và icon hiện có khi dùng dữ liệu thật. Không cần thêm endpoint mới; có thể bổ sung metadata vào items nhưng phải phối hợp sửa **adapter AWS** sau, vì source hiện loại chúng ở `backend/app.py:242` và ghi đè tại `:310`.

```json
{
  "source": "on-premises",
  "items": [
    {
      "code": "SP001",
      "name": "Laptop văn phòng Dell Latitude",
      "quantity": 42,
      "category": "Máy tính",
      "location": "Hà Nội",
      "icon": "laptop"
    }
  ]
}
```

| Field bổ sung | Kiểu đề xuất | Nguồn SQL | Hành vi adapter đề xuất |
| --- | --- | --- | --- |
| `category` | String optional; null chỉ chấp nhận khi adapter đã thống nhất | JOIN categories.name bằng products.category_id | Nếu thiếu/null → `Chưa phân loại`; kiểm type trước khi giữ |
| `location` | String optional | JOIN locations.name bằng products.location_id | Nếu thiếu/null → `On-Premises`; **CẦN XÁC NHẬN** nghĩa vị trí |
| `icon` | String optional, whitelist tên Lucide | products.icon | Nếu không nằm whitelist → `package`; không nhận HTML/class tùy ý |

Không expose FK IDs cho frontend nếu chỉ cần nhãn. Adapter nhánh độc lập `api-service.js:17` cũng cần cập nhật nếu còn dùng. Không sửa frontend chỉ để đổi `code` sang `product_code` hoặc `quantity` sang `stock_qty`; dùng alias/serializer backend.

## 6. Endpoint AWS đã có — thành viên 2 không triển khai lại

| AWS endpoint | Input/quyền | Response hoặc chức năng | Consumer |
| --- | --- | --- | --- |
| GET `/api/pages/{id}?mode=MOCK` hoặc `mode=LIVE` | Session + quyền page; mặc định MOCK | Payload items/health/telemetry/events/errors/source/organization/updatedAt | Đường chính của `api-service.js:46` |
| GET `/api/inventory?mode=LIVE` | Session + inventory.view, LIVE bật | JSON v1; mode MOCK dùng fixture AWS | Adapter độc lập / kiểm thử direct |
| GET `/api/health` | Session + một quyền dashboard/cloud/topology/monitoring, LIVE bật | JSON health | Adapter độc lập / direct check |
| PATCH `/api/inventory/{code}?mode=MOCK` | inventory.view + inventory.edit + CSRF; body `{"quantity":42}` | `ok/source/code/quantity`; ghi bảng demo_inventory AWS | Form chi tiết; mode LIVE trả **501**, không gọi upstream |
| GET `/api/dashboard`, `/api/cloud`, `/api/topology`, `/api/backup`, `/api/monitoring` | Quyền page tương ứng; mode mặc định MOCK | Alias page_data, **không phải telemetry API của On-Premises** | Có route server, frontend chính dùng `/api/pages/*` |
| POST `/api/auth/login`, `/logout`, `/change-password`; GET `/me`, `/permissions` | Xác thực/CSRF tương ứng | Identity/session, không dữ liệu kho | `auth-service.js` |
| GET/POST `/api/users`; PATCH `/api/users/{id}`, `/{id}/permissions`; POST `/{id}/reset-password` | users.manage; thao tác ghi thêm CSRF | Quản trị tài khoản AWS | `users-view.js` |

Identity request/field đã phân tích ở [FRONTEND_DATA_ANALYSIS.md](FRONTEND_DATA_ANALYSIS.md), mục 7; không gửi password/token thật trong body mẫu. Không chuyển auth DB sang thành viên 2.

## 7. Adapter/lỗi/timeouts hiện tại cần biết

| Điểm | Hành vi code hiện tại | Hệ quả tích hợp |
| --- | --- | --- |
| Upstream request | `httpx.Client(timeout=6, follow_redirects=False, trust_env=False)` | Timeout 6 giây theo pha I/O của HTTPX, không bảo đảm deadline tổng tuyệt đối 6 giây; không dựa redirect `/inventory/` |
| URL | AWS gọi `/inventory`, `/health` không slash cuối | FastAPI thành viên 2 nên khai báo đúng đường dẫn này, trả trực tiếp 200, tránh 307 tới slash |
| Payload | Từ chối content > 2000000 byte **sau khi đã tải** | Giữ data lab nhỏ; cần redesign nếu lớn, không tự pagination upstream |
| Schema lỗi | Một item sai/trùng làm cả inventory bị từ chối | Không lọc bỏ record lỗi âm thầm; sửa dữ liệu/serializer |
| Direct gateway | HTTP upstream lỗi/schema lỗi → 502; timeout → 504; LIVE off → 503; user thiếu quyền → 403; chưa auth → 401 | Upstream 401 không phải user AWS 401; hiện không giữ nguyên code lỗi upstream |
| Page aggregator | Bắt lỗi mỗi upstream, trả HTTP 200 với `items:null`/`health:null` và `errors[]` | Kiểm cả body khi nghiệm thu, không chỉ thấy 200 là kết luận thành công |
| Trình duyệt | Auth request timeout 20000 ms; nhánh cũ requestJSON 8000 ms | `config.js:7`–`:8`, `auth-service.js:18` |
| Refresh/offline | Xóa dữ liệu hiện tại khi tải; không auto-fallback MOCK; bấm Thử lại/Làm mới | `app.js:338`; mất VPN không tự xóa phiên AWS |
| updatedAt | AWS gán lúc tạo payload trước gọi upstream | Không là thời điểm sửa sản phẩm/đo tài nguyên; nếu cần thêm observedAt phải thiết kế sau |

## 8. Ba API mở rộng đề xuất — chưa có, chưa dùng, không chặn phase 1

Các tên/trường dưới đây là **ĐỀ XUẤT CẦN XÁC NHẬN**. Không có route/client tương ứng tới On-Premises trong source. Không tạo bảng bổ sung cho chúng trong SQL bàn giao. Nếu chỉ demo inventory, không cần triển khai các API này.

| ID | Method / URL đề xuất | Chủ sở hữu dữ liệu / input | Quyền ở gateway tương lai | Module dùng sau khi tích hợp |
| --- | --- | --- | --- | --- |
| E01 | GET `/monitoring?period=24h` trên `.3` | Thành viên 2 chỉ đo host `.3`; period enum 24h/7d/30d, mặc định 24h, không body | monitoring.view | Giám sát + phần traffic Tổng quan |
| E02 | GET `/events?limit=20` trên `.3` | Sự kiện của API/host `.3`; limit int 1..100, mặc định 20; không body | monitoring.view | Recent events |
| E03 | GET `/backup-status` trên máy thành viên 3 | Chủ thể `.2`/S3, port/service path **CẦN XÁC NHẬN**, không body | backup.view | Sao lưu/bảo mật |

E01 không được báo CPU AWS hoặc handshake peer `.2` như thể đã đo chúng. E03 không mặc định chạy `.3:8000`. Xác thực service cho API mở rộng cần quyết định cùng mạng như mục 2.

### E01: ví dụ schema đề xuất, mọi giá trị null nghĩa chưa quan sát

```json
{
  "source": "on-premises",
  "host": "member-2",
  "observedAt": null,
  "period": "24h",
  "cpuPercent": null,
  "memoryPercent": null,
  "diskPercent": null,
  "network": { "unit": "Mbps", "samples": [] }
}
```

| Field đề xuất | Kiểu / bắt buộc trong response E01 |
| --- | --- |
| source, host, period | String, có; period theo request |
| observedAt | ISO 8601 UTC string hoặc null, có; null khi chưa đo |
| cpuPercent, memoryPercent, diskPercent | Number hữu hạn 0..100 hoặc null, có |
| network.unit | String `Mbps`, có; chuyển counter bytes/giây theo thời gian thực tế trước khi báo |
| network.samples | Array, có; mỗi sample `{at: ISO UTC string, incomingMbps: number>=0, outgoingMbps: number>=0}`; rỗng nếu chưa có |

200 nếu trả trạng thái quan sát hợp lệ, có thể chưa có mẫu; 422 period sai; 503 collector chưa khả dụng; 500 lỗi nội bộ; 401/403 tùy service-auth. **Adapter mới cần** dựng ba series period/histories, thang đo và metadata nguồn; không nhét thẳng response E01 vào view hiện tại vốn còn nhãn demo.

### E02: ví dụ schema đề xuất

```json
{
  "source": "on-premises",
  "events": []
}
```

| Field đề xuất | Kiểu / quy tắc |
| --- | --- |
| source | String `on-premises`, bắt buộc |
| events | Array bắt buộc; tối đa limit, rỗng khi không có sự kiện |
| events[].id | String định danh ổn định, bắt buộc |
| events[].occurredAt | String ISO UTC, bắt buộc; không dùng HH:mm không ngày làm thời gian lưu trữ |
| events[].kind | String, bắt buộc, enum cần nhóm thống nhất |
| events[].level | String info/warning/error, bắt buộc |
| events[].title, detail | String, bắt buộc; không chứa secret |

200 cho danh sách hợp lệ/rỗng; 422 limit sai; 503 nguồn log không sẵn sàng; 500 nội bộ; 401/403 khi service-auth yêu cầu. Adapter AWS ánh xạ kind/level → icon/tone trong whitelist, format occurredAt theo timezone rõ ràng; sửa hậu tố “Kịch bản demo” trước khi hiện log thật. Không lấy bảng audit đăng nhập AWS gán thành nhật ký máy On-Premises.

### E03: ví dụ schema đề xuất

```json
{
  "source": "backup-service",
  "observedAt": null,
  "status": "unknown",
  "lastBackupAt": null,
  "lastRestoreAt": null,
  "restoreStatus": "not-tested"
}
```

| Field đề xuất | Kiểu / quy tắc |
| --- | --- |
| source | String `backup-service`, bắt buộc |
| observedAt, lastBackupAt, lastRestoreAt | ISO UTC string hoặc null; đủ ba key, null khi chưa biết |
| status | String unknown/pending/success/failed, bắt buộc |
| restoreStatus | String not-tested/success/failed, bắt buộc |

200 khi có trạng thái service, kể cả unknown/failed với bằng chứng đúng; 503 khi không đọc được nguồn trạng thái; 500 nội bộ; 401/403 tùy xác thực service. Không trả secret, private object URL hoặc khóa giải mã. AWS phải bổ sung field backup trong payload/view, hiện không có consumer đọc object này. RPO/RTO 24h/4h là mục tiêu đề xuất, không trả thành số đo “đã đạt”.

## 9. Trình tự nghiệm thu hợp đồng

1. Thành viên 2 xác nhận `.3`, runtime Windows hay Ubuntu VM, tên module/DB thật, semantics health và phiên bản SQL; không áp schema lên DB cũ khi chưa đối chiếu.
2. Kiểm JSON lõi tại `/health`, `/inventory`, cả DB rỗng và DB lỗi. Không yêu cầu monitoring/backup để chặn triển khai inventory.
3. Thành viên 3 xác minh route/peer/firewall, AWS gọi được `.3:8000`, peer không được cấp quyền bị chặn.
4. Thành viên 1 đổi cấu hình đích khi được triển khai; giữ Nginx → gateway → VPN, bật LIVE ở cả hai lớp sau bảo vệ HTTPS/RBAC.
5. Đối chiếu số SKU/tổng quantity, 401/403, thu hồi quyền, ngắt/kết nối laptop và restore từ snapshot.

Không có bước nào ở tài liệu này đã tự sửa source/cấu hình. Các lệnh bàn giao cụ thể nằm trong [HANDOFF_MEMBER_2.md](HANDOFF_MEMBER_2.md).
