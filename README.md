# Moodle Document Downloader (Microsoft Edge Extension)

Extension **Microsoft Edge (Manifest V3)** giúp sinh viên quét và tải hàng loạt tài liệu học tập trên **Moodle** trực tiếp bằng phiên đăng nhập hiện tại của trình duyệt, lưu có tổ chức theo môn học và tuần/chương.

> [!IMPORTANT]
> **Trạng thái xác minh hiện tại:** Extension **đã kiểm trên fixture/demo và chạy nạp thử trên Microsoft Edge (Load unpacked), chưa xác minh trên Moodle thật của trường.**

---

## 1. Cài đặt trên Microsoft Edge (Load unpacked)

1. Mở Microsoft Edge và truy cập `edge://extensions`.
2. Bật công tắc **Developer mode** (Chế độ nhà phát triển).
3. Bấm **Load unpacked** (Tải tiện ích đã giải nén).
4. Chọn thư mục **`extension/`** trong workspace (thư mục chứa tệp `manifest.json`).
5. Ghim biểu tượng **Moodle Document Downloader** lên thanh công cụ Edge nếu cần.

### Bản đóng gói ZIP

- Tệp ZIP sẵn sàng phân phối/lưu trữ: `dist/moodle-edge-downloader.zip` (chứa `manifest.json` ở gốc).
- Tạo lại file ZIP bằng lệnh:

```powershell
npm run package
```

> Lưu ý: Chỉ gửi lên Microsoft Edge Add-ons (Partner Center) khi có yêu cầu riêng.

---

## 2. Hướng dẫn sử dụng

1. Đăng nhập Moodle trên Microsoft Edge như bình thường và mở trang chính của một môn học (ví dụ `.../course/view.php?id=...`).
2. Bấm biểu tượng **Moodle Document Downloader** trên thanh công cụ Edge.
3. Chọn/bỏ chọn tùy chọn **Quét cả Page, Book & đề bài** nếu muốn quét thêm tài liệu đính kèm giai đoạn 2 (mặc định bật).
4. Bấm **Quét tài liệu**.
5. Xem danh sách tệp được nhóm theo tuần/chương:
   - Dùng **Chọn tất cả** hoặc tích chọn từng tệp muốn tải.
   - Các mục **URL ngoài Moodle**, **Mục bị khóa**, hoặc **Thư mục ZIP dạng POST** được hiển thị riêng để mở thủ công.
   - Nếu có section quét chưa hết hoặc hết phiên đăng nhập, cảnh báo sẽ hiển thị ở đầu danh sách.
6. Chọn **Cách lưu tệp**, rồi bấm **Tải mục đã chọn**.
   - **Chia theo chương** (mặc định) lưu vào `Downloads/<Tên môn>/<Tuần hoặc chương>/[Thư mục con/]<Tên tệp>`.
   - **Gom chung một thư mục** lưu tất cả tệp đã chọn vào `Downloads/<Tên môn> - Tất cả tài liệu/<Tên tệp>`. Tệp trùng tên được thêm hậu tố để giữ cả hai. Khi thử lại, tệp vẫn vào cùng thư mục của lượt tải.
7. Bạn có thể đóng popup trong khi đang tải và mở lại bất kỳ lúc nào để xem tiến độ (`Đang chờ`, `Đang tải`, `Đã tải`, `Lỗi`) của đúng môn đang tải, hoặc chọn riêng các mục lỗi và bấm **Thử lại mục lỗi đã chọn**.

### Chạy thử với trang Moodle mô phỏng (Demo)

Nếu chưa có Moodle thật, bạn có thể chạy máy chủ mô phỏng cục bộ đi kèm:

```powershell
node demo/mock-moodle-server.mjs 4173
```

Sau đó mở `http://127.0.0.1:4173/course/view.php?id=101` trên Microsoft Edge, bấm extension và quét thử.

---

## 3. Phạm vi hỗ trợ

