# Bàn giao thành viên 2 — FastAPI + SQLite nghiệp vụ

Ngày **06/11/2026**. Mục tiêu phase 1: **2 GET qua VPN**, dữ liệu kho tương thích dashboard đang có. Không cần làm lại frontend, không cần tài khoản/phiên/RBAC ở laptop. Đây là tài liệu thiết kế; backend của bạn chưa có trong workspace, **không có code FastAPI nghiệp vụ mới được tạo trong đợt này**.

## 1. Phân công và địa chỉ đã thống nhất theo yêu cầu mới

| Thành viên | Vai trò | IP VPN |
| --- | --- | --- |
| 1 | AWS EC2, Nginx HTTPS, dashboard, gateway auth/RBAC | `10.77.0.1` |
| 2 — bạn | FastAPI nghiệp vụ và SQLite | **`10.77.0.3`**, port **8000** |
| 3 | WireGuard và backup Amazon S3 | `10.77.0.2` |

**CẦN XÁC NHẬN:** `.3` nằm trên Windows host hay Ubuntu VM? FastAPI phải bind interface có route tới AWS. Source AWS cũ mặc định `.2:8000`; thành viên 1 sẽ cần đổi runtime upstream sang `.3:8000` khi tích hợp. Không đổi IP nhóm về `.2` chỉ để khớp cấu hình cũ.

## 2. SQLite đề xuất: 3 bảng, chỉ nghiệp vụ

Các tên bảng/ID/FK sau là **đề xuất**, chưa khẳng định DB của bạn đã có. Nếu bạn đã có DB, đối chiếu trước, không chạy SQL như migration hoặc ghi đè dữ liệu thật.

| Bảng | Cột / SQLite type | Bắt buộc / constraint |
| --- | --- | --- |
| `categories` | `id INTEGER` | PK; khóa kỹ thuật mới |
| | `name TEXT` | NOT NULL, UNIQUE, không trắng |
| `locations` | `id INTEGER` | PK; khóa kỹ thuật mới |
| | `name TEXT` | NOT NULL, UNIQUE, không trắng |
| `products` | `code TEXT` | PK, NOT NULL, không trắng; tương ứng items[].code |
| | `name TEXT` | NOT NULL, không trắng; tương ứng items[].name |
| | `quantity INTEGER` | NOT NULL, nguyên 0..1000000000 theo **giới hạn lab đề xuất** |
| | `category_id INTEGER` | Nullable FK → categories.id, ON DELETE SET NULL |
| | `location_id INTEGER` | Nullable FK → locations.id, ON DELETE SET NULL |
| | `icon TEXT` | Nullable; whitelist Lucide trong SQL, chỉ metadata trình bày |

Quan hệ: categories 1–N products, locations 1–N products; một product có tối đa một nhóm và một nhãn location. **CẦN XÁC NHẬN** nếu một SKU có tồn khác nhau ở nhiều kho: source hiện chỉ có một quantity và một location, chưa đủ để tự thiết kế bảng tồn nhiều kho.

Ba trường **bắt buộc API**: `code` string duy nhất, `name` string, `quantity` số nguyên không âm. Danh mục/vị trí/icon là optional của v1. Không tạo `users`, `sessions`, bảng permission hoặc copy auth DB AWS sang laptop.

File [SQLITE_SCHEMA.sql](SQLITE_SCHEMA.sql) có DDL + seed 12 sản phẩm, 328 đơn vị, 6 nhóm, 2 vị trí. Seed là dữ liệu lab để test, không là hàng tồn thật. Chạy lại không cập nhật quantity đã thay. DB mới phải bật foreign_keys trên từng connection.

## 3. Hai API cần triển khai

| Method / path trên `.3:8000` | Request | Thành công | Lỗi đề xuất |
| --- | --- | --- | --- |
| GET `/health` | Không body/query | 200 JSON bên dưới | 503 khi DB/readiness không sẵn sàng; 500 lỗi nội bộ |
| GET `/inventory` | Không body/query; trả toàn bộ danh sách lab | 200 source/items; DB rỗng trả items=[] | 503 khi DB không khả dụng/lock quá timeout; 500 lỗi query/code; không giả rỗng |

```json
{ "status": "ok", "location": "on-premises" }
```

