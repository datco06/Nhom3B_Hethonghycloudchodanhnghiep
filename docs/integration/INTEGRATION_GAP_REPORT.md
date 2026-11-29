# Báo cáo khả năng tích hợp và điểm chưa khớp

Ngày **06/11/2026**. Đây là phân tích source và đề xuất công việc, **không phải biên bản kiểm thử hạ tầng thật**. Không thay source, IP, WireGuard, Nginx hoặc tài khoản trong đợt bàn giao này.

## 1. Luồng đã có và nơi cần phối hợp

```text
Người dùng đã đăng nhập
  → Browser /api/pages/{page}?mode=LIVE
  → Nginx HTTPS /api/*
  → AWS gateway 127.0.0.1:8001
      kiểm session + page permission + permission từng phần dữ liệu
  → WireGuard: nguồn AWS 10.77.0.1 → đích thành viên 2 10.77.0.3:8000
  → FastAPI /inventory hoặc /health
  → SQLite nghiệp vụ thành viên 2
  → JSON lõi → adapter AWS → payload view → card/table/chart
```

Đích `.3` là topology mới do người dùng cung cấp. Source vẫn mặc định `.2` nên luồng trên chưa khớp cấu hình hiện tại. Mẫu Nginx đã hướng `/api/*` qua gateway (`deployment/nginx-auth.conf.example:38`), nhưng chưa đọc server đang chạy để xác nhận deployment giống mẫu.

Thành viên 3 có peer `.2`, phụ trách VPN/backup; không có bằng chứng peer này đang chạy API nghiệp vụ. Cổng/binding backup-service chưa được cung cấp. Không cần chuyển SQLite auth AWS sang On-Premises để hoàn thành luồng trên.

## 2. Mức sẵn sàng theo module

| Module | Sẵn sàng ở source | Còn thiếu / phạm vi dữ liệu thật |
| --- | --- | --- |
| Đăng nhập/phiên | FastAPI AWS, SQLite, cookie, CSRF, kiểm session đã có | HTTPS/domain/triển khai EC2 thực **CẦN XÁC NHẬN**; không phụ thuộc laptop kho |
| Quản lý tài khoản | Tạo/sửa quyền/lock/reset ở AWS | Không có phần thành viên 2 cần làm |
| Quản lý tồn kho | Có adapter LIVE đọc 3 field, bảng/card/search/filter/sort/CSV sẵn dùng | Đúng IP, upstream thật, bảo vệ peer, LIVE bật; metadata bị mất |
| Tổng quan | Nhận inventory nếu có quyền; nhận health; phân quyền phần con | CPU/network/events LIVE vẫn null; card hạ tầng/backup cố định |
| Cloud | Có thể hiện health API nội bộ | Chưa có kiểm tra EC2/Nginx thực; health On-Premises không thay giám sát AWS |
| Sơ đồ Hybrid | Node/mô phỏng đã có; health có thể cập nhật | IP hiển thị cũ; VPN/backup states không lấy từ sensor |
| Sao lưu/bảo mật | Có UI mô tả chính sách và trạng thái chưa có giám sát | Chưa có backup-status object/API/adapter; nguồn thành viên 3 cần xác nhận |
| Giám sát | Có mẫu telemetry/events và SVG charts | Chưa gọi monitoring/events upstream; cần timestamp, đơn vị, host và nhãn LIVE đúng |

## 3. Danh sách 14 điểm chưa khớp / còn thiếu

Mức **P0** cần giải quyết trước dữ liệu thật qua Internet; **P1** trước nghiệm thu tính năng tương ứng; **P2** hạn chế/hoàn thiện sau. Bảng dưới đây là baseline; trạng thái cập nhật của TV1 được ghi ở cột xử lý và tài liệu `docs/tv1/`.

