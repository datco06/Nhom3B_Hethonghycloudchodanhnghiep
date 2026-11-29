# Đăng nhập, phân quyền và triển khai AWS an toàn

## 1. Thiết kế và ranh giới bảo mật

Website hiện tại được mở rộng, không thay khung giao diện. Sidebar dùng `assets/data/access-policy.json`. Mỗi trang có đúng một quyền bắt buộc; server đọc cùng policy từ filesystem, không nhận policy từ trình duyệt.

| Hash hiện tại | Quyền | API dữ liệu được kiểm tra |
| --- | --- | --- |
| `#overview` | `dashboard.view` | `/api/pages/overview`, `/api/dashboard` |
| `#cloud` | `cloud.view` | `/api/pages/cloud`, `/api/cloud` |
| `#topology` | `topology.view` | `/api/pages/topology`, `/api/topology` |
| `#inventory` | `inventory.view` | `/api/pages/inventory`, `/api/inventory` |
| `#security` | `backup.view` | `/api/pages/security`, `/api/backup` |
| `#monitoring` | `monitoring.view` | `/api/pages/monitoring`, `/api/monitoring` |
| `#users` | `users.manage` | `/api/pages/users`, `/api/users` |

Tất cả mặc định DENY. `inventory.edit` cần đi cùng `inventory.view`. Nhãn vai trò không cấp thêm quyền ngầm. Ví dụ tài khoản nhãn Super Admin nhưng chỉ được cấp `inventory.view` vẫn không được quản trị.

Backend tài khoản **AWS** gồm users, sessions, login_attempts, audit, demo_inventory. Backend nghiệp vụ **On-Premises** vẫn là FastAPI/SQLite riêng của thành viên Windows. Không chuyển database nghiệp vụ sang frontend hoặc trộn vào database tài khoản.

Luồng dữ liệu LIVE: Browser → HTTPS Nginx → FastAPI gateway `127.0.0.1:8001` → kiểm tra phiên/quyền → WireGuard → `10.77.0.3:8000/health` hoặc `/inventory`. Gateway không forward cookie/mật khẩu người dùng sang On-Premises. Không có endpoint proxy URL tùy ý.

## 2. Phiên, mật khẩu và CSRF

