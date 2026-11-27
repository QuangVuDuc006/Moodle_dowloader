import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  CANDIDATE_KIND,
  CANDIDATE_STATUS,
  REASON_CODE,
} from "../extension/src/shared/contract.js";
import {
  parseHtml,
  findAll,
  select,
  textContent,
  decodeHtmlEntities,
} from "../extension/src/moodle/html-parser.js";
import {
  canonicalizeUrl,
  classifyMoodleUrl,
  extractCourseId,
  isLoginHtml,
  isLoginUrl,
  isMutatingOrUnsafeUrl,
  isSameOrigin,
  resolveUrl,
} from "../extension/src/moodle/url-utils.js";
import { scanCourse } from "../extension/src/moodle/scanner.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES_DIR = path.join(__dirname, "fixtures");

async function readFixture(name) {
  return fs.readFile(path.join(FIXTURES_DIR, name), "utf-8");
}

test("html-parser parses tags, attributes, entities, text and selectors cleanly", async () => {
  const html = `
    <div id="test-id" class="box main" data-info="123">
      <h1>Title &amp; Subtitle &#39;test&#39; &quot;quote&quot;</h1>
      <!-- Comment here -->
      <ul class="list">
        <li class="item active"><a href="/path/1">Link 1</a></li>
        <li class="item"><a href="/path/2">Link 2</a></li>
      </ul>
      <script>const x = "<script>";</script>
      <input type="text" name="user" value="admin" disabled />
    </div>
  `;

  const doc = parseHtml(html);
  assert.equal(doc.type, "root");

  const div = select(doc, "div.box.main");
  assert.equal(div.length, 1);
  assert.equal(div[0].attrs.id, "test-id");
  assert.equal(div[0].attrs["data-info"], "123");

  const h1 = select(doc, "h1");
  assert.equal(h1.length, 1);
  assert.equal(textContent(h1[0]), "Title & Subtitle 'test' \"quote\"");

  const links = select(doc, "ul.list li.item a");
  assert.equal(links.length, 2);
  assert.equal(links[0].attrs.href, "/path/1");

  // Verify entity decoder handles numeric and hex
  assert.equal(decodeHtmlEntities("&#65;&#66;&#x43;"), "ABC");
});

test("url-utils handles canonicalization, classification, course extraction, and login checks", async () => {
  assert.equal(
    canonicalizeUrl("https://moodle.example.edu/course/view.php?id=101&section=2#topic-3"),
    "https://moodle.example.edu/course/view.php?id=101&section=2"
  );

  assert.equal(
    resolveUrl("/pluginfile.php/1/doc.pdf", "https://moodle.example.edu/course/view.php?id=10"),
    "https://moodle.example.edu/pluginfile.php/1/doc.pdf"
  );
  assert.equal(resolveUrl("javascript:alert(1)", "https://example.com"), null);
  assert.equal(resolveUrl("data:text/html,abc", "https://example.com"), null);

  assert.equal(isSameOrigin("https://moodle.example.edu/a", "https://moodle.example.edu/b"), true);
  assert.equal(isSameOrigin("https://moodle.example.edu/a", "https://google.com/b"), false);

  assert.equal(isLoginUrl("https://moodle.example.edu/login/index.php"), true);
  assert.equal(isLoginUrl("https://moodle.example.edu/auth/cas/login"), true);
  assert.equal(isLoginUrl("https://moodle.example.edu/course/view.php?id=10"), false);

  const loginFixture = await readFixture("login-page.html");
  assert.equal(isLoginHtml(loginFixture), true);
  assert.equal(isLoginHtml("<html><body><h1>Hello</h1></body></html>"), false);

  assert.equal(isMutatingOrUnsafeUrl("https://moodle.example.edu/login/logout.php"), true);
  assert.equal(isMutatingOrUnsafeUrl("https://moodle.example.edu/course/view.php?id=10&sesskey=abc"), true);
  assert.equal(isMutatingOrUnsafeUrl("https://moodle.example.edu/course/view.php?id=10"), false);

  assert.equal(extractCourseId("https://moodle.example.edu/course/view.php?id=42"), "42");
  assert.equal(classifyMoodleUrl("https://moodle.example.edu/mod/resource/view.php?id=1"), "resource");
  assert.equal(classifyMoodleUrl("https://moodle.example.edu/mod/folder/view.php?id=2"), "folder");
  assert.equal(classifyMoodleUrl("https://moodle.example.edu/mod/quiz/view.php?id=3"), "out_of_scope");
  assert.equal(classifyMoodleUrl("https://moodle.example.edu/mod/forum/view.php?id=4"), "out_of_scope");
});