| ID | Mức | Phát hiện có bằng chứng | Ảnh hưởng | Việc tối thiểu đề xuất / người phụ trách |
| --- | --- | --- | --- | --- |
| G01 | P0 | Baseline từng trỏ `.2`; topology mới yêu cầu TV2 `.3` | Gọi nhầm máy thành viên 3 nếu dùng mặc định cũ | **TV1 local đã sửa** settings/env example/config/docs sang `10.77.0.3`; production vẫn cần deploy được phê duyệt và TV2/3 xác nhận route |
| G02 | P1 nếu cần metadata | `backend/app.py:242` chỉ giữ code/name/quantity; `:310` gán default; `api-service.js:17` tương tự | LIVE mất category/location/icon, chỉ có một nhóm “Chưa phân loại”, không hiện vị trí thật dù upstream trả thêm | Phase 1 giữ v1; nếu cần đủ view như mock, TV1 thêm validation/giữ metadata vào adapter, TV2 serializer JOIN trả nhãn; không sửa layout |
| G03 | P1 nếu cần ghi LIVE | Baseline chỉ có form sửa MOCK | `inventory.edit` không đồng nghĩa ghi được kho thật | **TV1 đã có Gateway POST import/export + GET history, modal và RBAC/CSRF; trả 501 an toàn khi TV2 chưa có contract.** TV2 vẫn phải triển khai transaction/idempotency trên DB thử nghiệm |
| G04 | P1 cho giám sát | `backend/app.py:295` khởi tạo telemetry null, chỉ gán mock ở `:305`; view/charts còn nhãn demo, thang sparkline 0..32 và traffic 0..80 | Không có CPU/RAM/network thật; nhét số thật vào mock shape gây nhãn/thang sai | E01 là đề xuất; TV2 chỉ đo host kho, TV1 adapter chuỗi và nhãn/scale theo nguồn, giám sát EC2 phải có nguồn AWS riêng |
| G05 | P1 cho nhật ký | events LIVE luôn `[]`; mẫu `events[].time` chỉ HH:mm; `app.js:179` luôn hậu tố “Kịch bản demo” | Không có log vận hành theo ngày/timezone; không thể suy thứ tự sự kiện thật | E02 đề xuất, có occurredAt UTC/kind/level; TV1 adapter và sửa nhãn; không lấy audit auth AWS giả làm log kho |
| G06 | P1 cho backup/infra | `app.js:155`, `:217` hardcode trạng thái VPN/S3/firewall/restore và RPO/RTO; không có field backup trong page_data | Không thể demo bằng chứng backup hoặc handshake chỉ bằng inventory/health | TV3 cung cấp bằng chứng backup/restore và handshake; E03 đề xuất, service address cần xác nhận; TV1 nối dữ liệu sau. Giữ “chưa xác minh” nếu chưa có |
| G07 | P0 | Baseline chỉ gửi Accept, chưa có service credential | RBAC AWS không ngăn peer VPN khác đọc API nếu máy kho cho phép rộng | **TV1 đã gửi `X-API-Key` từ `MP_ONPREM_API_KEY` cho GET/POST và fail closed ở production khi thiếu key.** TV2/3 vẫn phải bind đúng interface VPN, firewall allow `.1` và xác minh peer; không công khai 8000 |
| G08 | P0 | `config.js:3`–`:5`: auth bật, mode MOCK, LIVE false; `settings.py:16` LIVE false; Nginx chỉ là mẫu | UI vẫn demo dù upstream sẵn; cấu hình runtime/HTTPS thực chưa được kiểm tra | TV1 xác nhận domain/TLS, gateway routing/RBAC rồi mới bật cả hai gate. Không mở LIVE bằng cách tắt auth hoặc proxy thẳng API |
| G09 | P1 | Workspace không có FastAPI/schema/DB của thành viên 2; DDL `store.py:47` thuộc AWS; semantics health chưa được xác minh | Chưa biết tên module, DB path, schema thực, OS/interface hoặc health có đọc SQLite | TV2 đối chiếu SQL đề xuất với DB đang có, chốt module/runtime và response; không chạy schema như migration vào DB cũ |
| G10 | P1 | `backend/app.py:244`–`:247` remap timeout→504, các lỗi upstream khác→502; page_data bắt lỗi vào errors, vẫn 200 (`:311`, `:316`) | Thấy HTTP 200 page không có nghĩa inventory thành công; upstream 401/503 bị đổi code; laptop ngủ mất dữ liệu hiển thị | TV1/2 test cả body và status; không fallback demo, không items=[] che lỗi. Nếu cần mã lỗi machine-readable/service-auth lỗi rõ hơn, thêm adapter sau |
| G11 | P2 | `/inventory` không có thời điểm snapshot/pagination; `updatedAt` do AWS gán trước fetch; payload limit 2 MB kiểm sau tải; tìm/filter/paging đều ở JS | “Gần đây” chỉ 5 item đầu; không thể xác định tuổi dữ liệu; lớn quá 2 MB bị từ chối; tổng nhiều SKU có thể quá safe integer | Giữ danh sách lab nhỏ và thứ tự ổn định, không pagination tự ý. Thống nhất thêm thời điểm/giới hạn/định dạng phân trang khi thật sự cần, cập nhật adapter đồng bộ |
| G12 | P2 | `mock-data.js` cho public demo, `demo.json` được AWS đọc lúc khởi tạo (`app.py:216`); hiện hai nguồn bằng nhau nhưng không có pipeline đồng bộ trong code | Sửa một nguồn có thể khiến demo auth và public khác nhau; seed SQL không tự được UI sử dụng | TV1 giữ hai mock đồng bộ nếu sửa; phân biệt SQL seed là fixture riêng cho TV2, muốn đọc seed thật phải bật LIVE |
| G13 | P1 cho quy tắc dữ liệu | API đọc cho tới 9007199254740991/item; form/PATCH MOCK tới 1000000000; overview “cần bổ sung” gồm 0, card “sắp hết” không gồm 0 (`app.js:130`, `:185`) | Nhầm giới hạn và KPI dễ báo sai số, tổng JS có thể mất chính xác | TV1/2 thống nhất quantity integer, giới hạn mỗi item/tổng; schema lab đề xuất ≤1 tỷ. Seed kỳ vọng sắp hết=2, hết=1, cần bổ sung=3, không coi chênh là lỗi DB |
| G14 | P2 | `needs_inventory` chỉ overview/inventory (`app.py:298`); monitoring view kiểm `state.data.items` để báo SQLite API trả dữ liệu (`app.js:238`) | Ngay cả admin và inventory đã chạy, monitoring vẫn có thể hiện SQLite “Chưa xác minh” vì trang đó không được cấp items | Không ép TV2 cung cấp thêm endpoint/rows để làm đèn xanh; TV1 nên dùng bằng chứng probe riêng có kiểm quyền, không trả inventory cho IT chỉ để hiện trạng thái |