- Argon2id thông qua argon2-cffi; không có mật khẩu văn bản thuần trong database, JavaScript hoặc file cấu hình công khai.
- Session opaque ngẫu nhiên 256 bit; database chỉ giữ SHA-256 token, không giữ token đăng nhập gốc. Không dùng quyền nhúng cố định trong JWT.
- Cookie production `__Host-mp_session`: **HttpOnly + Secure + SameSite=Lax + Path=/**, không có Domain. Hạn tuyệt đối 8 giờ, có thể cấu hình từ 1 phút đến 24 giờ.
- Localhost HTTP dùng cookie `mp_session`, HttpOnly/SameSite=Lax; Secure tắt duy nhất trong môi trường loopback. `MP_ENV=production` với Origin HTTP bị từ chối lúc khởi động; production API cũng từ chối request không HTTPS.
- Quyền đọc lại từ database ở mỗi request. Thu hồi quyền có tác dụng với API tiếp theo, không chờ cookie hết hạn. Client kiểm tra lại `/me` khi chuyển trang, làm mới, lấy focus và mỗi 30 giây khi tab đang hiển thị.
- CSRF token gắn với session chỉ giữ trong bộ nhớ JavaScript, gửi bằng `X-CSRF-Token` cho thao tác ghi; đồng thời kiểm tra Origin chính xác, Content-Type JSON và nguồn cross-site. Login kiểm tra Origin/JSON trước khi tạo phiên.
- Lock, reset password và đổi mật khẩu thu hồi toàn bộ phiên cũ. Đổi mật khẩu thành công tạo phiên mới cho tab hiện tại. Reset do quản trị tạo mật khẩu tạm, bắt đổi trước khi đọc dữ liệu khác.
- Hạn chế thử login theo IP trong SQLite: 8 lần/15 phút; lỗi đăng nhập không tiết lộ tài khoản có tồn tại hay đang khóa.
- Last-manager guard dùng `BEGIN IMMEDIATE`; hai yêu cầu đồng thời cũng không thể loại bỏ toàn bộ quản trị viên.
- API trả `Cache-Control: no-store`. Không ghi body/mật khẩu trong log ứng dụng. CORS không được mở rộng để gọi API từ domain khác.

Mã giao diện/tên quyền trong static assets là công khai. Có thể sửa JavaScript hoặc localStorage trên máy cá nhân, nhưng các thay đổi đó không tạo quyền ở gateway. Các số liệu demo công khai trong assets không phải dữ liệu doanh nghiệp thật.

## 3. API

| Method | Endpoint | Điều kiện |
| --- | --- | --- |
| POST | `/api/auth/login` | Origin hợp lệ, username/password |
| GET | `/api/auth/me` | Session; trả user/quyền/CSRF/lifetime |
| GET | `/api/auth/permissions` | Session; chỉ quyền của tài khoản hiện tại |
| POST | `/api/auth/logout` | Session + CSRF |
| POST | `/api/auth/change-password` | Session + CSRF + mật khẩu hiện tại |
| GET | `/api/users` | `users.manage` |
| POST | `/api/users` | `users.manage` + CSRF |
| PATCH | `/api/users/{id}` | `users.manage` + CSRF; role, active, displayName, permissions |
| PATCH | `/api/users/{id}/permissions` | `users.manage` + CSRF; danh sách quyền rõ ràng |
| POST | `/api/users/{id}/reset-password` | `users.manage` + CSRF |
| GET | `/api/pages/{page}?mode=MOCK` | Quyền tương ứng từng trang |
| GET | `/api/inventory?mode=LIVE` | `inventory.view`, LIVE bật ở server |
| PATCH | `/api/inventory/{code}?mode=MOCK` | `inventory.view` + `inventory.edit` + CSRF |
| GET | `/api/health` | Ít nhất một quyền overview/cloud/topology/monitoring; LIVE bật |

401: chưa đăng nhập/phiên hết hạn. 403: đã đăng nhập nhưng thiếu quyền, CSRF/Origin sai hoặc cần đổi mật khẩu. 409: trùng username hoặc thao tác khiến mất quản trị viên cuối cùng. 422: input sai. 429: quá nhiều lần login. 501: chưa hỗ trợ ghi kho LIVE. 502/504: lỗi/timeout On-Premises. 503: server chưa bật LIVE.

`GET /api/inventory` mặc định LIVE giữ hợp đồng của nhóm. `?mode=MOCK` là dữ liệu demo có nhãn `source: demo`. API trang hỗ trợ tải dữ liệu phục vụ giao diện; không trả dữ liệu tồn kho nếu thiếu inventory.view, không trả telemetry/events nếu thiếu monitoring.view. Không có API đăng ký tài khoản công khai.

## 4. Kiểm thử trên Mac

```bash
# Mac, trong thư mục source
python3 -m venv .venv
.venv/bin/python -m pip install -r backend/requirements.lock
.venv/bin/python -m backend.manage bootstrap --username superadmin
.venv/bin/python -m uvicorn backend.app:create_app --factory --host 127.0.0.1 --port 8080 --reload
```

Mở `http://127.0.0.1:8080`. Bootstrap chỉ thành công khi DB chưa có tài khoản. Không có mật khẩu mặc định. Tạo bốn tài khoản lab bằng `backend.manage seed-demo` như README, hoặc dùng trang quản trị; không chạy seed-demo trên EC2 production.

Nếu quên mật khẩu local:

```bash
.venv/bin/python -m backend.manage reset-password --username superadmin
```

Lệnh yêu cầu mật khẩu mới tương tác, thu hồi phiên và bắt đổi lại ở lần đăng nhập tiếp theo. Không truyền password bằng đối số CLI.

Để test tự động, dừng server dev 8080 rồi chạy:

```bash
.venv/bin/python -m pip install -r backend/requirements-dev.txt
npm ci
npm test
npm run test:server
npm run check
npm run test:browser
```

Tất cả tài khoản/password hardcoded trong `tests/` chỉ thuộc database fixture tạm. Ứng dụng production không import hoặc tự seed những tài khoản đó.

## 5. Chuẩn bị EC2 khi website đang là HTTP Public IP

Không đưa tài khoản thật lên bản HTTP. Trước khi có domain/TLS, chỉ giữ showcase MOCK: `authRequired: false`, `liveApiEnabled: false`, Nginx dùng `nginx-demo.conf` để chặn `/api/*`. Không upload backend/database vào `/var/www/html`.

Chuẩn bị domain, trỏ A record tới IP EC2 ổn định; chỉ thêm AAAA khi IPv6 thực sự hoạt động. Security Group cho SSH từ IP quản trị, 80/443 theo nhu cầu. **Không mở 8001 hoặc 8000 ra Internet.** WireGuard do thành viên mạng cấu hình riêng.

Mọi lệnh tiếp theo chỉ là hướng dẫn; source chưa tự SSH hoặc thay server đang chạy.

## 6. Copy source từ Mac lên EC2

```bash
# Mac: thay IP/domain và đường dẫn .pem thật
cd /Users/nguyenquangdat/could-hydrid
MP_EC2_HOST='EC2_PUBLIC_IP'
MP_SSH_KEY="$HOME/.ssh/minh-phat.pem"
chmod 400 "$MP_SSH_KEY"
ssh -i "$MP_SSH_KEY" "ubuntu@$MP_EC2_HOST" 'mkdir -p ~/minh-phat-release'
rsync -av --exclude='__pycache__/' -e "ssh -i $MP_SSH_KEY" index.html assets backend deployment "ubuntu@$MP_EC2_HOST:~/minh-phat-release/"
ssh -i "$MP_SSH_KEY" "ubuntu@$MP_EC2_HOST"
```

Không copy `.venv` Mac sang Linux. Không copy `var/`, `.pem`, `tests/`, `node_modules/` hoặc mật khẩu fixture vào release. Với source cũ có `backend/__pycache__`, loại bỏ thư mục đó khi đóng gói hoặc dùng rsync exclude ở mục cập nhật.

## 7. Cài backend ở ngoài web root

```bash
# Ubuntu AWS
sudo apt-get update
sudo apt-get install python3-venv
sudo useradd --system --no-create-home --shell /usr/sbin/nologin minhphat
sudo mkdir -p /opt/minh-phat /var/lib/minh-phat-auth
sudo chown minhphat:minhphat /var/lib/minh-phat-auth
sudo chmod 700 /var/lib/minh-phat-auth
sudo cp -R "$HOME/minh-phat-release/backend" /opt/minh-phat/
sudo python3 -m venv /opt/minh-phat/.venv
sudo /opt/minh-phat/.venv/bin/python -m pip install -r /opt/minh-phat/backend/requirements.lock

# Backup web root trước khi thay giao diện; dùng root riêng nếu đây là server nhiều website.
MP_RELEASE=$(date +%Y%m%d-%H%M%S)
sudo mkdir -p /var/backups/minh-phat
sudo tar -czf "/var/backups/minh-phat/web-$MP_RELEASE.tar.gz" -C /var/www/html .
sudo install -m 644 "$HOME/minh-phat-release/index.html" /var/www/html/index.html
sudo mkdir -p /var/www/html/assets
sudo cp -R "$HOME/minh-phat-release/assets/." /var/www/html/assets/
sudo find /var/www/html/assets -type d -exec chmod 755 {} \;
sudo find /var/www/html/assets -type f -exec chmod 644 {} \;
```

Nếu user hệ thống `minhphat` đã tồn tại, bỏ qua lệnh useradd. Source `/opt/minh-phat/backend` và static files do root quản lý; service chỉ được ghi vào state directory. Tài khoản SQLite production là `/var/lib/minh-phat-auth/auth.sqlite3`, không phải thư mục Nginx. Bản backup có dữ liệu tài khoản nếu bạn tự thêm sau này cũng không để trong web root.

## 8. Cấp chứng chỉ TLS trước khi mở API

Giữ HTTP Nginx đang phục vụ root `/var/www/html`, thêm location challenge trong `nginx-demo.conf` nếu chưa có. Domain phải truy cập được đúng server qua port 80.

Nếu đã có Certbot, dùng bản đang cài; không trộn các phương thức cài. Ví dụ theo [hướng dẫn Certbot chính thức cho Nginx/Ubuntu](https://certbot.eff.org/instructions?ws=nginx&os=ubuntufocal):

```bash
# Ubuntu AWS, trường hợp dùng bản snap và chưa cài Certbot bằng apt
sudo apt-get install snapd
sudo snap install --classic certbot
MP_DOMAIN='cloud.example.com'
sudo /snap/bin/certbot certonly --webroot -w /var/www/html -d "$MP_DOMAIN"
```

Thay domain ví dụ bằng domain thật. Certbot hỏi email/điều khoản tương tác. Chứng chỉ phải hợp lệ, không dùng `curl -k` để bỏ qua xác minh khi nghiệm thu. Dùng webroot để tránh tự sửa nhầm virtual host cũ.

Sau khi cấp chứng chỉ, sửa **tất cả** `cloud.example.com` trong `deployment/nginx-auth.conf.example` cho đúng domain, bao gồm server_name, redirect và đường dẫn chứng chỉ. Cài server block domain mới, không ghi đè tùy tiện vhost khác:

```bash
# Ubuntu AWS
sudo cp "$HOME/minh-phat-release/deployment/nginx-auth.conf.example" /etc/nginx/sites-available/minh-phat-auth
sudo nano /etc/nginx/sites-available/minh-phat-auth
sudo ln -s /etc/nginx/sites-available/minh-phat-auth /etc/nginx/sites-enabled/minh-phat-auth
```

Nếu symbolic link đã tồn tại, bỏ qua ln. Kiểm tra vhost HTTP cũ không có server_name trùng domain. Không giữ proxy Basic Auth cũ hoặc proxy trực tiếp tới `10.77.0.3:8000`; chúng sẽ bỏ qua RBAC. File `nginx-live-api.conf.example` cũ nay chỉ còn ghi chú ngừng sử dụng.

## 9. Cấu hình và khởi động service

```bash
# Ubuntu AWS
sudo install -m 600 "$HOME/minh-phat-release/deployment/auth.env.example" /etc/minh-phat-auth.env
sudo nano /etc/minh-phat-auth.env
```

Đặt đúng domain, giữ LIVE tắt lúc đầu:

```dotenv
MP_ENV=production
MP_PUBLIC_ORIGIN=https://YOUR_REAL_DOMAIN
MP_AUTH_DB=/var/lib/minh-phat-auth/auth.sqlite3
MP_STATIC_ROOT=/var/www/html
MP_SESSION_SECONDS=28800
MP_LIVE_ENABLED=false
MP_ONPREM_ORIGIN=http://10.77.0.3:8000
```

Không thêm dấu `/` cuối Origin. Backend production sẽ từ chối HTTP; cookie chỉ gửi qua HTTPS. Service environment không chứa mật khẩu người dùng hay AWS key.

```bash
# Ubuntu AWS
sudo install -m 644 "$HOME/minh-phat-release/deployment/minh-phat-auth.service" /etc/systemd/system/minh-phat-auth.service
sudo systemctl daemon-reload
sudo systemctl enable --now minh-phat-auth
sudo systemctl status minh-phat-auth --no-pager
sudo nginx -t
```

Chỉ khi `nginx -t` thành công:

```bash
sudo systemctl reload nginx
curl -I https://YOUR_REAL_DOMAIN/
curl -i https://YOUR_REAL_DOMAIN/api/auth/me
# Kỳ vọng 200 trang chủ và 401 JSON cho phiên chưa đăng nhập
```

Nginx giữ nguyên URI `/api/*` tới gateway. Uvicorn chỉ tin proxy headers từ `127.0.0.1`; Nginx ghi đè X-Forwarded-For bằng IP thật của kết nối, tránh tin header do client tự gửi. Xem [Uvicorn proxy settings](https://uvicorn.dev/settings/).

## 10. Tạo quản trị viên production

Khởi tạo bằng cùng environment và user của service để database có đúng chủ sở hữu:

```bash
# Ubuntu AWS
cd /opt/minh-phat
sudo -u minhphat env \
  MP_ENV=production \
  MP_PUBLIC_ORIGIN=https://YOUR_REAL_DOMAIN \
  MP_AUTH_DB=/var/lib/minh-phat-auth/auth.sqlite3 \
  MP_STATIC_ROOT=/var/www/html \
  /opt/minh-phat/.venv/bin/python -m backend.manage bootstrap --username superadmin
```

Nhập mật khẩu mạnh khi Terminal hỏi. Lệnh không nhận password trên command line. Mở **HTTPS domain thật**, đăng nhập và tạo những tài khoản cần thiết. Không dùng `seed-demo` hoặc test server ở production. Nếu quên mật khẩu, dùng lệnh tương tự, thay `bootstrap` bằng `reset-password`.

Frontend source mặc định `authRequired: true`, `liveApiEnabled: false`. Không lưu token trong localStorage, không bổ sung mật khẩu vào `config.js`. Cmd+Shift+R để tải lại tài nguyên sau deploy.

## 11. Bật LIVE sau khi có VPN

```bash
# Ubuntu AWS: chỉ kiểm tra từ Cloud qua mạng VPN
sudo wg show
curl --connect-timeout 3 --max-time 8 http://10.77.0.3:8000/health
curl --connect-timeout 3 --max-time 8 http://10.77.0.3:8000/inventory
```

Thành viên Windows kiểm tra Ubuntu VM/FastAPI, routing, AllowedIPs, latest handshake và firewall chỉ cho Cloud VPN IP `10.77.0.1` truy cập 8000. Hai JSON phải đúng hợp đồng ở README.

Sau nghiệm thu:

1. Đặt `MP_LIVE_ENABLED=true` trong `/etc/minh-phat-auth.env`; `sudo systemctl restart minh-phat-auth`.
2. Đặt `liveApiEnabled: true` trong frontend `assets/js/config.js` và deploy lại; có thể đặt `mode: 'LIVE'` hoặc chọn LIVE từ giao diện.
3. Kiểm tra bằng tài khoản kho: đọc được tồn kho, không đọc được `/api/monitoring`. IT Admin không được đọc `/api/inventory`.
4. Thu hồi một quyền từ tài khoản đang đăng nhập ở browser khác: API tiếp theo phải 403; bấm Làm mới hoặc chuyển trang để Sidebar cập nhật. Tab cũng tự kiểm tra phiên khi lấy focus/mỗi 30 giây.

Không cần đổi cấu trúc JSON của thành viên On-Premises, không thêm CORS và không mở proxy trực tiếp. Quyền sửa kho hiện chỉ tác động MOCK; phần ghi LIVE cần hợp đồng nghiệp vụ mới được thống nhất riêng.

## 12. Cập nhật, kiểm tra và giới hạn hiện tại

```bash
# Mac: đồng bộ source vào staging, không dùng --delete trên web root
rsync -av --exclude='__pycache__/' -e "ssh -i $MP_SSH_KEY" index.html assets backend deployment "ubuntu@$MP_EC2_HOST:~/minh-phat-release/"
```

Ubuntu: backup web root, copy static/backend như mục 7, cài lại requirements nếu thay đổi, restart auth service khi đổi Python/config. Chỉ cần reload Nginx khi đổi vhost, luôn chạy `nginx -t` trước. HTML/CSS/JS thay đổi không cần restart Nginx. `assets/data/access-policy.json` được server đọc lúc khởi động nên đổi policy cần restart gateway cùng bản frontend tương ứng.

```bash
# Ubuntu AWS, chẩn đoán
sudo journalctl -u minh-phat-auth -n 60 --no-pager
sudo tail -n 60 /var/log/nginx/error.log
sudo ss -ltnp
sudo nginx -t
sudo /snap/bin/certbot renew --dry-run
```

Lỗi 400 HTTPS/Host: kiểm tra Origin, server_name, X-Forwarded-Proto, cờ trust proxy. Lỗi 403 CSRF: tải lại phiên, không dùng token từ phiên trước. Lỗi 502: kiểm tra service 8001 hoặc API VPN tùy nội dung JSON. Lỗi 503: LIVE chưa bật ở gateway. Cookie/Origin gắn với một domain; IP và localhost không chia sẻ phiên.

Đây là hệ thống lab một instance, một vai trò quản trị theo permission, phiên SQLite. Chưa có MFA, email recovery hay IdP doanh nghiệp; không bổ sung những tính năng này ngoài phạm vi yêu cầu. Không thể thu hồi dữ liệu đã được tải hoặc CSV đã xuất trước khi thu hồi quyền; quyền mới chặn mọi yêu cầu tiếp theo.

**Giới hạn kiểm chứng:** đã kiểm tra local bằng backend thật và trình duyệt; On-Premises LIVE dùng fixture khi test. Chưa SSH lên EC2, chưa cấp chứng chỉ/đổi Nginx đang chạy và chưa kiểm tra hạ tầng VPN/backup thật. Chạy các bước nghiệm thu trên môi trường của nhóm trước khi cho tài khoản thật truy cập qua Internet.

Tài liệu nền: [Argon2-cffi password hashing](https://argon2-cffi.readthedocs.io/en/stable/howto.html), [FastAPI security](https://fastapi.tiangolo.com/tutorial/security/oauth2-jwt/), [Nginx proxy_pass](https://nginx.org/en/docs/http/ngx_http_proxy_module.html#proxy_pass).
