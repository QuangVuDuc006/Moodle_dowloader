import http from "node:http";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const PDF_MAGIC = Buffer.from(
  "%PDF-1.4\n" +
  "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n" +
  "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n" +
  "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources <<>> >>\nendobj\n" +
  "xref\n0 4\n0000000000 65535 f \n0000000010 00000 n \n0000000060 00000 n \n0000000117 00000 n \n" +
  "trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n200\n%%EOF\n"
);

function createPdfBuffer(identifierText) {
  const customComment = Buffer.from(`% Custom Content: ${identifierText}\n`);
  return Buffer.concat([PDF_MAGIC, customComment]);
}

const DOCX_BYTES = Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x06, 0x00]),
  Buffer.from("MOCK_DOCX_FILE_BINARY_CONTENT"),
]);

const ZIP_BYTES = Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x0a, 0x00, 0x00, 0x00]),
  Buffer.from("MOCK_ZIP_ARCHIVE_BINARY_DATA"),
]);

function buildCourseMainHtml(origin) {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Khóa học: CS101 - Nhập môn Lập trình | Moodle</title>
</head>
<body id="page-course-view-topics" class="format-topics course-101">
  <div id="page">
    <header class="page-header">
      <div class="page-header-headings">
        <h1>CS101 - Nhập môn Lập trình</h1>
      </div>
    </header>

    <div class="course-content">
      <ul class="topics">
        <!-- Section 0: Thông tin chung -->
        <li id="section-0" class="section main clearfix" role="region" aria-label="Thông tin chung">
          <div class="content">
            <h3 class="sectionname"><span>Thông tin chung</span></h3>
            <div class="summary">
              <p>Chào mừng đến với môn học. Đề cương chi tiết:
                <a href="${origin}/pluginfile.php/101/course/summary/De-cuong-CS101.pdf">Đề cương chi tiết (PDF)</a>
              </p>
            </div>
            <ul class="section img-text">
              <!-- Label activity with inline DOCX -->
              <li class="activity label modtype_label" id="module-1">
                <div class="mod-indent-outer">
                  <div class="contentwithoutlink">
                    <p>Tài liệu bổ trợ: <a href="${origin}/pluginfile.php/101/mod_label/intro/Huong_dan_cai_dat.docx">Hướng dẫn cài đặt IDE</a></p>
                  </div>
                </div>
              </li>
              <!-- Invalid Windows Filename in link & disposition -->
              <li class="activity resource modtype_resource" id="module-invalid-name">
                <div class="activityinstance">
                  <a class="aalink" href="${origin}/pluginfile.php/101/mod_resource/content/99/Bao%3Acao*%3C2026%3E%3F.pdf">
                    <span class="instancename">Bao:cao*&lt;2026&gt;?.pdf<span class="accesshide"> File</span></span>
                  </a>
                </div>
              </li>
              <!-- Out of scope: Forum -->
              <li class="activity forum modtype_forum" id="module-2">
                <div class="activityinstance">
                  <a class="aalink" href="${origin}/mod/forum/view.php?id=2">
                    <span class="instancename">Diễn đàn thông báo chung<span class="accesshide"> Diễn đàn</span></span>
                  </a>
                </div>
              </li>
            </ul>
          </div>
        </li>

        <!-- Section 1: Tuần 1: Cú pháp cơ bản -->
        <li id="section-1" class="section main clearfix" role="region" aria-label="Tuần 1: Cú pháp cơ bản">
          <div class="content">
            <h3 class="sectionname"><span>Tuần 1: Cú pháp cơ bản</span></h3>
            <ul class="section img-text">
              <!-- Direct PDF -->
              <li class="activity resource modtype_resource" id="module-3">
                <div class="activityinstance">
                  <a class="aalink" href="${origin}/pluginfile.php/101/mod_resource/content/1/Bai_giang_Tuan_1.pdf">
                    <span class="instancename">Bài giảng Tuần 1 (Cú pháp cơ bản)<span class="accesshide"> File</span></span>
                  </a>
                </div>
              </li>
              <!-- Non-PDF TXT -->
              <li class="activity resource modtype_resource" id="module-readme">
                <div class="activityinstance">
                  <a class="aalink" href="${origin}/pluginfile.php/101/mod_resource/content/3/readme.txt">
                    <span class="instancename">Đọc kỹ trước khi học (TXT)<span class="accesshide"> File</span></span>
                  </a>
                </div>
              </li>
              <!-- Extensionless URL returning Content-Disposition -->
              <li class="activity resource modtype_resource" id="module-extless">
                <div class="activityinstance">
                  <a class="aalink" href="${origin}/pluginfile.php/101/mod_resource/content/4/source_code">
                    <span class="instancename">Mã nguồn mẫu tuần 1 (Không đuôi)<span class="accesshide"> File</span></span>
                  </a>
                </div>
              </li>
              <!-- Wrapper page resource -->
              <li class="activity resource modtype_resource" id="module-5">
                <div class="activityinstance">
                  <a class="aalink" href="${origin}/mod/resource/view.php?id=505">
                    <span class="instancename">Bài tập thực hành 1 (Xem qua trang)<span class="accesshide"> Tập tin</span></span>
                  </a>
                </div>
              </li>
              <!-- Same name file 1: slides.pdf with content A -->
              <li class="activity resource modtype_resource" id="module-slides-1">
                <div class="activityinstance">
                  <a class="aalink" href="${origin}/pluginfile.php/101/mod_resource/content/10/slides.pdf">
                    <span class="instancename">slides.pdf (Tuần 1 Phần 1)<span class="accesshide"> File</span></span>
                  </a>
                </div>
              </li>
              <!-- Locked Activity -->
              <li class="activity resource modtype_resource dimmed" id="module-locked">
                <div class="activityinstance">
                  <a class="aalink" href="${origin}/mod/resource/view.php?id=909">
                    <span class="instancename">Tài liệu ôn thi VIP (Bị khóa)<span class="accesshide"> File</span></span>
                  </a>
                </div>
                <div class="availabilityinfo isrestricted">Không khả dụng trừ khi: Đạt điểm điều kiện</div>
              </li>
              <!-- External URL -->
              <li class="activity url modtype_url" id="module-ext">
                <div class="activityinstance">
                  <a class="aalink" href="https://drive.google.com/file/d/external_12345/view">
                    <span class="instancename">Google Drive Giáo trình tham khảo<span class="accesshide"> URL</span></span>
                  </a>
                </div>
              </li>
              <!-- Out of scope: Quiz -->
              <li class="activity quiz modtype_quiz" id="module-6">
                <div class="activityinstance">
                  <a class="aalink" href="${origin}/mod/quiz/view.php?id=606">
                    <span class="instancename">Trắc nghiệm ôn tập tuần 1<span class="accesshide"> Bài trắc nghiệm</span></span>
                  </a>
                </div>
              </li>
            </ul>

            <!-- Navigation link to separate section 2 -->
            <div class="section-navigation">
              <a class="section-link" href="${origin}/course/view.php?id=101&section=2">Tuần 2: Cấu trúc dữ liệu &rarr;</a>
            </div>
          </div>
        </li>
      </ul>
    </div>
  </div>
</body>
</html>`;
}

function buildSection2Html(origin) {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Khóa học: CS101 - Nhập môn Lập trình | Section 2 | Moodle</title>
</head>
<body id="page-course-view-topics" class="format-topics course-101">
  <div id="page">
    <header class="page-header">
      <div class="page-header-headings">
        <h1>CS101 - Nhập môn Lập trình</h1>
      </div>
    </header>

    <div class="course-content">
      <ul class="topics">
        <!-- Section 2: Tuần 2: Cấu trúc dữ liệu -->
        <li id="section-2" class="section main clearfix" role="region" aria-label="Tuần 2: Cấu trúc dữ liệu">
          <div class="content">
            <h3 class="sectionname"><span>Tuần 2: Cấu trúc dữ liệu</span></h3>
            <ul class="section img-text">
              <!-- Duplicate link across sections (Bai_giang_Tuan_1.pdf reappearing here) -->
              <li class="activity resource modtype_resource" id="module-dup-link">
                <div class="activityinstance">
                  <a class="aalink" href="${origin}/pluginfile.php/101/mod_resource/content/1/Bai_giang_Tuan_1.pdf">
                    <span class="instancename">Xem lại: Bài giảng Tuần 1 (Link trùng)<span class="accesshide"> File</span></span>
                  </a>
                </div>
              </li>
              <!-- Same name file 2: slides.pdf with DIFFERENT content B -->
              <li class="activity resource modtype_resource" id="module-slides-2">
                <div class="activityinstance">
                  <a class="aalink" href="${origin}/pluginfile.php/101/mod_resource/content/20/slides.pdf">
                    <span class="instancename">slides.pdf (Tuần 2 Phần 2 - Khác nội dung)<span class="accesshide"> File</span></span>
                  </a>
                </div>
              </li>
              <!-- Folder with nested subfolders -->
              <li class="activity folder modtype_folder" id="module-folder">
                <div class="activityinstance">
                  <a class="aalink" href="${origin}/mod/folder/view.php?id=707">
                    <span class="instancename">Thư viện mã nguồn cấu trúc dữ liệu<span class="accesshide"> Folder</span></span>
                  </a>
                </div>
              </li>
              <!-- ZIP-only folder -->
              <li class="activity folder modtype_folder" id="module-folder-zip">
                <div class="activityinstance">
                  <a class="aalink" href="${origin}/mod/folder/view.php?id=303">
                    <span class="instancename">Tài liệu bổ sung (Chỉ có tải ZIP)<span class="accesshide"> Folder</span></span>
                  </a>
                </div>
              </li>
              <!-- HTTP 403 Forbidden File -->
              <li class="activity resource modtype_resource" id="module-403">
                <div class="activityinstance">
                  <a class="aalink" href="${origin}/pluginfile.php/101/mod_resource/content/403/secret.pdf">
                    <span class="instancename">Tài liệu mật phòng thi (HTTP 403)<span class="accesshide"> File</span></span>
                  </a>
                </div>
              </li>
              <!-- HTTP 404 Not Found File -->
              <li class="activity resource modtype_resource" id="module-404">
                <div class="activityinstance">
                  <a class="aalink" href="${origin}/pluginfile.php/101/mod_resource/content/404/missing.pdf">
                    <span class="instancename">Tài liệu đã bị xóa (HTTP 404)<span class="accesshide"> File</span></span>
                  </a>
                </div>
              </li>
              <!-- Login Redirect (Session Expired) File -->
              <li class="activity resource modtype_resource" id="module-999">
                <div class="activityinstance">
                  <a class="aalink" href="${origin}/pluginfile.php/101/mod_resource/content/999/expired.pdf">
                    <span class="instancename">Tài liệu yêu cầu relogin (Redirect Login)<span class="accesshide"> File</span></span>
                  </a>
                </div>
              </li>
              <!-- HTTP 200 HTML-instead-of-file -->
              <li class="activity resource modtype_resource" id="module-888">
                <div class="activityinstance">
                  <a class="aalink" href="${origin}/pluginfile.php/101/mod_resource/content/888/fake_pdf.pdf">
                    <span class="instancename">Tệp giả mạo trả HTML (HTML instead of file)<span class="accesshide"> File</span></span>
                  </a>
                </div>
              </li>
              <!-- Phase 2: Page -->
              <li class="activity page modtype_page" id="module-801">
                <div class="activityinstance">
                  <a class="aalink" href="${origin}/mod/page/view.php?id=801">
                    <span class="instancename">Trang tài liệu tham khảo nhanh (Page)<span class="accesshide"> Page</span></span>
                  </a>
                </div>
              </li>
              <!-- Phase 2: Book -->
              <li class="activity book modtype_book" id="module-808">
                <div class="activityinstance">
                  <a class="aalink" href="${origin}/mod/book/view.php?id=808">
                    <span class="instancename">Sách giáo trình C++ nhiều chương (Book)<span class="accesshide"> Book</span></span>
                  </a>
                </div>
              </li>
              <!-- Phase 2: Assignment -->
              <li class="activity assign modtype_assign" id="module-901">
                <div class="activityinstance">
                  <a class="aalink" href="${origin}/mod/assign/view.php?id=901">
                    <span class="instancename">Bài tập lớn 1 (Assignment)<span class="accesshide"> Assignment</span></span>
                  </a>
                </div>
              </li>
            </ul>
          </div>
        </li>
      </ul>
    </div>
  </div>
</body>
</html>`;
}

