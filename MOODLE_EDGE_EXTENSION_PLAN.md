# Kế hoạch triển khai extension tải tài liệu Moodle cho Microsoft Edge

## 1. Mục tiêu

Sinh viên mở một môn trên Moodle bằng Edge, đăng nhập như thường lệ, bấm vào extension, xem danh sách tài liệu và tải tất cả hoặc tải các mục đã chọn. Giữ định dạng và tên tệp gốc khi xác định được. Lưu theo môn và tuần/chương để dễ tìm lại. Người dùng biết tệp nào tải thành công, tệp nào lỗi và mục nào cần xử lý thủ công.

Đây là kế hoạch bàn giao cho AGY. Workspace hiện trống. Chưa có URL, phiên bản hoặc mẫu trang Moodle của trường. Có thể triển khai và kiểm thử trên trang Moodle mô phỏng trước, rồi dùng một môn thật để xác nhận độ phủ. Không yêu cầu tài khoản, mật khẩu, cookie, token hay bản HTML chứa thông tin cá nhân để bắt đầu.

## 2. Phạm vi

| Nguồn | Yêu cầu |
| --- | --- |
| **File** trên trang môn | Tải tệp gốc dù link đi qua trang xem hoặc URL không có phần mở rộng. Hỗ trợ mọi định dạng tệp tải được, kể cả tệp không có đuôi. |
| **Folder** Moodle | Đi vào thư mục mà sinh viên thấy, tìm tệp và thư mục con. Ưu tiên tải từng tệp để chọn và thử lại riêng. Nếu một thư mục chỉ cung cấp nút tải ZIP, có thể hiển thị gói ZIP như một mục khi đã xác nhận luồng tải. |
| **Tệp gắn trực tiếp trên trang môn** | Tìm link tệp trong nội dung tuần/chương. Giữ nhóm theo tiêu đề Moodle. |
| **Section có trang riêng** | Theo các link section hiển thị thuộc đúng môn đang mở. Rà nhiều section có phân trang hoặc tải động trên mẫu thật trước khi tuyên bố hỗ trợ chúng. |
| **Page, Book và bài tập** | Giai đoạn 2 tải tệp đính kèm trong nội dung bài giảng hoặc đề bài mà sinh viên thấy. Với Book, duyệt mục lục và các chương cùng tài nguyên. Xuất toàn văn HTML/PDF và dữ liệu bài nộp nằm ngoài phạm vi hiện tại. |
| **URL ngoài Moodle** | Hiển thị tên và link để người dùng mở. Tích hợp tải Google Drive, OneDrive, video phát trực tuyến hoặc công cụ ngoài là hạng mục riêng. |

Quiz, diễn đàn, dữ liệu điểm, tệp của người khác, chủ đề bị khóa và sao lưu toàn khóa học nằm ngoài phạm vi. Giới hạn tải dựa trên quyền của phiên đăng nhập hiện tại. Link bị từ chối truy cập hoặc đã hết hạn phải được báo đúng trạng thái.

## 3. Trải nghiệm trên Edge

1. Trên trang môn, người dùng bấm biểu tượng extension rồi bấm **Quét tài liệu**. Khi tab không phải trang môn, hướng dẫn mở Moodle và hiện lý do nếu không thể quét.
2. Nhóm kết quả theo tuần/chương, hiện tên và loại tệp nếu biết. Có checkbox, **Chọn tất cả** và **Tải mục đã chọn**. Hiện riêng mục không có đường tải, mục bị khóa và section quét chưa xong nếu phát hiện được.
3. Hiện số tệp đang chờ, đang tải, đã tải và lỗi. Người dùng có thể đóng popup, mở lại để xem trạng thái và thử lại mục lỗi. Mỗi đợt tải hiển thị môn tương ứng để tránh nhầm khi đổi tab.
4. Đường dẫn mặc định là `Downloads/<Tên môn>/<Tuần hoặc chương>/<Tên tệp>`. Làm sạch thành phần đường dẫn theo quy tắc Windows, xử lý tên trùng và tránh ghi đè. Nếu cùng một tệp xuất hiện nhiều nơi, tải một bản và ưu tiên vị trí xuất hiện đầu tiên theo thứ tự của trang môn.

## 4. Kiến trúc và nguyên tắc triển khai