test("scanCourse rejects non-Moodle page with clean ScanResult and NOT_MOODLE_COURSE notice", async () => {
  const nonMoodleHtml = await readFixture("non-moodle.html");
  const result = await scanCourse({
    entryUrl: "https://en.wikipedia.org/wiki/Main_Page",
    entryHtml: nonMoodleHtml,
    entryTitle: "Wikipedia",
  });

  assert.ok(result.scanId);
  assert.equal(result.incomplete, false);
  assert.equal(result.candidates.length, 0);
  assert.equal(result.sectionNotices.length, 1);
  assert.equal(result.sectionNotices[0].reasonCode, REASON_CODE.NOT_MOODLE_COURSE);
});

test("scanCourse scans standard Moodle 3.x course with File direct, wrapper, extensionless, folder tree, inline files, locked, external, and dedup", async () => {
  const courseHtml = await readFixture("course-moodle3-standard.html");
  const wrapperHtml = await readFixture("resource-wrapper.html");

  const entryUrl = "https://moodle.example.edu/course/view.php?id=101";

  // Mock fetchPage for sub-resources
  const fetchedUrls = [];
  async function mockFetchPage(url) {
    fetchedUrls.push(url);
    if (url.includes("/mod/resource/view.php?id=505")) {
      return {
        status: 200,
        ok: true,
        finalUrl: url,
        contentType: "text/html; charset=utf-8",
        contentDisposition: "",
        isHtml: true,
        html: wrapperHtml,
      };
    }
    return {
      status: 404,
      ok: false,
      finalUrl: url,
      contentType: "",
      contentDisposition: "",
      isHtml: false,
      html: null,
    };
  }

  const result = await scanCourse({
    entryUrl,
    entryHtml: courseHtml,
    entryTitle: "CS101",
    fetchPage: mockFetchPage,
  });

  assert.equal(result.course.id, "101");
  assert.equal(result.course.title, "CS101 - Nhập môn Lập trình");
  assert.equal(result.course.origin, "https://moodle.example.edu");
  assert.equal(result.incomplete, false);

  const cands = result.candidates;
  assert.ok(cands.length >= 7, `Expected at least 7 candidates, got ${cands.length}`);

  // 1. Inline summary file (Section 0)
  const inlineSummary = cands.find((c) => c.downloadUrl?.includes("De-cuong-CS101.pdf") && c.sectionTitle === "Thông tin chung");
  assert.ok(inlineSummary, "Inline summary file found");
  assert.equal(inlineSummary.kind, CANDIDATE_KIND.INLINE_FILE);
  assert.equal(inlineSummary.status, CANDIDATE_STATUS.READY);

  // 2. Inline label file (Section 0)
  const inlineLabel = cands.find((c) => c.downloadUrl?.includes("Huong_dan_cai_dat.docx"));
  assert.ok(inlineLabel, "Inline label file found");
  assert.equal(inlineLabel.kind, CANDIDATE_KIND.INLINE_FILE);

  // 3. Direct PDF with extension & relative URL resolution (Section 1)
  const directPdf = cands.find((c) => c.downloadUrl === "https://moodle.example.edu/pluginfile.php/101/mod_resource/content/1/Bai_giang_Tuan_1.pdf");
  assert.ok(directPdf, "Direct PDF found");
  assert.equal(directPdf.status, CANDIDATE_STATUS.READY);
  assert.equal(directPdf.filename, "Bai_giang_Tuan_1.pdf");
  // Check duplicateCount increment from duplicate in Section 2 (module-10)
  assert.equal(directPdf.duplicateCount, 1, "Duplicate count was incremented");

  // 4. Extensionless URL (Section 1)
  const extless = cands.find((c) => c.downloadUrl?.includes("source_code"));
  assert.ok(extless, "Extensionless file found");
  assert.equal(extless.filename, "source_code");

  // 5. Wrapper page resolved (module-5)
  const wrapperCand = cands.find((c) => c.downloadUrl?.includes("Lab1_Instructions.pdf"));
  assert.ok(wrapperCand, "Resource wrapper resolved download link");
  assert.equal(wrapperCand.filename, "Lab1_Instructions.pdf");

  // 6. Inline folder tree (Section 2, module-7)
  const folderHeader = cands.find((c) => c.downloadUrl?.includes("header.h"));
  assert.ok(folderHeader, "Folder file header.h found");
  assert.equal(folderHeader.kind, CANDIDATE_KIND.FOLDER_FILE);
  assert.deepEqual(folderHeader.subfolderPath, ["Include"]);

  const folderHelper = cands.find((c) => c.downloadUrl?.includes("helper.cpp"));
  assert.ok(folderHelper, "Nested folder file helper.cpp found");
  assert.deepEqual(folderHelper.subfolderPath, ["Include", "Utils"]);

  // 7. External URL (Section 2, module-8)
  const extUrl = cands.find((c) => c.sourceUrl?.includes("cppreference.com"));
  assert.ok(extUrl, "External URL candidate found");
  assert.equal(extUrl.kind, CANDIDATE_KIND.EXTERNAL_URL);
  assert.equal(extUrl.status, CANDIDATE_STATUS.EXTERNAL);
  assert.equal(extUrl.reasonCode, REASON_CODE.EXTERNAL_LINK);

  // 8. Locked item (Section 2, module-9)
  const lockedCand = cands.find((c) => c.sourceUrl?.includes("id=909"));
  assert.ok(lockedCand, "Locked candidate found");
  assert.equal(lockedCand.status, CANDIDATE_STATUS.LOCKED);
  assert.equal(lockedCand.reasonCode, REASON_CODE.LOCKED_ACTIVITY);

  // 9. Out of scope items (Quiz module-6, Forum module-2) MUST be ignored
  const quizCand = cands.find((c) => c.sourceUrl?.includes("mod/quiz"));
  const forumCand = cands.find((c) => c.sourceUrl?.includes("mod/forum"));
  assert.equal(quizCand, undefined, "Quiz was strictly excluded");
  assert.equal(forumCand, undefined, "Forum was strictly excluded");

  // 10. Same filename, DIFFERENT content URL preserved (module-11)
  const diffUrlSameName = cands.find((c) => c.downloadUrl?.includes("content/99/De-cuong-CS101.pdf"));
  assert.ok(diffUrlSameName, "Different URL with same filename preserved");
});