G01 là lệch topology chắc chắn trong source, chưa khẳng định runtime AWS chưa override env. G07/G08/G09 có phần cần xác minh môi trường; chưa quan sát hạ tầng không có nghĩa đã chứng minh nó hỏng. Các P1/P2 về monitoring/backup không chặn phase 1 chỉ đọc tồn kho.

## 4. Thay đổi tối thiểu cho lần kết nối sau

| Bước | Thành viên | Việc cần hoàn thành | Có cần đổi frontend không? |
| --- | --- | --- | --- |
| 1 | TV2 | Xác nhận SQL đang có hoặc tạo 3 bảng đề xuất cho DB lab mới; triển khai 2 GET đúng contract | Không |
| 2 | TV3 + TV2 | Peer `.3`, route `.1 ↔ .3`, interface/bind/firewall, chặn nguồn không được phép | Không |
| 3 | TV1 | Runtime upstream `.3:8000`; Nginx → gateway đúng, HTTPS/session/RBAC còn nguyên | Chỉ cấu hình IP hiển thị tương ứng khi được triển khai, không đổi layout |
| 4 | TV1 + TV2 | Curl từ AWS hai API, check JSON/số liệu, thử mất kết nối | Không |
| 5 | TV1 | Bật gate LIVE ở frontend/server sau nghiệm thu bảo vệ; kiểm người dùng đúng quyền | Không đổi layout |
| 6, tùy chọn | TV1 + TV2 | Giữ metadata ở adapter AWS nếu cần danh mục/vị trí thật | Không cần sửa view, vì đã đọc ba field metadata |

Không cần xây backend mới trong workspace này, không cần dời accounts sang On-Premises, không bắt TV2 triển khai `/api/auth/*` hoặc Nginx trên AWS. Source có thể dùng đúng ba field v1 ngay khi các điều kiện trên được thỏa.

