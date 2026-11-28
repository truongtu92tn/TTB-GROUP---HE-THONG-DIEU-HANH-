# Hướng dẫn triển khai TTB Điều hành (Node.js + React + MySQL) lên Hostinger

## 1. Chuẩn bị Database MySQL trên Hostinger hPanel
1. Đăng nhập **Hostinger hPanel** → **Databases → Management**.
2. Tạo Database mới (ví dụ `u123456_ttb`), User mới (ví dụ `u123456_ttbapp`) và mật khẩu mạnh. Ghi lại:
   - `DB_HOST`: thường là `localhost` hoặc `127.0.0.1`
   - `DB_NAME`, `DB_USER`, `DB_PASSWORD`
3. Mở **phpMyAdmin** của database đó → tab **Import**:
   - Import file `0001_init_schema.sql` (trong thư mục `release/sql-import-hostinger/` hoặc `database/migrations/`) → **Go**.
   - Nếu muốn chuyển toàn bộ 65 tài khoản và dữ liệu hiện tại: Import tiếp file `seed_from_sqlite.sql` (có sẵn trong `release/sql-import-hostinger/`, hoặc tạo mới bằng `python database/export_sqlite_to_mysql.py` / `DONG_BO_SQLITE_SANG_MYSQL.bat`).

## 2. Cách A — Deploy trực tiếp từ GitHub trên Hostinger Web Apps (Node.js)
Phù hợp khi kết nối trực tiếp kho GitHub trên màn hình **Thiết lập xây dựng và đầu ra** của Hostinger:
1. Chọn các thông số sau:
   - **Framework cài đặt sẵn (Framework preset):** `Express`
   - **Phiên bản Node:** `22.x` (hoặc `20.x`)
   - **Thư mục gốc (Root directory):** `/` (hoặc `./` / để trống — **không** chọn `backend`)
   - **Trình quản lý gói:** `npm`
   - **Tệp đầu vào (Entry file):** `server.js`
2. Trong mục **Biến môi trường**, thêm đầy đủ các biến:
   ```env
   NODE_ENV=production
   TTB_HTTPS=1
   TTB_BASE_PATH=
   DB_HOST=127.0.0.1
   DB_PORT=3306
   DB_NAME=<tên DB đầy đủ>
   DB_USER=<tên user DB đầy đủ>
   DB_PASSWORD=<mật khẩu DB>
   TTB_DATA_DIR=./private
   ```
   *(Nếu chạy ở thư mục con `/ttb`, đặt `TTB_BASE_PATH=/ttb`; script `ops/hostinger-build.mjs` sẽ tự suy ra `VITE_BASE_PATH=/ttb/` khi build).*
3. Khi Hostinger chạy `npm install` ở thư mục gốc, `postinstall` trong `package.json` sẽ tự cài đặt và biên dịch cả `backend` (ra `backend/dist/server.js`) lẫn `frontend` (ra `frontend/dist/index.html`) rồi khởi chạy `server.js`.

## 3. Cách B — Đóng gói bản phát hành `.zip` và upload thủ công
- Nếu chạy **Domain riêng / Subdomain riêng** (ví dụ `https://ttb.tenmien.com/` hoặc `https://tenmienrieng.com/` — **Khuyên dùng**):
  ```powershell
  node ops/package-release.mjs
  ```
- Nếu đặt ở **Thư mục con** (ví dụ `https://tenmien.com/ttb/`):
  ```powershell
  $env:VITE_BASE_PATH="/ttb/"
  node ops/package-release.mjs
  Remove-Item Env:VITE_BASE_PATH
  ```
- Kết quả tạo ra:
  - `release/ttb-hostinger.zip`: Gói ứng dụng upload lên Hostinger File Manager (đã build sẵn Frontend + Backend).
  - `release/sql-import-hostinger/`: Bộ file SQL import riêng vào phpMyAdmin (**không** upload thư mục này lên `public_html`).

### Tải lên và chạy gói `.zip` trên Hostinger hPanel (Node.js)
1. Trên hPanel → **Domains / Subdomains** → tạo subdomain (ví dụ `ttb.tenmien.com`).
2. Vào **File Manager** → mở thư mục gốc ứng dụng (ví dụ `domains/tenmien.com/public_html/ttb` hoặc thư mục của subdomain).
3. Upload `release/ttb-hostinger.zip` → **Extract** → xóa file `.zip` sau khi giải nén.
4. Sao chép `.env.example` thành `.env`, điền thông tin:
   ```env
   NODE_ENV=production
   TTB_HTTPS=1
   TTB_BASE_PATH=
   DB_HOST=127.0.0.1
   DB_PORT=3306
   DB_NAME=<tên DB đầy đủ>
   DB_USER=<tên user DB đầy đủ>
   DB_PASSWORD=<mật khẩu DB>
   ```
   *(Nếu đặt ở thư mục con `/ttb`, đặt `TTB_BASE_PATH=/ttb`)*.
5. Vào hPanel → **Advanced → Node.js**:
   - **Node.js version:** chọn `20.x` hoặc `22.x`.
   - **Application root:** trỏ vào thư mục vừa giải nén.
   - **Application startup file:** `server.js`.
   - Bấm **Create** → **Run NPM Install** → **Restart**.
6. Vào hPanel → **SSL** → đảm bảo tên miền/subdomain đã có chứng chỉ HTTPS Active.

## 4. Kiểm tra sau triển khai
- Mở `https://<domain>/health/ready` → phải trả `{"status":"ready","db":"mysql"}`.
- Mở `https://<domain>/` → đăng nhập bằng tài khoản hiện có (mật khẩu giữ nguyên do dùng chung PBKDF2-HMAC-SHA256 310.000 vòng) hoặc kiểm tra `private/TAI_KHOAN_KHOI_TAO.txt` nếu khởi tạo mới.