test("scanCourse handles Moodle 4.x separate section pages and folder subpage", async () => {
  const section1Html = await readFixture("course-moodle4-section-page.html");
  const section2Html = await readFixture("course-moodle4-section2.html");
  const folderHtml = await readFixture("folder-view.html");

  const entryUrl = "https://moodle.example.edu/course/view.php?id=42&section=1";

  async function mockFetch(url) {
    if (url.includes("section=2")) {
      return {
        status: 200,
        ok: true,
        finalUrl: url,
        contentType: "text/html",
        contentDisposition: "",
        isHtml: true,
        html: section2Html,
      };
    }
    if (url.includes("/mod/folder/view.php?id=402")) {
      return {
        status: 200,
        ok: true,
        finalUrl: url,
        contentType: "text/html",
        contentDisposition: "",
        isHtml: true,
        html: folderHtml,
      };
    }
    return { status: 404, ok: false, finalUrl: url, isHtml: false, html: null };
  }

  const result = await scanCourse({
    entryUrl,
    entryHtml: section1Html,
    fetchPage: mockFetch,
  });

  assert.equal(result.course.id, "42");
  assert.equal(result.incomplete, false);

  const fileSec1 = result.candidates.find((c) => c.downloadUrl?.includes("arrays.pdf"));
  assert.ok(fileSec1, "Section 1 file found");

  const fileSec2 = result.candidates.find((c) => c.downloadUrl?.includes("stacks_queues.pdf"));
  assert.ok(fileSec2, "Crawled Section 2 and found file");

  const folderFile1 = result.candidates.find((c) => c.downloadUrl?.includes("array_ops.c"));
  assert.ok(folderFile1, "Subpage folder file array_ops.c found");
  assert.deepEqual(folderFile1.subfolderPath, ["ArrayLib"]);

  const folderFile2 = result.candidates.find((c) => c.downloadUrl?.includes("test_array.c"));
  assert.ok(folderFile2, "Subpage nested folder file test_array.c found");
  assert.deepEqual(folderFile2.subfolderPath, ["ArrayLib", "Tests"]);
});