## 5. Laptop mất kết nối: hành vi và cách nghiệm thu

| Tình huống | Hành vi có thể xảy ra theo source | Kết quả cần người kiểm tra xác nhận |
| --- | --- | --- |
| Mất VPN, laptop ngủ/tắt | Timeout hoặc connect error, direct gateway 504/502; page HTTP 200 với errors và items/health null | UI báo lỗi, giá trị `—`, có nút Thử lại; không demo fallback hoặc báo kho 0 giả |
| Chỉ inventory lỗi | Trang overview vẫn thử health tiếp; health có thể còn hợp lệ | Không suy health ok thành inventory đã tải |
| Inventory ok, health lỗi | Overview còn dữ liệu kho và báo health chưa kết nối | Không xóa inventory hợp lệ chỉ do health lỗi |
| Lỗi auth AWS | 401/403 được xử lý riêng; dữ liệu trang không được tải trái quyền | Không đổ lỗi VPN cho phiên hết hạn |
| Laptop online lại | Không tự polling inventory; user bấm Làm mới/Thử lại/chuyển trang | Đọc lại số từ SQLite thật; giữ phiên AWS còn hạn |

HTTPX timeout=6 theo pha I/O; hai request trong overview là tuần tự, auth timeout 20s, Nginx mẫu read timeout 20s. Không cam kết tổng request luôn ≤6s hoặc ≤12s khi chưa đo. Cần đo thực và chốt timeout phù hợp nếu thấy upstream chậm.

## 6. Checklist nghiệm thu tích hợp và backup

| Mã | Kiểm thử | Bằng chứng cần lưu (không secret) | Chủ trì |
| --- | --- | --- | --- |
| T01 | Xác nhận topology `.1` AWS, `.2` backup, `.3` business | Sơ đồ, địa chỉ interface đã lọc private key | TV3 |
| T02 | Từ `.1` gọi `.3:8000/health`, `/inventory` | HTTP status + JSON và thời gian phản hồi | TV1/2 |
| T03 | Từ Internet/peer không được cấp không gọi được 8000; nếu dùng service-auth, request thiếu identity bị chặn | Kết quả kiểm thử mạng/auth không ghi credential | TV2/3 |
| T04 | DB mới seed SQL | 12 SKU, tổng 328; 6 nhóm/2 vị trí; 2 low, 1 out, 3 cần bổ sung | TV2 |
| T05 | Sai field/source/code trùng/quantity âm, chuỗi, bool | AWS từ chối, không render số như dữ liệu hợp lệ | TV1/2 |
| T06 | DB rỗng vs DB không đọc được | Rỗng: 200 items=[]; lỗi: 5xx, không [] giả | TV2 |
| T07 | Dữ liệu phản ánh DB | Đổi số ở bản lab TV2 bằng thao tác hợp lệ, GET + UI refresh đổi tương ứng | TV2/1 |
| T08 | Người chưa login, kho, IT, quyền bị thu hồi | AWS lần lượt 401/được xem/403/403; Sidebar tương ứng; không ghi cookie/token | TV1 |
| T09 | Tìm không dấu, lọc/sort/paging/export/biểu đồ | Đối chiếu mảng đầy đủ; nếu chưa mở metadata thì thấy fallback là dự kiến | TV1 |
| T10 | Tắt/bật API hoặc tạm ngắt laptop lab | Lỗi rõ + no fallback; khôi phục → bấm Làm mới thành công | TV1/2/3 |
| B01 | Backup nhất quán khi SQLite đang ghi | Dùng SQLite Online Backup API hoặc công cụ tương đương; DB snapshot tách riêng, integrity_check ok | TV2/3 |
| B02 | Bản sao được mã hóa và chuyển cho TV3/S3 theo quyền tối thiểu | Tên artifact lab, timestamp, checksum bản mã/manifest theo quy trình; không lộ khóa/object URL có quyền | TV3 |
| B03 | Restore vào thư mục/DB lab khác, không ghi đè nguồn | Integrity + FK check, đếm SKU/tổng theo **snapshot**; checksum artifact trước/sau theo đúng dạng mã hóa | TV2/3 |
| B04 | Đọc DB đã restore bằng API test tách biệt | GET trả cùng code/name/quantity và metadata của snapshot; không ảnh hưởng dịch vụ chính | TV2 |
| B05 | RPO/RTO | Ghi thời điểm snapshot, mất dữ liệu tối đa, thời gian phục hồi thực; mục tiêu 24h/4h cần xác nhận | Cả nhóm |