```json
{
  "source": "on-premises",
  "items": [
    { "code": "SP001", "name": "Laptop văn phòng Dell Latitude", "quantity": 42 },
    { "code": "SP002", "name": "Màn hình Dell UltraSharp 24”", "quantity": 15 }
  ]
}
```

| Quy tắc | Cần giữ |
| --- | --- |
| Envelope | Không trả array root hoặc `{data:...}`; source đúng `on-premises` |
| quantity | JSON number nguyên, không chuỗi/bool/số âm/null; validator AWS đọc tối đa JS safe integer, giới hạn SQL lab chặt hơn là 1 tỷ |
| code/name | String khác rỗng và không toàn whitespace; code không trùng; giữ Unicode UTF-8 |
| Truy vấn | Gợi ý `SELECT code, name, quantity FROM products ORDER BY code` |
| URL | Đúng `/health`, `/inventory`, không bắt redirect slash cuối; header application/json |
| Health | **Đề xuất** kiểm tra đọc DB được trước khi ok; xác nhận với TV1, không chỉ trả chuỗi cố định |
| Empty/lỗi | `items:[]` chỉ cho DB rỗng hợp lệ; lỗi trả `{"detail":"Dữ liệu tồn kho tạm thời chưa khả dụng."}` với 5xx |
| Filter/paging | Frontend làm trong trình duyệt, không cần API riêng; không tự chỉ trả trang đầu |

Metadata category/location/icon có thể JOIN từ 3 bảng, nhưng AWS hiện bỏ các metadata này và dùng default. Nếu cần hiển thị giống mock, phối hợp TV1 sửa adapter; bạn không cần đổi field lõi hoặc tạo endpoint mới. Không triển khai PATCH LIVE giai đoạn 1: source AWS hiện trả 501 cho ghi LIVE.

## 4. Chuẩn bị và chạy FastAPI — lệnh tham khảo, chưa thực thi

Ví dụ dưới đây dành cho **Ubuntu VM của thành viên 2**. Nếu chạy trực tiếp Windows, tên Python/venv/path cần điều chỉnh; interface VPN `.3` phải đúng trên máy chạy API.

```bash
# Ubuntu On-Premises: cài công cụ nếu chưa có
sudo apt-get install python3-venv sqlite3
mkdir -p "$HOME/minh-phat-onprem-lab"
cd "$HOME/minh-phat-onprem-lab"
python3 -m venv .venv
.venv/bin/python -m pip install fastapi uvicorn
```

Copy `SQLITE_SCHEMA.sql` nhận được vào thư mục lab. Chỉ khởi tạo khi `inventory.sqlite3` chưa tồn tại:

```bash
if [ ! -e inventory.sqlite3 ]; then
  sqlite3 -bail inventory.sqlite3 < SQLITE_SCHEMA.sql
fi
sqlite3 inventory.sqlite3 'PRAGMA foreign_keys=ON; PRAGMA foreign_key_check; PRAGMA integrity_check; SELECT COUNT(*),SUM(quantity) FROM products;'
# DB mới seed: không có dòng FK lỗi; integrity ok; 12|328
```

Bạn cần tự triển khai hai route bằng FastAPI, mở đúng file `inventory.sqlite3` bằng đường dẫn tuyệt đối ngoài thư mục web/public, bật foreign_keys và trả JSON theo mục 3. Tên module chưa được cung cấp: **CẦN XÁC NHẬN**. Sau khi module đã có, lệnh mẫu **giả sử file là `main.py` chứa `app`**:

```bash
# Chỉ là mẫu launch sau khi thành viên 2 viết main.py; không phải file có sẵn.
.venv/bin/python -m uvicorn main:app --host 10.77.0.3 --port 8000
```

Không bind `.3` nếu IP thực nằm ở máy host khác/VM không có interface đó; phối hợp TV3 xử lý routing trước. Không dùng `--host 0.0.0.0` để khắc phục bằng cách mở toàn mạng khi chưa có firewall kiểm soát. Không cần CORS public.

## 5. Kiểm tra API và điều kiện AWS truy cập được

Chạy trên **máy thành viên 2** sau khi API đã chạy, và chạy lại cùng hai curl trên **Ubuntu AWS** sau khi VPN thông:

```bash
curl -i --connect-timeout 3 --max-time 8 http://10.77.0.3:8000/health
curl -i --connect-timeout 3 --max-time 8 http://10.77.0.3:8000/inventory
```

Các curl mẫu áp dụng phương án lab WireGuard peer + firewall, không có service token. Nếu nhóm chọn thêm mTLS/service-auth, hai bên phải thống nhất adapter và cách cấp credential riêng trước; không bỏ auth chỉ để curl trả 200, không gửi credential trong tài liệu.

| Điều kiện | Bên xác nhận |
| --- | --- |
| Peer `.1` và `.3` có handshake/AllowedIPs/route đúng | TV3; chỉ chia sẻ kết quả đã che khóa |
| TCP 8000 bind VPN `.3`, firewall chỉ cho nguồn AWS `.1`; nguồn ngoài bị chặn | TV2/3 |
| Không port-forward public 8000, không public file SQLite, không lưu credential trong static | TV2/1 |
| AWS gateway runtime đích `.3`, Nginx API đi qua gateway RBAC, HTTPS hợp lệ | TV1 |
| Nếu yêu cầu service identity tầng ứng dụng: đã triển khai ở cả hai phía | TV1/2/3 |
| Có người giữ laptop/VM hoạt động trong buổi demo; không sleep giữa chừng | TV2 |

API readiness ok không chứng minh VPN/S3/backup tốt. AWS timeout hoặc lỗi khi laptop offline phải hiện lỗi và cho thử lại, không đổi sang mock như dữ liệu thật. Bấm Làm mới sau khi laptop lên lại.

## 6. Checklist nghiệm thu gửi lại nhóm

- [ ] Xác nhận máy/runtime/interface `.3`, đường dẫn DB và tên module FastAPI thực.
- [ ] Cả hai GET chạy từ AWS qua VPN, không redirect, JSON đúng schema, dữ liệu lấy từ DB.
- [ ] Seed lab: 12 SKU/328 đơn vị; sắp hết 2, hết 1; card “cần bổ sung” tổng 3.
- [ ] Code duy nhất, quantity nguyên không âm; thử DB rỗng và DB không đọc được, không dùng rỗng để che lỗi.
- [ ] Không cho peer/nguồn không được cấp truy cập 8000; không chia sẻ password/private key/token.
- [ ] AWS tài khoản kho xem được inventory, IT không được xem kho, gọi trái quyền 403; auth DB vẫn ở AWS.
- [ ] Laptop/API offline → lỗi rõ; online → Làm mới đọc lại; không tự giả số liệu.
- [ ] TV3 nhận snapshot SQLite nhất quán bằng Online Backup API/công cụ tương đương, không chỉ copy file đang ghi.
- [ ] Restore vào DB lab riêng, chạy integrity_check + foreign_key_check, đối chiếu SKU/tổng/JSON với thời điểm snapshot.
- [ ] Thống nhất lịch backup, retention, mục tiêu RPO/RTO và ghi số đo restore thực; không báo đã đạt từ nhãn trên UI.

**Gửi TV1:** tên runtime/module, schema đã dùng, JSON kiểm thử không có secret, số SKU/tổng quantity, kết quả kết nối từ AWS và restore lab. Không gửi file DB thật chứa dữ liệu nhạy cảm qua kênh không được phép.

## 7. File cần nhận

| File | Dùng để làm gì |
| --- | --- |
| **HANDOFF_MEMBER_2.md** | Bản ngắn để triển khai phase 1 |
| **SQLITE_SCHEMA.sql** | Tạo 3 bảng và fixture trên DB lab mới |
| **FASTAPI_CONTRACT.md** | Chi tiết hai API bắt buộc, metadata tùy chọn, lỗi và bảo vệ service |
| FRONTEND_DATA_ANALYSIS.md | Tra field theo file source khi cần đối chiếu |
| INTEGRATION_GAP_REPORT.md | Phối hợp 14 điểm với TV1/TV3, không giao toàn bộ việc cho TV2 |

Ưu tiên gửi **ba file in đậm đầu tiên**; gửi cả thư mục nếu cần đầy đủ bằng chứng. Ba API monitoring/events/backup-status trong hợp đồng chỉ là mở rộng đề xuất, không phải yêu cầu bạn hoàn thành để tích hợp kho phase 1.