test("scanCourse handles ZIP-only folders: GET direct vs POST manual form", async () => {
  const zipGetHtml = await readFixture("folder-zip-get.html");
  const zipPostHtml = await readFixture("folder-zip-post.html");

  // Test GET ZIP folder
  const dummyCourseGet = `
    <body id="page-course-view-topics" class="course-1">
      <div class="course-content">
        <li class="activity folder modtype_folder">
          <a class="aalink" href="https://moodle.example.edu/mod/folder/view.php?id=303">
            <span class="instancename">GET Folder</span>
          </a>
        </li>
      </div>
    </body>
  `;

  const resGet = await scanCourse({
    entryUrl: "https://moodle.example.edu/course/view.php?id=1",
    entryHtml: dummyCourseGet,
    fetchPage: async () => ({
      status: 200,
      ok: true,
      finalUrl: "https://moodle.example.edu/mod/folder/view.php?id=303",
      isHtml: true,
      html: zipGetHtml,
    }),
  });

  const zipCand = resGet.candidates.find((c) => c.kind === CANDIDATE_KIND.FOLDER_ZIP);
  assert.ok(zipCand, "GET folder recognized as FOLDER_ZIP");
  assert.equal(zipCand.status, CANDIDATE_STATUS.READY);
  assert.equal(zipCand.reasonCode, REASON_CODE.OK);
  assert.equal(zipCand.downloadUrl, "https://moodle.example.edu/mod/folder/download_folder.php?id=303");

  // Test POST ZIP folder
  const dummyCoursePost = `
    <body id="page-course-view-topics" class="course-2">
      <div class="course-content">
        <li class="activity folder modtype_folder">
          <a class="aalink" href="https://moodle.example.edu/mod/folder/view.php?id=404">
            <span class="instancename">POST Folder</span>
          </a>
        </li>
      </div>
    </body>
  `;

  const resPost = await scanCourse({
    entryUrl: "https://moodle.example.edu/course/view.php?id=2",
    entryHtml: dummyCoursePost,
    fetchPage: async () => ({
      status: 200,
      ok: true,
      finalUrl: "https://moodle.example.edu/mod/folder/view.php?id=404",
      isHtml: true,
      html: zipPostHtml,
    }),
  });

  const postCand = resPost.candidates.find((c) => c.kind === CANDIDATE_KIND.MANUAL);
  assert.ok(postCand, "POST folder recognized as MANUAL");
  assert.equal(postCand.status, CANDIDATE_STATUS.MANUAL);
  assert.equal(postCand.reasonCode, REASON_CODE.UNSUPPORTED_FLOW);
});