| Nhóm nguồn | Trạng thái hỗ trợ | Ghi chú |
| --- | --- | --- |
| **File** trên trang môn (`mod/resource`) | Hỗ trợ (MVP) | Hỗ trợ link trực tiếp, trang xem trung gian, link tương đối và URL không có phần mở rộng. |
| **Folder** Moodle (`mod/folder`) | Hỗ trợ (MVP) | Duyệt cây thư mục và thư mục con; hỗ trợ tải từng tệp hoặc gói ZIP dạng GET. Thư mục ZIP dạng POST được liệt kê để mở thủ công. |
| **Tệp gắn trực tiếp trong section** | Hỗ trợ (MVP) | Quét link tệp trong nội dung tuần/chương/label và nhóm theo tiêu đề section. |
| **Section có trang riêng** | Hỗ trợ (MVP) | Theo các link section cùng môn học, có chống vòng lặp và giới hạn số trang quét. |
| **Page, Book, Assignment** | Hỗ trợ (Giai đoạn 2) | Tải tệp đính kèm trong Page, các chương Book (theo mục lục) và phần đề bài Assignment (loại trừ bài nộp và phản hồi của sinh viên). Không xuất toàn văn HTML/PDF. |
| **URL ngoài Moodle & mục bị khóa** | Hiển thị mở thủ công | Không tự động tải Google Drive, OneDrive hoặc tài nguyên ngoài origin Moodle. |
| **Quiz, Forum, Điểm, Bài nộp, Sao lưu** | Ngoài phạm vi | Bị bỏ qua khi quét. |

---

## 4. Quyền của extension (`manifest.json`)

Extension sử dụng Manifest V3 với tập quyền tối thiểu:

- `activeTab`: Đọc DOM và URL của tab Moodle hiện tại chỉ khi người dùng bấm vào extension.
- `scripting`: Thực thi `fetch(..., { credentials: "same-origin" })` bên trong chính tab Moodle đang mở để lấy HTML trang section/folder/file wrapper bằng phiên đăng nhập hiện có, **không đọc hay lưu cookie/token đăng nhập**.
- `downloads`: Tải tệp qua Edge Downloads API, gợi ý đường dẫn lưu sạch theo quy tắc Windows và theo dõi trạng thái hoàn tất/lỗi.
- `storage`: Lưu kết quả quét gần nhất và trạng thái hàng đợi tải cục bộ (`chrome.storage.local`) để khôi phục khi đóng/mở lại popup hoặc khi Service Worker khởi động lại.

Extension **không** xin `<all_urls>` hay `host_permissions` rộng, và **không** gửi dữ liệu ra máy chủ bên thứ ba.

---

## 5. Kiểm thử & Mức độ xác minh

Chạy toàn bộ bộ kiểm thử bằng Node.js (v24+):

```powershell
npm test
```

### Bảng tổng hợp xác minh

| Hạng mục | Đã kiểm chứng trên | Ghi chú |
| --- | --- | --- |
| Cài đặt extension trên Edge (`Load unpacked`) & khởi chạy Service Worker | **Microsoft Edge 158.0.4370.45** | Kiểm tra thực tế bằng `--load-extension` + CDP. |
| Quét MVP (File, Folder, inline, section riêng, trùng link, trùng tên khác nội dung, 403/404/login, ngoài phạm vi) | **Fixture & Mock Server cục bộ** | Chưa xác minh trên Moodle thật của trường. |
| Quét Giai đoạn 2 (Page, Book nhiều chương, đề bài Assignment & loại trừ bài nộp) | **Fixture & Mock Server cục bộ** | Chưa xác minh trên Moodle thật của trường. |
| Tải tệp, làm sạch tên file Windows, chống ghi đè, phát hiện HTML thay cho tệp, thử lại mục lỗi, khôi phục trạng thái | **Node unit test & Integration test (adapter đĩa thật)** | Cần kiểm chứng thêm hành vi khởi động lại Service Worker thực tế khi tải dài trên Edge. |