- Dùng WebExtensions Manifest V3 cho Edge Chromium, JavaScript thuần và API trình duyệt. Extension chạy cục bộ. Bắt đầu bằng `activeTab`, `scripting`, `downloads`, thêm `storage` để giữ phiên quét và hàng đợi nếu cần. Kiểm tra yêu cầu quyền trên Edge thật. Nếu triển khai cần quyền host, xin đúng origin Moodle và ghi lý do trong README.
- Luồng quét bắt đầu từ DOM của tab Moodle. Nhận diện link theo cấu trúc course, section và loại tài nguyên. Tách phân tích HTML khỏi API trình duyệt để chạy kiểm thử bằng fixture. Giữ URL đầy đủ cho request được phép, phân giải link tương đối và bỏ fragment khi dùng URL làm khóa. Giữ các tham số định danh cần thiết. Giới hạn quét đúng origin, đúng môn và đúng loại trang được hỗ trợ. Chống vòng lặp. Báo khi duyệt chưa hết.
- Dùng phiên hiện tại của trình duyệt. Xác minh endpoint, trang trung gian, redirect và cách trình duyệt gửi thông tin phiên trước khi chốt bộ nhận diện. Nhận diện lỗi như chuyển về trang đăng nhập, 403, 404 và trang HTML trả về thay cho tệp. Nếu tài nguyên dùng thao tác đặc thù của trường, chỉ hỗ trợ sau khi xác nhận bằng luồng sinh viên bình thường. Không đọc hoặc lưu cookie hay token đăng nhập riêng. Không ghi URL có tham số nhạy cảm vào log.
- Popup hiển thị danh sách và gửi yêu cầu. Service worker quản lý tải, chạy một số ít tệp đồng thời và nhận cập nhật từ Downloads API. Chỉ đánh dấu thành công khi API xác nhận đã hoàn tất. Nếu xác định được tệp nhận về là trang đăng nhập hoặc trang lỗi, báo thất bại dù trình duyệt đã lưu tệp. Lưu trạng thái và ID tải để đối chiếu sau khi popup đóng hoặc worker khởi động lại. Nếu trình duyệt xác nhận tệp đã tải nhưng trạng thái cục bộ bị gián đoạn, đối chiếu trước khi thử lại để hạn chế tải trùng.
- Chỉ dùng link xuất hiện trong tài nguyên mà sinh viên được phép mở. Không đoán ID, dò tệp ẩn hoặc tải URL ngoài trường một cách tự động. Không gửi nội dung tài liệu, dữ liệu khóa học hoặc thông tin phiên đến dịch vụ bên thứ ba. Render tên tài liệu như văn bản thuần và kiểm tra URL, đường dẫn lưu ở cả phía quét lẫn phía tải.

## 5. Phân chia công việc cho AGY

Director đọc hướng dẫn tại workspace và thư mục cha, kiểm tra BMAD hiện có nếu áp dụng. Trước khi phân công, hãy tìm cấu hình subagent đang hoạt động trong AGY và đọc tài liệu hoặc tệp hướng dẫn của từng agent có sẵn. Dựa vào năng lực và giới hạn ghi trong tài liệu để chọn agent phù hợp, rồi chốt hợp đồng dữ liệu và phạm vi sở hữu file. Dùng native subagents với cấu hình sẵn có. Nếu thiếu agent phù hợp cho phần nào, Director tự xử lý phần đó. Mỗi Worker nhận một nhiệm vụ, được báo rằng checkout có người khác đang sửa và giữ các thay đổi ngoài phạm vi sở hữu. Áp dụng hướng dẫn của AGY về quyền tạo thêm subagent.

| Nhóm việc | Phạm vi sở hữu đề xuất | Kết quả cần bàn giao |
| --- | --- | --- |
| **Bộ quét Moodle** | `src/moodle/` và fixture của bộ quét | Phát hiện course/section, File, Folder và link trực tiếp. Tách phần phân tích test được. Báo các giả định phụ thuộc Moodle của trường. |
| **Giao diện popup** | `src/popup/` | Popup hiển thị nhóm, chọn tệp, tải, tiến độ và lỗi. Có thao tác bằng bàn phím, nhãn rõ và trạng thái rỗng. |
| **Review sau tích hợp** | Review phòng thủ sau khi ghép, không sửa file đồng sở hữu | Rà quyền extension, kiểm tra link/đường dẫn, đăng nhập hết hạn, trạng thái khi đóng popup và nguy cơ tải ngoài phạm vi. Báo phát hiện có mức độ, file và cách kiểm tra. |
| **Director** | `manifest.json`, service worker, hợp đồng dữ liệu, tích hợp, README và đóng gói | Kết nối popup với bộ quét và Downloads API. Review thay đổi của từng Worker, sửa phát hiện và chạy kiểm thử tích hợp. |