test("scanCourse reports SectionNotices and marks incomplete on 403, 404, session expiry, and maxPages limit", async () => {
  const dummyCourse = `
    <body id="page-course-view-topics" class="course-5">
      <div class="course-content">
        <section id="sec-1">
          <a href="https://moodle.example.edu/course/view.php?id=5&section=2">Section 2 (403)</a>
          <a href="https://moodle.example.edu/course/view.php?id=5&section=3">Section 3 (404)</a>
          <a href="https://moodle.example.edu/course/view.php?id=5&section=4">Section 4 (Expired)</a>
        </section>
      </div>
    </body>
  `;

  const loginHtml = await readFixture("login-page.html");

  async function mockErrorFetch(url) {
    if (url.includes("section=2")) {
      return { status: 403, ok: false, finalUrl: url, isHtml: false, html: null };
    }
    if (url.includes("section=3")) {
      return { status: 404, ok: false, finalUrl: url, isHtml: false, html: null };
    }
    if (url.includes("section=4")) {
      return {
        status: 200,
        ok: true,
        finalUrl: "https://moodle.example.edu/login/index.php",
        isHtml: true,
        html: loginHtml,
      };
    }
    return { status: 500, ok: false, finalUrl: url, isHtml: false, html: null };
  }

  const result = await scanCourse({
    entryUrl: "https://moodle.example.edu/course/view.php?id=5",
    entryHtml: dummyCourse,
    fetchPage: mockErrorFetch,
  });

  assert.equal(result.incomplete, true);
  const codes = result.sectionNotices.map((n) => n.reasonCode);
  assert.ok(codes.includes(REASON_CODE.FORBIDDEN));
  assert.ok(codes.includes(REASON_CODE.NOT_FOUND));
  assert.ok(codes.includes(REASON_CODE.SESSION_EXPIRED));

  // Test maxPages cap
  const multiSectionCourse = `
    <body id="page-course-view-topics" class="course-6">
      <div class="course-content">
        <a href="https://moodle.example.edu/course/view.php?id=6&section=1">S1</a>
        <a href="https://moodle.example.edu/course/view.php?id=6&section=2">S2</a>
        <a href="https://moodle.example.edu/course/view.php?id=6&section=3">S3</a>
      </div>
    </body>
  `;

  let callCount = 0;
  const maxPageRes = await scanCourse({
    entryUrl: "https://moodle.example.edu/course/view.php?id=6",
    entryHtml: multiSectionCourse,
    options: { maxPages: 2 }, // entry counts as 1, so only 1 more page allowed
    fetchPage: async (url) => {
      callCount += 1;
      return {
        status: 200,
        ok: true,
        finalUrl: url,
        isHtml: true,
        html: `<body id="page-course-view-topics" class="course-6"><h3>S</h3></body>`,
      };
    },
  });

  assert.equal(callCount, 1, "Stopped after reaching maxPages");
  assert.equal(maxPageRes.incomplete, true);
  assert.ok(maxPageRes.sectionNotices.some((n) => n.reasonCode === REASON_CODE.SCAN_LIMIT_REACHED));
});