Không copy riêng file `.db` đang ghi, bỏ qua WAL và coi đó là bản backup hợp lệ. SQLite Online Backup API được thiết kế cho snapshot nhất quán khi database đang hoạt động. [SQLite Backup API](https://www.sqlite.org/backup.html), [Python sqlite3.Connection.backup](https://docs.python.org/3/library/sqlite3.html#sqlite3.Connection.backup).

`PRAGMA foreign_keys=ON` phải đặt trên từng connection, không chỉ lần tạo schema. `integrity_check` không thay `foreign_key_check`, cần cả hai khi restore. [SQLite Foreign Keys](https://www.sqlite.org/foreignkeys.html).

## 7. Việc CẦN XÁC NHẬN trước khi triển khai

| Câu hỏi | Bên xác nhận |
| --- | --- |
| `.3` gắn trên Windows host hay Ubuntu VM, và FastAPI chạy ở đâu? | TV2/3 |
| DB nghiệp vụ đã có chưa; schema/tên file/module FastAPI thực là gì? | TV2 |
| location là kho vật lý, văn phòng phụ trách hay tồn một SKU tại nhiều kho? | TV2 + người dùng |
| Health kiểm DB readiness hay chỉ process liveness? | TV2/1 |
| Dùng WireGuard peer+firewall đủ cho lab, hay cần mTLS/service identity thêm? | Cả nhóm |
| Có cần metadata LIVE/ghi LIVE/monitoring trong phạm vi bảo vệ đồ án này không? | Cả nhóm |
| HTTPS runtime, IP upstream override, LIVE gate trên EC2 thực đã đặt ra sao? | TV1 |
| TV3 lấy snapshot qua kênh nào, lịch/retention/RPO/RTO thực, endpoint backup-status có không? | TV3/2 |

## 8. Phạm vi kiểm tra của bộ tài liệu

Đã đọc code/frontend/gateway/schema AWS, đối chiếu hai mock và phân tích route/validator. SQL đề xuất được kiểm tra trong SQLite **in-memory**, không import module backend tạo Store hoặc chạy ứng dụng để tránh tạo DB/file cache ngoài phạm vi. Không chạy kiểm thử hạ tầng, không SSH, không đổi cấu hình hay xóa file. Nội dung chi tiết và SQL/handoff đi kèm trong cùng thư mục.

| Kiểm tra tài liệu/SQL đã thực hiện | Kết quả |
| --- | --- |
| Chạy DDL/seed trên SQLite in-memory 3.53.4 | 3 bảng đúng đề xuất; 12 sản phẩm, 328 đơn vị, 6 category, 2 location |
| Đối chiếu mọi field trong 12 row JOIN với `assets/data/demo.json` | Khớp code/name/quantity/category/location/icon |
| Dữ liệu sai | 12 trường hợp bị constraint từ chối: số âm/thập phân/null/vượt giới hạn; mã/tên trắng; mã trùng; FK category/location sai; icon ngoài whitelist; tên category trùng; tên location trắng |
| Metadata optional, ON DELETE SET NULL | Chấp nhận product chỉ có 3 field lõi; xóa category không xóa product và FK thành null |
| Chạy lại SQL sau thay quantity lab | Không thêm trùng SKU, không ghi đè số lượng đã đổi |
| Kiểm tra DB mới | `integrity_check` = ok; `foreign_key_check` không có lỗi |
| JSON ví dụ và link tương đối trong bộ bàn giao | 8 JSON block parse hợp lệ; các link tệp nội bộ tồn tại |

Các kết quả trên chỉ xác minh artifact đề xuất, không khẳng định DB/API/VPN/backup của thành viên 2 đã chạy thử. Không tạo database vật lý hoặc file test ngoài `docs/integration/`.
