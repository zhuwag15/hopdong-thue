# Tool điền Hợp đồng thuê căn hộ

Hỗ trợ nhiều cơ sở, mỗi cơ sở có bộ giấy tờ riêng:

| Cơ sở | Hợp đồng thuê | Tờ khai CT01 (đăng ký tạm trú) |
|---|---|---|
| Hòa Xuân | có | có |
| Tôn Đản | chờ bổ sung | chờ bổ sung |
| Liên Chiểu | có | có |

Thời hạn hợp đồng mặc định **24 tháng**. Ô số điện thoại luôn để trống trên mọi form. Email được tự tạo ngẫu nhiên từ họ tên + ngày sinh (bấm "Đổi" để tạo email khác, hoặc gõ đè email thật). Chữ dài được thu nhỏ cho vừa đúng ô, không đổi lề; riêng địa chỉ thường trú trong hợp đồng được xuống 2 dòng khi quá dài. Form CT01 đã rút ngắn dãy chấm SĐT để email nằm cùng dòng với "6. Email:". Ở bước xuất ảnh, tick chọn xuất Hợp đồng, CT01 hoặc cả hai. CT01 được điền: họ tên, ngày sinh, giới tính, 12 ô số định danh, SĐT, email, họ tên và số định danh chủ hộ (người thuê là chủ hộ), ngày ký ở cột chủ sở hữu và người kê khai, chữ ký và họ tên người kê khai. Chỉ xuất trang 1 của CT01 (các trang sau là chú thích).

Web app chạy trên điện thoại: quét CCCD/hộ chiếu → tự điền hợp đồng → chữ ký bên thuê tự sinh từ tên → xuất 4 ảnh JPG giống chụp tờ giấy bằng điện thoại.

Mọi xử lý (quét QR, OCR, vẽ ảnh) chạy **trên trình duyệt điện thoại**, server chỉ phát file tĩnh. Không lưu thông tin khách ở đâu cả. Trên máy chỉ lưu cài đặt (giá thuê, cọc, kiểu ảnh) và chữ ký bên cho thuê (nếu bật).

## Chạy trên Proxmox (VM/LXC có Docker)

```bash
docker compose up -d --build        # http://<ip-vm>:8080
```

**Camera chỉ mở được qua HTTPS.** Chọn 1 trong các cách:

| Cách | Làm gì |
|---|---|
| Đã có reverse proxy (Nginx Proxy Manager, Traefik, Caddy…) | Trỏ domain, ví dụ `hopdong.domain.vn` → `http://<ip-vm>:8080`, bật SSL |
| Cloudflare Tunnel | `cloudflared tunnel` trỏ về `http://localhost:8080`, nên bật thêm Cloudflare Access để giới hạn người dùng |
| Chỉ dùng trong LAN | Sửa IP trong `Caddyfile` → `docker compose --profile lan up -d` → mở `https://<ip>:8443`, rồi cài chứng chỉ gốc của Caddy lên điện thoại (`docker compose exec caddy cat /data/caddy/pki/authorities/local/root.crt`) |

Không có HTTPS thì nút **“Chụp / chọn ảnh”** vẫn dùng được, vì nó dùng camera gốc của điện thoại.

Mở trang → menu trình duyệt → **Thêm vào màn hình chính** để dùng như app.

## Cách dùng

1. **Quét**
   - **CCCD**: đọc mã QR mặt trước, ra đủ họ tên, ngày sinh, số CCCD và địa chỉ, có dấu.
   - **Hộ chiếu**: đọc 2 dòng MRZ. App tự sửa lỗi đọc nhầm (O/0, I/1…) bằng chữ số kiểm tra. Hộ chiếu không có địa chỉ nên phải nhập tay.
   - Chế độ hộ chiếu cũng đọc được mặt sau CCCD (3 dòng MRZ), nhưng tên sẽ không dấu.
   - Mẹo: nếu quét trực tiếp khó lấy nét, dùng **Chụp / chọn ảnh**. Camera gốc lấy nét tốt hơn, nhất là trên iPhone.