test("scanCourse handles Phase 2 Page, Book multi-chapter TOC, and Assignment prompt attachments", async () => {
  const pageHtml = await fs.readFile(path.join(FIXTURES_DIR, "phase2", "page.html"), "utf-8");
  const book1Html = await fs.readFile(path.join(FIXTURES_DIR, "phase2", "book-ch1.html"), "utf-8");
  const book2Html = await fs.readFile(path.join(FIXTURES_DIR, "phase2", "book-ch2.html"), "utf-8");
  const assignHtml = await fs.readFile(path.join(FIXTURES_DIR, "phase2", "assign.html"), "utf-8");

  const coursePhase2Html = `
    <body id="page-course-view-topics" class="course-42">
      <div class="course-content">
        <li class="section main">
          <ul class="section img-text">
            <!-- Page -->
            <li class="activity page modtype_page" id="act-page">
              <a class="aalink" href="https://moodle.example.edu/mod/page/view.php?id=701">
                <span class="instancename">Trang tham khảo<span class="accesshide"> Trang</span></span>
              </a>
            </li>
            <!-- Book -->
            <li class="activity book modtype_book" id="act-book">
              <a class="aalink" href="https://moodle.example.edu/mod/book/view.php?id=808">
                <span class="instancename">Sách giáo trình C++<span class="accesshide"> Sách</span></span>
              </a>
            </li>
            <!-- Assignment -->
            <li class="activity assign modtype_assign" id="act-assign">
              <a class="aalink" href="https://moodle.example.edu/mod/assign/view.php?id=909">
                <span class="instancename">Bài tập lớn 1<span class="accesshide"> Bài tập</span></span>
              </a>
            </li>
          </ul>
        </li>
      </div>
    </body>
  `;

  async function mockPhase2Fetch(url) {
    if (url.includes("/mod/page/view.php?id=701")) {
      return { status: 200, ok: true, finalUrl: url, isHtml: true, html: pageHtml };
    }
    if (url.includes("/mod/book/view.php?id=808&chapterid=2")) {
      return { status: 200, ok: true, finalUrl: url, isHtml: true, html: book2Html };
    }
    if (url.includes("/mod/book/view.php?id=808")) {
      return { status: 200, ok: true, finalUrl: url, isHtml: true, html: book1Html };
    }
    if (url.includes("/mod/assign/view.php?id=909")) {
      return { status: 200, ok: true, finalUrl: url, isHtml: true, html: assignHtml };
    }
    return { status: 404, ok: false, finalUrl: url, isHtml: false, html: null };
  }

  const result = await scanCourse({
    entryUrl: "https://moodle.example.edu/course/view.php?id=42",
    entryHtml: coursePhase2Html,
    fetchPage: mockPhase2Fetch,
    options: { includePhase2: true },
  });

  const cands = result.candidates;

  // 1. Page attachment
  const pageFile = cands.find((c) => c.downloadUrl?.includes("cheatsheet.pdf"));
  assert.ok(pageFile, "Page attachment cheatsheet.pdf found");
  assert.equal(pageFile.kind, CANDIDATE_KIND.PAGE_ATTACHMENT);
  assert.equal(pageFile.status, CANDIDATE_STATUS.READY);

  // 2. Page external link
  const pageExt = cands.find((c) => c.sourceUrl?.includes("external-docs.example.org"));
  assert.ok(pageExt, "Page external link found");
  assert.equal(pageExt.kind, CANDIDATE_KIND.EXTERNAL_URL);
  assert.equal(pageExt.status, CANDIDATE_STATUS.EXTERNAL);

  // 3. Book Chapter 1 attachment with subfolderPath
  const bookCh1 = cands.find((c) => c.downloadUrl?.includes("ch1_notes.docx"));
  assert.ok(bookCh1, "Book chapter 1 attachment found");
  assert.equal(bookCh1.kind, CANDIDATE_KIND.BOOK_ATTACHMENT);
  assert.deepEqual(bookCh1.subfolderPath, ["Sách giáo trình C++", "Chương 1: Giới thiệu cơ bản"]);

  // 4. Book Chapter 2 attachment with subfolderPath
  const bookCh2 = cands.find((c) => c.downloadUrl?.includes("ch2_exercises.pdf"));
  assert.ok(bookCh2, "Book chapter 2 attachment found via TOC traversal");
  assert.equal(bookCh2.kind, CANDIDATE_KIND.BOOK_ATTACHMENT);
  assert.deepEqual(bookCh2.subfolderPath, ["Sách giáo trình C++", "Chương 2: Con trỏ và Bộ nhớ"]);

  // 5. Assignment prompt attachment
  const assignPrompt = cands.find((c) => c.downloadUrl?.includes("Assignment1_Prompt.pdf"));
  assert.ok(assignPrompt, "Assignment prompt attachment found");
  assert.equal(assignPrompt.kind, CANDIDATE_KIND.ASSIGN_ATTACHMENT);
  assert.equal(assignPrompt.status, CANDIDATE_STATUS.READY);

  // 6. Student submission and feedback files MUST BE STRICTLY EXCLUDED!
  const studentFile = cands.find((c) => c.downloadUrl?.includes("student_solution.zip") || c.sourceUrl?.includes("student_solution.zip"));
  assert.equal(studentFile, undefined, "Student submission strictly excluded");

  const feedbackFile = cands.find((c) => c.downloadUrl?.includes("graded_rubric.pdf") || c.sourceUrl?.includes("graded_rubric.pdf"));
  assert.equal(feedbackFile, undefined, "Teacher feedback strictly excluded");

  // 7. Test includePhase2: false disables Page, Book, and Assignment
  const resNoPhase2 = await scanCourse({
    entryUrl: "https://moodle.example.edu/course/view.php?id=42",
    entryHtml: coursePhase2Html,
    fetchPage: mockPhase2Fetch,
    options: { includePhase2: false },
  });

  assert.equal(resNoPhase2.candidates.length, 0, "No candidates when includePhase2 is false");
});