Chốt hợp đồng tối thiểu trước khi chạy song song: `scan(courseTab)` trả thông tin môn, danh sách ứng viên và lỗi theo section. Mỗi ứng viên có khóa ổn định, tên hiển thị, tuần/chương, URL tải nếu có và lý do nếu chưa tải được. Popup gửi khóa của các mục đã chọn. Worker kiểm tra khóa thuộc kết quả quét và cấp trạng thái từng tệp. Director có thể điều chỉnh tên và cấu trúc theo repo, rồi thông báo cho Workers trước khi ghép.

## 6. Trình tự triển khai

1. **Khảo sát.** Ghi rõ dữ liệu có sẵn và chưa có. Tạo fixture đã làm sạch hoặc fixture tự tạo cho Moodle chuẩn, gồm course nhiều section, File mở qua trang trung gian, Folder có thư mục con và link ngoài. Nếu có mẫu thật, dùng dữ liệu đã loại bỏ thông tin cá nhân và thông tin phiên.
2. **Làm MVP.** Chạy các nhánh scanner và popup song song sau khi chốt hợp đồng. Director xây luồng tải và nối tích hợp. Demo bằng Edge với một trang mô phỏng có ít nhất một PDF, một định dạng khác, một Folder và một mục lỗi.
3. **Kiểm tra trên Moodle thật.** Với tài khoản sinh viên do người dùng tự đăng nhập, lập danh sách đối chiếu từ một môn có nhiều kiểu tài liệu. So sánh kết quả quét, tên và nội dung tệp gốc, đường dẫn lưu và các mục còn thiếu. Thử một ca hết phiên. Chỉ yêu cầu người dùng mở Moodle hoặc cung cấp mẫu đã làm sạch khi cần xác minh thực tế.
4. **Mở rộng tệp đính kèm.** Thêm Page, Book và đề bài sau khi luồng MVP ổn định. Dùng fixture riêng và đối chiếu từng loại trên môn thật nếu có. Báo mức hỗ trợ của từng loại để người dùng biết mục nào cần mở thủ công.
5. **Bàn giao và chuẩn bị đăng.** Hướng dẫn cài từ `edge://extensions` bằng **Developer mode → Load unpacked**, chọn thư mục có `manifest.json`. Tạo bản ZIP chứa file chạy với `manifest.json` ở gốc. Nếu chuẩn bị hồ sơ store, soạn mô tả, ảnh chụp từ dữ liệu demo, giải thích quyền và hướng dẫn người duyệt thử trên demo. Nộp Microsoft Partner Center là bước riêng, cần tài khoản đã đăng ký và yêu cầu đăng rõ ràng từ người dùng.

## 7. Tiêu chí nghiệm thu

- Edge cài được extension từ thư mục nguồn. Quét và tải được PDF cùng tệp không phải PDF từ trang kiểm thử. Tiến độ và kết quả khớp file thực tế trong Downloads.
- Các bài kiểm thử bao phủ URL không có đuôi, link tương đối, trang trung gian, course nhiều section, folder lồng nhau, tệp trùng link và hai tệp trùng tên nhưng khác nội dung. Một lượt tải lại chỉ gồm các mục đã chọn để thử lại.
- Kiểm tra cả tải thất bại, chuyển hướng đăng nhập, tệp có tên không hợp lệ trên Windows và mục ngoài Moodle. Nội dung ngoài phạm vi hoặc không truy cập được hiển thị trạng thái rõ ràng.
- Đóng rồi mở lại popup trong khi tải. Kiểm tra trạng thái khôi phục, kết quả cuối cùng và tệp không bị ghi đè. Báo riêng trường hợp chưa kiểm chứng được việc khởi động lại service worker trên Edge.
- README ghi cách cài, cách dùng, phạm vi hiện hỗ trợ, quyền extension và cách kiểm thử. Báo chính xác lệnh, kết quả và môi trường đã chạy. Nếu chưa thử trên Moodle của trường, ghi **đã kiểm trên fixture/demo, chưa xác minh trên Moodle thật**. Kết quả quét đầy đủ cần danh sách đối chiếu trên môn thật.

## Tài liệu tham chiếu

- [Cài extension để kiểm thử trong Microsoft Edge](https://learn.microsoft.com/en-us/microsoft-edge/extensions/getting-started/extension-sideloading)
- [Đăng extension lên Microsoft Edge Add-ons](https://learn.microsoft.com/en-us/microsoft-edge/extensions/publish/publish-extension)
- [Các loại tài nguyên Moodle](https://docs.moodle.org/en/Resources)
- [Quyền activeTab](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab)
- [Downloads API](https://developer.chrome.com/docs/extensions/reference/api/downloads)
