# Moodle Document Downloader cho Microsoft Edge

Tải nhiều tài liệu từ một môn Moodle chỉ trong một lượt. Bạn có thể tải PDF, Word, PowerPoint, Excel, ZIP và các tệp khác mà tài khoản Moodle của bạn có quyền tải. Chọn lưu theo từng chương hoặc gom tệp vào một thư mục để dễ sao chép.

**[⬇ Tải tiện ích (.zip)](https://github.com/QuangVuDuc006/Moodle_dowloader/raw/refs/heads/main/dist/moodle-edge-downloader.zip)**

## Cài đặt trên Edge

Bạn chỉ cần Microsoft Edge trên máy tính và tài khoản truy cập Moodle. Tải bản ZIP từ GitHub, giải nén rồi chọn thư mục đã giải nén trong Edge.

1. Tải **moodle-edge-downloader.zip** bằng nút ở trên. Trên Windows, bấm chuột phải vào tệp ZIP và chọn **Giải nén tất cả** (Extract All).
2. Mở Microsoft Edge, nhập `edge://extensions` vào thanh địa chỉ và nhấn **Enter**.
3. Bật **Chế độ nhà phát triển** (Developer mode), rồi bấm **Tải tiện ích đã giải nén** (Load unpacked).
4. Chọn thư mục vừa giải nén, nơi bạn thấy tệp `manifest.json`. Giữ thư mục này ở một vị trí dễ tìm vì Edge đọc tiện ích từ đó.
5. Bấm biểu tượng **Tiện ích mở rộng** (Extensions) trên thanh công cụ Edge, rồi chọn **Moodle Document Downloader**. Bạn có thể ghim tiện ích để mở nhanh hơn.

## Tải tài liệu từ một môn

1. Đăng nhập Moodle như bình thường và mở **trang chính của môn học**.
2. Mở **Moodle Document Downloader** và bấm **Quét tài liệu**. Tùy chọn **Quét cả Page, Book & đề bài** được bật sẵn để tìm thêm tệp đính kèm trong trang bài giảng, sách và đề bài.
3. Bấm **Chọn tất cả** hoặc đánh dấu từng tệp bạn muốn tải. Danh sách vẫn được nhóm theo tuần hoặc chương để bạn dễ kiểm tra.
4. Chọn **Cách lưu tệp**, rồi bấm **Tải mục đã chọn**. Đợi lượt hiện tại hoàn tất trước khi bắt đầu lượt mới.

| Cách lưu | Ví dụ trong thư mục tải xuống của Edge |
| --- | --- |
| **Chia theo chương** (mặc định) | `Cấu trúc dữ liệu/C3 - Lists/Bài giảng.pdf` |
| **Gom chung một thư mục** | `Cấu trúc dữ liệu - Tất cả tài liệu/Bài giảng.pdf` |

Chọn **Gom chung một thư mục** nếu bạn muốn sao chép toàn bộ tệp đã chọn sang chỗ khác trong một lần. Nếu hai tệp trùng tên, Edge giữ cả hai bằng hậu tố như `Bài giảng (2).pdf`.

Bạn có thể đóng cửa sổ tiện ích khi đang tải và mở lại để xem tiến độ. Nếu có lỗi, chọn các tệp bị lỗi rồi bấm **Thử lại mục lỗi đã chọn**. Tệp thử lại dùng cách lưu của lượt tải ban đầu.

## Khi quét thiếu hoặc tải lỗi

| Bạn thấy gì? | Cách xử lý |
| --- | --- |
| **Load unpacked** báo lỗi | Kiểm tra bạn đã giải nén ZIP và chọn thư mục chứa `manifest.json`. |
| Tiện ích báo tab hiện tại không phải trang môn Moodle | Mở trang chính của môn, thường có địa chỉ dạng `/course/view.php?id=...`, rồi quét lại. |
| Phiên đăng nhập hết hạn | Đăng nhập lại Moodle rồi thử lại mục bị lỗi. Nếu vẫn lỗi, quét lại để lấy liên kết mới. |
| **Quét chưa trọn vẹn** hoặc danh sách thiếu tệp | Xem cảnh báo trong tiện ích, đối chiếu với từng tuần hoặc chương, rồi mở trực tiếp các mục bị thiếu trên Moodle. |
| Mục yêu cầu mở thủ công | Mở mục đó trên Moodle để dùng nút tải của trang. Trường hợp này có thể gặp ở liên kết Google Drive, OneDrive hoặc một số thư mục ZIP. |

## Phạm vi hỗ trợ và quyền riêng tư

Tiện ích tìm tệp đăng trực tiếp trên trang môn, tệp trong thư mục Moodle và tệp đính kèm trong Page, Book hoặc đề bài. Quyền truy cập vẫn theo tài khoản Moodle của bạn. Nội dung như điểm, bài nộp, quiz và diễn đàn nằm ngoài phạm vi tải.

Tiện ích dùng phiên đăng nhập đang mở trong Edge và không yêu cầu nhập mật khẩu riêng. Kết quả quét gần nhất và tiến độ tải được lưu cục bộ trong trình duyệt. Tiện ích dùng các quyền `activeTab`, `scripting`, `downloads` và `storage`, và không gửi dữ liệu ra máy chủ bên thứ ba.

Bản hiện tại đã được kiểm tra trên Edge với Moodle mô phỏng. Kết quả quét có thể khác tùy giao diện, phiên bản và cấu hình Moodle của từng trường.

## Cập nhật tiện ích

Tải bản ZIP mới và giải nén đè các tệp vào đúng thư mục bạn đã chọn khi cài. Sau đó mở `edge://extensions` và bấm **Tải lại** (Reload) trên thẻ **Moodle Document Downloader**. Nếu tải mã nguồn của repo, bạn có thể chọn thư mục `extension/` khi cài.

## Dành cho người đóng góp

Dùng **Node.js 24 trở lên** để chạy kiểm thử và demo. Lệnh đóng gói cần **Python 3**.

```sh
npm test
node demo/mock-moodle-server.mjs 4173
```

Sau khi chạy demo, mở `http://127.0.0.1:4173/course/view.php?id=101` trên Edge để quét thử. Chạy `npm run package` để tạo lại `dist/moodle-edge-downloader.zip`.

Nếu gặp lỗi, hãy [mở một issue](https://github.com/QuangVuDuc006/Moodle_dowloader/issues/new) với bước tái hiện, phiên bản Edge và loại tài liệu gặp lỗi. Hãy che thông tin tài khoản và đường dẫn riêng tư trong ảnh chụp trước khi đăng.
