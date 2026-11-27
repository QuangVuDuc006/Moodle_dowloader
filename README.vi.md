# Tiện ích tải tài liệu Moodle cho Microsoft Edge

[English](README.md) · **Tiếng Việt**

![Tài liệu học tập được gom vào một thư mục tải xuống](docs/assets/moodle-downloader-cover.webp)

Tải nhiều tệp từ một môn Moodle trong một lượt. Bạn có thể giữ thư mục theo từng chương hoặc gom tất cả tệp đã chọn vào một thư mục để sao chép một lần.

**[Tải tiện ích Edge (.zip)](https://github.com/QuangVuDuc006/Moodle_dowloader/raw/refs/heads/main/dist/moodle-edge-downloader.zip)** · [Cài đặt](#cài-đặt) · [Cách sử dụng](#cách-sử-dụng)

## Cài đặt

Bạn cần Microsoft Edge trên máy tính và quyền truy cập môn học trên Moodle.

1. Tải và giải nén [moodle-edge-downloader.zip](https://github.com/QuangVuDuc006/Moodle_dowloader/raw/refs/heads/main/dist/moodle-edge-downloader.zip). Trên Windows, bấm chuột phải vào ZIP và chọn **Giải nén tất cả** (Extract All).
2. Mở `edge://extensions` trong Edge và bật **Chế độ nhà phát triển** (Developer mode).
3. Bấm **Tải tiện ích đã giải nén** (Load unpacked) và chọn thư mục chứa `manifest.json`. Giữ thư mục này tại chỗ sau khi cài.
4. Mở menu **Tiện ích mở rộng** (Extensions) trên thanh công cụ Edge và chọn **Moodle Document Downloader**. Bạn có thể ghim tiện ích để mở nhanh hơn.

## Cách sử dụng

1. Đăng nhập Moodle và mở **trang chính của môn học**.
2. Mở tiện ích và bấm **Quét tài liệu**.
3. Tích từng tệp cần tải hoặc bấm **Chọn tất cả**. Danh sách vẫn chia theo tuần hoặc chương để bạn dễ kiểm tra nguồn của từng tệp.
4. Trong **Cách lưu tệp**, chọn một cách bên dưới. Bấm **Tải mục đã chọn** và đợi lượt hiện tại hoàn tất trước khi bắt đầu lượt mới.

| Cách lưu | Ví dụ trong thư mục tải xuống của Edge |
| --- | --- |
| **Chia theo chương** (mặc định) | `Cấu trúc dữ liệu/C3 - Lists/Bài giảng.pdf` |
| **Gom chung một thư mục** | `Cấu trúc dữ liệu - Tất cả tài liệu/Bài giảng.pdf` |

Hai tệp trùng tên vẫn được giữ với tên như `Bài giảng.pdf` và `Bài giảng (2).pdf`. Bạn có thể đóng rồi mở lại tiện ích để xem tiến độ. Nếu tải lỗi, chọn tệp bị lỗi rồi bấm **Thử lại mục lỗi đã chọn**. Tệp thử lại dùng cách lưu của lượt tải ban đầu.

## Tài liệu có thể tải

- Tệp đăng trực tiếp trên trang môn hoặc trong thư mục Moodle, chẳng hạn PDF, Word, PowerPoint, Excel và ZIP.
- Tệp đính kèm trong trang bài giảng, sách và phần hướng dẫn của đề bài. Tùy chọn **Quét cả Page, Book & đề bài** được bật mặc định.
- Liên kết ngoài, mục bị khóa và một số thư mục Moodle được hiển thị riêng để mở thủ công. Điểm, bài nộp, bài kiểm tra và nội dung diễn đàn nằm ngoài phạm vi tải.

Tiện ích dùng phiên đăng nhập Moodle đang mở và quyền truy cập sẵn có của tài khoản. Kết quả quét và tiến độ tải được lưu cục bộ trong Edge. Tiện ích dùng các quyền `activeTab`, `scripting`, `downloads` và `storage`. Dữ liệu không được gửi đến máy chủ bên thứ ba.

> [!NOTE]
> Đã kiểm tra trên Microsoft Edge với Moodle mô phỏng. Kết quả quét có thể khác tùy phiên bản, giao diện và cấu hình Moodle của từng trường.

## Xử lý lỗi thường gặp

| Bạn thấy gì? | Cách xử lý |
| --- | --- |
| Edge báo lỗi khi nạp tiện ích | Giải nén ZIP trước, rồi chọn thư mục có `manifest.json`. |
| Tiện ích không nhận diện trang môn | Mở trang chính của môn, thường có địa chỉ dạng `/course/view.php?id=...`, rồi quét lại. |
| Phiên Moodle đã hết hạn | Đăng nhập lại và thử tải các tệp lỗi. Nếu vẫn lỗi, quét lại để lấy liên kết mới. |
| Quét chưa trọn vẹn hoặc thiếu tệp | Xem cảnh báo trong tiện ích, đối chiếu với trang môn rồi mở trực tiếp những mục còn thiếu trên Moodle. |
| Mục cần mở thủ công | Mở mục đó trong Moodle hoặc dịch vụ được liên kết rồi dùng nút tải của trang nếu có. |

## Cập nhật tiện ích

Tải ZIP mới rồi giải nén đè vào thư mục đã chọn khi cài. Mở `edge://extensions` và bấm **Tải lại** (Reload) trên thẻ của tiện ích.

## Phát triển và góp ý

Chạy `npm test` với Node.js 24 trở lên. Để chạy thử demo, dùng `node demo/mock-moodle-server.mjs 4173` rồi mở `http://127.0.0.1:4173/course/view.php?id=101` trên Edge. Dùng `npm run package` với Python 3 để tạo lại ZIP.

[Báo lỗi trên GitHub](https://github.com/QuangVuDuc006/Moodle_dowloader/issues/new) và ghi phiên bản Edge, loại tài liệu Moodle cùng các bước gặp lỗi. Che thông tin tài khoản và liên kết môn học riêng tư trước khi chia sẻ ảnh chụp.