test("scanCourse guards against cross-origin redirect on resource wrapper", async () => {
  const dummyCourse = `
    <body id="page-course-view-topics" class="course-7">
      <div class="course-content">
        <li class="activity resource modtype_resource">
          <a class="aalink" href="https://moodle.example.edu/mod/resource/view.php?id=701">
            <span class="instancename">External redirect resource</span>
          </a>
        </li>
        <li class="activity resource modtype_resource">
          <a class="aalink" href="https://moodle.example.edu/mod/resource/view.php?id=702">
            <span class="instancename">External login redirect</span>
          </a>
        </li>
      </div>
    </body>
  `;

  const res = await scanCourse({
    entryUrl: "https://moodle.example.edu/course/view.php?id=7",
    entryHtml: dummyCourse,
    fetchPage: async (url) => {
      if (url.includes("id=701")) {
        return {
          status: 200,
          ok: true,
          finalUrl: "https://external.malicious.org/download.pdf",
          contentType: "application/pdf",
          contentDisposition: "",
          isHtml: false,
          html: null,
        };
      }
      if (url.includes("id=702")) {
        return {
          status: 200,
          ok: true,
          finalUrl: "https://auth.external-sso.edu/login/index.php",
          contentType: "text/html",
          contentDisposition: "",
          isHtml: true,
          html: "<html><body>Login</body></html>",
        };
      }
      return { status: 404, ok: false, finalUrl: url, isHtml: false, html: null };
    },
  });

  const cand1 = res.candidates.find((c) => c.title === "External redirect resource");
  assert.ok(cand1);
  assert.equal(cand1.status, CANDIDATE_STATUS.EXTERNAL);
  assert.equal(cand1.kind, CANDIDATE_KIND.EXTERNAL_URL);
  assert.equal(cand1.reasonCode, REASON_CODE.EXTERNAL_LINK);
  assert.equal(cand1.downloadUrl, null);
  assert.equal(cand1.sourceUrl, "https://external.malicious.org/download.pdf");

  const cand2 = res.candidates.find((c) => c.title === "External login redirect");
  assert.ok(cand2);
  assert.equal(cand2.status, CANDIDATE_STATUS.ERROR);
  assert.equal(cand2.reasonCode, REASON_CODE.SESSION_EXPIRED);
});

test("scanCourse propagates Phase 2 errors to sectionNotices and marks scan incomplete", async () => {
  const dummyCourse = `
    <body id="page-course-view-topics" class="course-8">
      <div class="course-content">
        <li class="section main" aria-label="Phase 2 Section">
          <ul class="section img-text">
            <li class="activity page modtype_page">
              <a class="aalink" href="https://moodle.example.edu/mod/page/view.php?id=801">
                <span class="instancename">Forbidden Page</span>
              </a>
            </li>
            <li class="activity assign modtype_assign">
              <a class="aalink" href="https://moodle.example.edu/mod/assign/view.php?id=802">
                <span class="instancename">Network Error Assignment</span>
              </a>
            </li>
          </ul>
        </li>
      </div>
    </body>
  `;

  const res = await scanCourse({
    entryUrl: "https://moodle.example.edu/course/view.php?id=8",
    entryHtml: dummyCourse,
    fetchPage: async (url) => {
      if (url.includes("id=801")) {
        return { status: 403, ok: false, finalUrl: url, isHtml: false, html: null };
      }
      if (url.includes("id=802")) {
        return { status: 0, ok: false, finalUrl: url, isHtml: false, html: null, networkError: "Connection reset" };
      }
      return { status: 404, ok: false, finalUrl: url, isHtml: false, html: null };
    },
  });

  assert.equal(res.incomplete, true);
  const noticeCodes = res.sectionNotices.map((n) => n.reasonCode);
  assert.ok(noticeCodes.includes(REASON_CODE.FORBIDDEN));
  assert.ok(noticeCodes.includes(REASON_CODE.NETWORK_ERROR));
});