function buildFolder707Html(origin) {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Thư viện mã nguồn cấu trúc dữ liệu | Moodle</title>
</head>
<body id="page-mod-folder-view">
  <div id="page-content">
    <h2>Thư viện mã nguồn cấu trúc dữ liệu</h2>
    <div class="foldertree">
      <div class="fp-folder">
        <span class="fp-filename">ArrayLib</span>
        <div class="fp-content">
          <div class="fp-file">
            <a href="${origin}/pluginfile.php/101/mod_folder/content/1/array_ops.c">
              <span class="fp-filename">array_ops.c</span>
            </a>
          </div>
          <div class="fp-folder">
            <span class="fp-filename">Tests</span>
            <div class="fp-content">
              <div class="fp-file">
                <a href="${origin}/pluginfile.php/101/mod_folder/content/1/test_array.c">
                  <span class="fp-filename">test_array.c</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildFolder303Html(origin) {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Tài liệu bổ sung (ZIP Only) | Moodle</title>
</head>
<body id="page-mod-folder-view">
  <div id="page-content">
    <h2>Tài liệu bổ sung</h2>
    <p>Thư mục này không có danh sách tệp lẻ trực tiếp.</p>
    <div class="singlebutton">
      <a class="btn btn-secondary" href="${origin}/mod/folder/download_folder.php?id=303">
        Tải xuống thư mục (ZIP)
      </a>
    </div>
  </div>
</body>
</html>`;
}

function buildResource505Html(origin) {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Bài tập thực hành 1 (Xem qua trang) | Moodle</title>
</head>
<body id="page-mod-resource-view">
  <div id="page-content">
    <h2>Bài tập thực hành 1</h2>
    <div class="resourceworkaround">
      <p>Nếu tệp không tự động tải xuống, bấm vào đây:
        <a href="${origin}/pluginfile.php/101/mod_resource/content/5/Lab1_Instructions.pdf">Lab1_Instructions.pdf</a>
      </p>
    </div>
  </div>
</body>
</html>`;
}

function buildPage801Html(origin) {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Trang tài liệu tham khảo nhanh | Moodle</title>
</head>
<body id="page-mod-page-view">
  <div id="region-main">
    <div class="box generalbox">
      <h2>Trang tài liệu tham khảo nhanh</h2>
      <div class="no-overflow">
        <p>Sinh viên tải bảng tra cứu cú pháp:</p>
        <p>
          <a href="${origin}/pluginfile.php/101/mod_page/content/1/cheatsheet.pdf">
            Tóm tắt cú pháp C++ (Cheatsheet.pdf)
          </a>
        </p>
        <p>Tham khảo ngoài: <a href="https://external-docs.example.org/guide">Trang hướng dẫn bên ngoài</a></p>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildBook808Chapter1Html(origin) {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Sách giáo trình C++ - Chương 1: Cơ bản | Moodle</title>
</head>
<body id="page-mod-book-view">
  <div id="page-content">
    <div class="block_book_toc">
      <div class="title"><h2>Mục lục sách</h2></div>
      <div class="content">
        <ul>
          <li><strong>1. Giới thiệu cơ bản</strong></li>
          <li><a href="${origin}/mod/book/view.php?id=808&chapterid=2">2. Con trỏ và Bộ nhớ</a></li>
        </ul>
      </div>
    </div>
    <div id="region-main">
      <div class="book_content">
        <h3 class="book_chapter_title">Chương 1: Giới thiệu cơ bản</h3>
        <p>Nội dung chương 1...</p>
        <p>Tài liệu đính kèm chương 1:
          <a href="${origin}/pluginfile.php/101/mod_book/chapter/1/ch1_notes.docx">Ghi chú Chương 1 (DOCX)</a>
        </p>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildBook808Chapter2Html(origin) {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Sách giáo trình C++ - Chương 2: Con trỏ | Moodle</title>
</head>
<body id="page-mod-book-view">
  <div id="page-content">
    <div class="block_book_toc">
      <div class="title"><h2>Mục lục sách</h2></div>
      <div class="content">
        <ul>
          <li><a href="${origin}/mod/book/view.php?id=808&chapterid=1">1. Giới thiệu cơ bản</a></li>
          <li><strong>2. Con trỏ và Bộ nhớ</strong></li>
        </ul>
      </div>
    </div>
    <div id="region-main">
      <div class="book_content">
        <h3 class="book_chapter_title">Chương 2: Con trỏ và Bộ nhớ</h3>
        <p>Nội dung chương 2...</p>
        <p>Tài liệu đính kèm chương 2:
          <a href="${origin}/pluginfile.php/101/mod_book/chapter/2/ch2_algorithms.pdf">Thuật toán con trỏ (PDF)</a>
        </p>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildAssign901Html(origin) {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Bài tập lớn 1 | Moodle</title>
</head>
<body id="page-mod-assign-view">
  <div id="page-content">
    <!-- Prompt intro section -->
    <div id="intro" class="box generalbox boxaligncenter assignintro">
      <h2>Đề bài Bài tập lớn 1</h2>
      <p>Sinh viên tải đề bài dưới đây:</p>
      <p>
        <a href="${origin}/pluginfile.php/101/mod_assign/intro/Assignment1_Prompt.pdf">
          Assignment1_Prompt.pdf
        </a>
      </p>
    </div>

    <!-- Student submission area (MUST BE EXCLUDED!) -->
    <div class="submissionstatustable">
      <h3>Trạng thái bài nộp</h3>
      <div class="fileuploadsubmission">
        <p>Tệp đã nộp của bạn:</p>
        <a href="${origin}/pluginfile.php/101/assignsubmission_file/submission/1/student_solution.zip">
          student_solution.zip
        </a>
      </div>
    </div>

    <!-- Feedback area (MUST BE EXCLUDED!) -->
    <div class="feedback">
      <div class="assignfeedback_file">
        <p>Nhận xét của giảng viên:</p>
        <a href="${origin}/pluginfile.php/101/assignfeedback_file/feedback/1/graded_rubric.pdf">
          graded_rubric.pdf
        </a>
      </div>
    </div>
  </div>
</body>
</html>`;
}

function buildLoginHtml() {
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <title>Đăng nhập vào hệ thống | Moodle</title>
</head>
<body id="page-login-index" class="format-site">
  <div class="loginbox">
    <h2>Hết phiên đăng nhập - Vui lòng đăng nhập lại</h2>
    <form action="/login/index.php" method="post">
      <input type="text" name="username" placeholder="Tên đăng nhập" />
      <input type="password" name="password" placeholder="Mật khẩu" />
      <button type="submit">Đăng nhập</button>
    </form>
  </div>
</body>
</html>`;
}

export function createMockMoodleServer({ port = 0, host = "127.0.0.1" } = {}) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      // CORS headers for testing
      res.setHeader("Access-Control-Allow-Origin", "*");
      res.setHeader("Access-Control-Allow-Methods", "GET, HEAD, OPTIONS");
      res.setHeader("Access-Control-Allow-Headers", "*");

      if (req.method === "OPTIONS") {
        res.writeHead(204);
        res.end();
        return;
      }

      const reqUrl = new URL(req.url, `http://${req.headers.host || `${host}:${port}`}`);
      const pathname = reqUrl.pathname;
      const searchParams = reqUrl.searchParams;
      const origin = `http://${req.headers.host || `${host}:${port}`}`;

      // 1. Course main page
      if (pathname === "/course/view.php") {
        const id = searchParams.get("id");
        const section = searchParams.get("section");

        if (id === "101" && section === "2") {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(buildSection2Html(origin));
          return;
        }

        if (id === "101") {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(buildCourseMainHtml(origin));
          return;
        }

        res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
        res.end("<h1>404 Course Not Found</h1>");
        return;
      }

      // 2. Resource wrapper
      if (pathname === "/mod/resource/view.php") {
        const id = searchParams.get("id");
        if (id === "505") {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(buildResource505Html(origin));
          return;
        }
        if (id === "403") {
          res.writeHead(403, { "Content-Type": "text/html; charset=utf-8" });
          res.end("<h1>403 Forbidden Resource</h1>");
          return;
        }
        if (id === "404") {
          res.writeHead(404, { "Content-Type": "text/html; charset=utf-8" });
          res.end("<h1>404 Resource Not Found</h1>");
          return;
        }
        if (id === "999") {
          res.writeHead(302, { Location: `${origin}/login/index.php` });
          res.end();
          return;
        }
        res.writeHead(404);
        res.end();
        return;
      }

      // 3. Folder view
      if (pathname === "/mod/folder/view.php") {
        const id = searchParams.get("id");
        if (id === "707") {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(buildFolder707Html(origin));
          return;
        }
        if (id === "303") {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(buildFolder303Html(origin));
          return;
        }
        res.writeHead(404);
        res.end();
        return;
      }

      // 4. Folder ZIP download
      if (pathname === "/mod/folder/download_folder.php") {
        const id = searchParams.get("id");
        if (id === "303") {
          res.writeHead(200, {
            "Content-Type": "application/zip",
            "Content-Disposition": 'attachment; filename="Tai_lieu_bo_sung.zip"',
            "Content-Length": ZIP_BYTES.length,
          });
          res.end(ZIP_BYTES);
          return;
        }
        res.writeHead(404);
        res.end();
        return;
      }

      // 5. Phase 2: Page
      if (pathname === "/mod/page/view.php") {
        const id = searchParams.get("id");
        if (id === "801") {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(buildPage801Html(origin));
          return;
        }
        res.writeHead(404);
        res.end();
        return;
      }

      // 6. Phase 2: Book
      if (pathname === "/mod/book/view.php") {
        const id = searchParams.get("id");
        const chapterid = searchParams.get("chapterid");
        if (id === "808") {
          if (chapterid === "2") {
            res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
            res.end(buildBook808Chapter2Html(origin));
            return;
          }
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(buildBook808Chapter1Html(origin));
          return;
        }
        res.writeHead(404);
        res.end();
        return;
      }

      // 7. Phase 2: Assignment
      if (pathname === "/mod/assign/view.php") {
        const id = searchParams.get("id");
        if (id === "901") {
          res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
          res.end(buildAssign901Html(origin));
          return;
        }
        res.writeHead(404);
        res.end();
        return;
      }

      // 8. Login page
      if (pathname === "/login/index.php") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(buildLoginHtml());
        return;
      }

      // 9. Out of scope activities: Quiz, Forum
      if (pathname === "/mod/quiz/view.php") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end("<body id='page-mod-quiz-view'><h1>Trắc nghiệm ôn tập</h1></body>");
        return;
      }
      if (pathname === "/mod/forum/view.php") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end("<body id='page-mod-forum-view'><h1>Diễn đàn thông báo</h1></body>");
        return;
      }

      // 10. File downloads (pluginfile.php endpoints)
      // Decode URL components
      const decodedPath = decodeURIComponent(pathname);

      // 10a. Error test cases
      if (decodedPath.includes("/content/403/secret.pdf")) {
        res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("403 Forbidden: No access to secret exam");
        return;
      }
      if (decodedPath.includes("/content/404/missing.pdf")) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        res.end("404 Not Found");
        return;
      }
      if (decodedPath.includes("/content/999/expired.pdf")) {
        res.writeHead(302, { Location: `${origin}/login/index.php` });
        res.end();
        return;
      }
      if (decodedPath.includes("/content/888/fake_pdf.pdf")) {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end("<!DOCTYPE html><html><body><h1>Error Session or HTML document</h1></body></html>");
        return;
      }

      // 10b. Same-name files with DIFFERENT content
      // slides.pdf #1 (Section 1)
      if (decodedPath.includes("/content/10/slides.pdf")) {
        const buf = createPdfBuffer("SLIDES_SECTION_1_VERSION_ALPHA");
        res.writeHead(200, {
          "Content-Type": "application/pdf",
          "Content-Disposition": 'inline; filename="slides.pdf"',
          "Content-Length": buf.length,
        });
        res.end(buf);
        return;
      }
      // slides.pdf #2 (Section 2 - DIFFERENT)
      if (decodedPath.includes("/content/20/slides.pdf")) {
        const buf = createPdfBuffer("SLIDES_SECTION_2_VERSION_BETA_DIFFERENT");
        res.writeHead(200, {
          "Content-Type": "application/pdf",
          "Content-Disposition": 'inline; filename="slides.pdf"',
          "Content-Length": buf.length,
        });
        res.end(buf);
        return;
      }

      // 10c. Invalid Windows Filename
      if (decodedPath.includes("Bao:cao*<2026>?.pdf")) {
        const buf = createPdfBuffer("INVALID_WINDOWS_FILENAME_PDF_PAYLOAD");
        res.writeHead(200, {
          "Content-Type": "application/pdf",
          "Content-Disposition": 'attachment; filename="Bao:cao*<2026>?.pdf"',
          "Content-Length": buf.length,
        });
        res.end(buf);
        return;
      }

      // 10d. Extensionless URL returning Content-Disposition
      if (decodedPath.endsWith("/content/4/source_code")) {
        res.writeHead(200, {
          "Content-Type": "application/octet-stream",
          "Content-Disposition": 'attachment; filename="source_code.zip"',
          "Content-Length": ZIP_BYTES.length,
        });
        res.end(ZIP_BYTES);
        return;
      }

      // 10e. Section summary PDF
      if (decodedPath.includes("De-cuong-CS101.pdf")) {
        const buf = createPdfBuffer("DE_CUONG_CS101_SUMMARY");
        res.writeHead(200, {
          "Content-Type": "application/pdf",
          "Content-Disposition": 'inline; filename="De-cuong-CS101.pdf"',
          "Content-Length": buf.length,
        });
        res.end(buf);
        return;
      }

      // 10f. Non-PDF DOCX
      if (decodedPath.includes("Huong_dan_cai_dat.docx") || decodedPath.includes("ch1_notes.docx")) {
        res.writeHead(200, {
          "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
          "Content-Disposition": 'attachment; filename="document.docx"',
          "Content-Length": DOCX_BYTES.length,
        });
        res.end(DOCX_BYTES);
        return;
      }

      // 10g. Non-PDF TXT
      if (decodedPath.includes("readme.txt")) {
        const buf = Buffer.from("README TXT FILE: Guide for CS101\nLine 2 info.\n");
        res.writeHead(200, {
          "Content-Type": "text/plain; charset=utf-8",
          "Content-Disposition": 'attachment; filename="readme.txt"',
          "Content-Length": buf.length,
        });
        res.end(buf);
        return;
      }

      // 10h. Regular PDFs
      if (
        decodedPath.includes("Bai_giang_Tuan_1.pdf") ||
        decodedPath.includes("Lab1_Instructions.pdf") ||
        decodedPath.includes("cheatsheet.pdf") ||
        decodedPath.includes("ch2_algorithms.pdf") ||
        decodedPath.includes("Assignment1_Prompt.pdf")
      ) {
        const name = path.basename(decodedPath);
        const buf = createPdfBuffer(`PDF_PAYLOAD_FOR_${name}`);
        res.writeHead(200, {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="${name}"`,
          "Content-Length": buf.length,
        });
        res.end(buf);
        return;
      }

      // 10i. Nested folder files: array_ops.c & test_array.c
      if (decodedPath.includes("array_ops.c")) {
        const buf = Buffer.from("// array_ops.c\n#include <stdio.h>\nint sum(int a, int b) { return a + b; }\n");
        res.writeHead(200, {
          "Content-Type": "text/x-c; charset=utf-8",
          "Content-Disposition": 'attachment; filename="array_ops.c"',
          "Content-Length": buf.length,
        });
        res.end(buf);
        return;
      }
      if (decodedPath.includes("test_array.c")) {
        const buf = Buffer.from("// test_array.c\n#include <assert.h>\nvoid test() { assert(1); }\n");
        res.writeHead(200, {
          "Content-Type": "text/x-c; charset=utf-8",
          "Content-Disposition": 'attachment; filename="test_array.c"',
          "Content-Length": buf.length,
        });
        res.end(buf);
        return;
      }

      // Fallback
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("Not Found");
    });

    server.listen(port, host, () => {
      const address = server.address();
      const actualPort = typeof address === "object" ? address.port : port;
      const baseUrl = `http://${host}:${actualPort}`;
      resolve({
        server,
        port: actualPort,
        baseUrl,
        close: () => new Promise((resClose) => server.close(resClose)),
      });
    });

    server.on("error", reject);
  });
}

// CLI runner
if (process.argv[1]) {
  try {
    const scriptPath = path.resolve(fileURLToPath(import.meta.url));
    const execPath = path.resolve(process.argv[1]);
    if (scriptPath === execPath) {
      const cliPort = parseInt(process.argv[2] || "8080", 10);
      createMockMoodleServer({ port: cliPort }).then(({ baseUrl }) => {
        console.log(`Mock Moodle server running at ${baseUrl}/course/view.php?id=101`);
      });
    }
  } catch {}
}