2. Nhập SĐT, số tháng (ngày kết thúc tự tính), tiền thuê, cọc… Các ô tiền, kỳ thanh toán, kiểu ảnh được nhớ cho lần sau.
3. Chữ ký bên thuê được app **tự sinh từ tên** khách (không cần ký tay): lấy **tên lót + tên**, **bỏ dấu** (vd “Nguyễn Văn Hùng” → “Van Hung”), viết liền một nét, kiểu chữ ký thật hơn và cố tình hơi khó đọc. Ô **Tên ký** sửa được, chọn được 4 kiểu nét và màu mực, bấm **Đổi chữ ký khác** để ra nét mới. Nếu tick “Chèn chữ ký bên cho thuê”, chỉ cần ký 1 lần, chữ ký được lưu trên máy.
4. **Tạo ảnh**: chọn kiểu điền (viết tay hoặc đánh máy), nét chữ tay (viết liền nghiêng hoặc chữ in tay), màu mực (xanh, đen), nền (ngẫu nhiên mỗi lần, bàn gỗ, bàn sáng, mặt đá, khăn trải bàn, nền tối, hoặc ảnh phẳng), độ hiệu ứng và độ phân giải. Bấm **Chia sẻ** để gửi thẳng qua Zalo, hoặc **Tải về**. Mỗi lần xuất là một "buổi chụp" mới: mặt bàn, màu đèn, độ sáng, độ nhiễu thay đổi; trong cùng một lần, mỗi trang lại có góc nghiêng, khoảng cách, bóng tay, độ cong/nếp gấp giấy khác nhau.

## Thêm / sửa form cho từng cơ sở

1. Đặt file Word (.docx hoặc .doc) vào `tools/forms/` đúng tên trong `tools/sites.json`:
   - Hợp đồng: `hoa-xuan.docx`, `ton-dan.docx`, `lien-chieu.docx`
   - CT01: `hoa-xuan-ct01.docx`, `ton-dan-ct01.docx`, `lien-chieu-ct01.docx`
   Muốn thêm cơ sở mới thì thêm một mục vào `tools/sites.json`.
   Form CT01 phải để **trống** các ô của người khai (nếu file còn thông tin khách cũ thì xoá trước).
2. Dựng lại:
   ```bash
   pip install pymupdf          # cần thêm libreoffice
   python3 tools/build_pages.py            # tất cả cơ sở có file .docx
   python3 tools/build_pages.py ton-dan    # hoặc một cơ sở
   ```
   Script dựng ảnh các trang vào `public/assets/sites/<id>/` và tự dò vị trí ô trống dựa theo chữ đứng trước dãy chấm (“lập Ngày”, “tổng cộng là”, “đặt cọc là”…) và các dòng trong phần **BÊN THUÊ**. Nếu form mới dùng câu chữ khác, script sẽ báo những ô không tìm thấy; khi đó sửa `DOT_FIELDS` / `COLON_FIELDS` ở đầu script.
3. Đổi `VERSION` trong `public/sw.js`, rồi `docker compose up -d --build`.

Trên app: chọn cơ sở ở đầu trang. Tiền thuê, cọc, kỳ thanh toán và chữ ký bên cho thuê được nhớ **riêng cho từng cơ sở**.

## Cấu trúc

```
public/
  index.html, css/app.css
  js/app.js        giao diện, luồng chính
  js/scanner.js    camera, QR (zxing-wasm + BarcodeDetector), OCR MRZ (tesseract.js)
  js/cccd.js       đọc chuỗi QR CCCD
  js/mrz.js        đọc MRZ TD3/TD1 + sửa lỗi bằng chữ số kiểm tra
  js/render.js     điền chữ, chữ ký lên trang
  js/handwriting.js mô phỏng chữ viết tay bút bi
  js/photo.js      hiệu ứng ảnh chụp (phối cảnh, giấy cong, bóng, ánh sáng, nhiễu)
  js/signature.js  bảng ký tay (dùng cho chữ ký bên cho thuê)
  js/signature-gen.js  sinh chữ ký từ tên (tên lót + tên, bỏ dấu, viết liền)
  assets/sites.json            danh sách cơ sở (sinh tự động)
  assets/sites/<id>/           ảnh trang + layout.json của từng cơ sở
  vendor/          thư viện + font (chạy offline, không gọi CDN)
tools/sites.json, tools/forms/*.docx, tools/build_pages.py
```
