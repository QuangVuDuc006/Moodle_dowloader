import test from "node:test";
import assert from "node:assert/strict";

import {
  CANDIDATE_KIND,
  CANDIDATE_STATUS,
  DOWNLOAD_ITEM_STATUS,
  REASON_CODE,
} from "../extension/src/shared/contract.js";

import {
  PopupModel,
  getFileTypeBadge,
  getSafeCandidateUrl,
  groupCandidatesBySection,
  isNonMoodleScan,
} from "../extension/src/popup/popup-model.js";

function makeSampleCandidates() {
  return [
    {
      key: "c1",
      kind: CANDIDATE_KIND.FILE,
      status: CANDIDATE_STATUS.READY,
      reasonCode: REASON_CODE.OK,
      title: "Chương 1 - Giới thiệu",
      filename: "chuong_1.pdf",
      sectionTitle: "Tuần 1",
      subfolderPath: [],
      sourceUrl: "https://moodle.edu/mod/resource/view.php?id=1",
      downloadUrl: "https://moodle.edu/pluginfile.php/1/chuong_1.pdf",
      duplicateCount: 0,
    },
    {
      key: "c2",
      kind: CANDIDATE_KIND.EXTERNAL_URL,
      status: CANDIDATE_STATUS.EXTERNAL,
      reasonCode: REASON_CODE.EXTERNAL_LINK,
      title: "Tài liệu Google Drive",
      filename: "",
      sectionTitle: "Tuần 1",
      subfolderPath: [],
      sourceUrl: "https://drive.google.com/file/d/xyz",
      downloadUrl: null,
      duplicateCount: 0,
    },
    {
      key: "c3",
      kind: CANDIDATE_KIND.FILE,
      status: CANDIDATE_STATUS.READY,
      reasonCode: REASON_CODE.OK,
      title: "Bài tập 2",
      filename: "baitap2.docx",
      sectionTitle: "Tuần 2",
      subfolderPath: ["Lab"],
      sourceUrl: "https://moodle.edu/mod/resource/view.php?id=2",
      downloadUrl: "https://moodle.edu/pluginfile.php/2/baitap2.docx",
      duplicateCount: 1,
    },
    {
      key: "c4",
      kind: CANDIDATE_KIND.MANUAL,
      status: CANDIDATE_STATUS.LOCKED,
      reasonCode: REASON_CODE.LOCKED_ACTIVITY,
      title: "Đề thi giữa kỳ (bị khóa)",
      filename: "dethi.pdf",
      sectionTitle: "Tuần 2",
      subfolderPath: [],
      sourceUrl: "https://moodle.edu/mod/quiz/view.php?id=99",
      downloadUrl: null,
      duplicateCount: 0,
    },
  ];
}

test("groupCandidatesBySection preserves section order and separates ready vs other items", () => {
  const candidates = makeSampleCandidates();
  const grouped = groupCandidatesBySection(candidates);

  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].sectionTitle, "Tuần 1");
  assert.equal(grouped[0].readyItems.length, 1);
  assert.equal(grouped[0].readyItems[0].key, "c1");
  assert.equal(grouped[0].otherItems.length, 1);
  assert.equal(grouped[0].otherItems[0].key, "c2");

  assert.equal(grouped[1].sectionTitle, "Tuần 2");
  assert.equal(grouped[1].readyItems.length, 1);
  assert.equal(grouped[1].readyItems[0].key, "c3");
  assert.equal(grouped[1].otherItems.length, 1);
  assert.equal(grouped[1].otherItems[0].key, "c4");
});

test("getFileTypeBadge and safe URL helper correctly identify types and reject unsafe protocols", () => {
  assert.equal(getFileTypeBadge("document.pdf"), "PDF");
  assert.equal(getFileTypeBadge("slides.PPTX"), "PPTX");
  assert.equal(getFileTypeBadge("archive.zip"), "ZIP");
  assert.equal(getFileTypeBadge("no_ext", CANDIDATE_KIND.FOLDER_ZIP), "ZIP");
  assert.equal(getFileTypeBadge("page", CANDIDATE_KIND.PAGE_ATTACHMENT), "PAGE");
  assert.equal(getFileTypeBadge("", CANDIDATE_KIND.EXTERNAL_URL), "LINK");

  // Safe HTTP/HTTPS
  assert.equal(
    getSafeCandidateUrl({ sourceUrl: "https://moodle.edu/file.pdf" }),
    "https://moodle.edu/file.pdf"
  );
  assert.equal(
    getSafeCandidateUrl({ downloadUrl: "http://example.org/doc.pdf" }),
    "http://example.org/doc.pdf"
  );

  // Rejection of unsafe protocols
  assert.equal(getSafeCandidateUrl({ sourceUrl: "javascript:alert(1)" }), null);
  assert.equal(getSafeCandidateUrl({ sourceUrl: "data:text/html,<script>alert(1)</script>" }), null);
  assert.equal(getSafeCandidateUrl({ sourceUrl: "file:///etc/passwd" }), null);
  assert.equal(getSafeCandidateUrl({}), null);
});

test("PopupModel handles selection: toggleAllReady, toggleReadyKey, getSelectedReadyKeys", () => {
  const model = new PopupModel();
  const candidates = makeSampleCandidates();

  model.setScan({
    scanId: "s1",
    course: { title: "Cấu trúc dữ liệu", url: "https://moodle.edu/course/view.php?id=10" },
    candidates,
  });

  // Initially all ready keys (c1, c3) are selected
  assert.deepEqual(model.getSelectedReadyKeys().sort(), ["c1", "c3"]);
  const view1 = model.getScanView();
  assert.equal(view1.selectedReadyCount, 2);
  assert.equal(view1.allReadySelected, true);
  assert.equal(view1.someReadySelected, false);

  // Toggle c1 off
  model.toggleReadyKey("c1", false);
  assert.deepEqual(model.getSelectedReadyKeys(), ["c3"]);
  const view2 = model.getScanView();
  assert.equal(view2.selectedReadyCount, 1);
  assert.equal(view2.allReadySelected, false);
  assert.equal(view2.someReadySelected, true);

  // Deselect all
  model.toggleAllReady(false);
  assert.deepEqual(model.getSelectedReadyKeys(), []);
  const view3 = model.getScanView();
  assert.equal(view3.selectedReadyCount, 0);
  assert.equal(view3.allReadySelected, false);

  // Select all again
  model.toggleAllReady(true);
  assert.deepEqual(model.getSelectedReadyKeys().sort(), ["c1", "c3"]);
});

test("PopupModel handles ScanResult states: idle, scanning, non-Moodle, empty, incomplete notices", () => {
  const model = new PopupModel();

  // 1. Idle state
  assert.equal(model.getScanView().state, "idle");

  // 2. Scanning state
  model.setScanning(true);
  assert.equal(model.getScanView().state, "scanning");
  model.setScanning(false);

  // 3. Scan error state
  model.setScanError("Lỗi kết nối mạng");
  assert.equal(model.getScanView().state, "error");
  assert.equal(model.getScanView().error, "Lỗi kết nối mạng");

  // 4. Non-Moodle state via reasonCode
  model.setScan({
    scanId: "s_bad",
    reasonCode: REASON_CODE.NOT_MOODLE_COURSE,
    candidates: [],
  });
  assert.equal(model.getScanView().state, "non_moodle");
  assert.match(model.getScanView().message, /không phải trang môn học Moodle/);

  // 5. Non-Moodle state via sectionNotices
  model.setScan({
    scanId: "s_bad2",
    incomplete: false,
    sectionNotices: [
      {
        sectionTitle: "Trang hiện tại",
        reasonCode: REASON_CODE.UNSUPPORTED_PAGE,
        message: "Không thể quét trang trình duyệt này",
      },
    ],
    candidates: [],
  });
  assert.equal(model.getScanView().state, "non_moodle");
  assert.equal(model.getScanView().message, "Không thể quét trang trình duyệt này");

  // 6. Empty scan results
  model.setScan({
    scanId: "s_empty",
    course: { title: "Môn trống" },
    candidates: [],
  });
  assert.equal(model.getScanView().state, "empty");
  assert.match(model.getScanView().message, /Không tìm thấy tài liệu/);

  // 7. Incomplete scan with section warnings
  model.setScan({
    scanId: "s_partial",
    incomplete: true,
    sectionNotices: [
      {
        sectionTitle: "Tuần 5",
        reasonCode: REASON_CODE.SESSION_EXPIRED,
        message: "Phiên đăng nhập hết hạn",
      },
    ],
    course: { title: "Hệ điều hành" },
    candidates: makeSampleCandidates(),
  });
  const partialView = model.getScanView();
  assert.equal(partialView.state, "ready");
  assert.equal(partialView.isIncomplete, true);
  assert.equal(partialView.sectionNotices.length, 1);
  assert.equal(partialView.sectionNotices[0].reasonCode, REASON_CODE.SESSION_EXPIRED);
});

test("PopupModel handles DownloadJob state restoration on reopen and selective failed retry", () => {
  const model = new PopupModel();

  const sampleJob = {
    jobId: "job_12345",
    course: {
      id: "42",
      title: "CS101: Nhập môn lập trình",
      origin: "https://moodle.edu",
    },
    status: "completed_with_errors",
    counts: {
      total: 3,
      queued: 0,
      downloading: 0,
      completed: 2,
      failed: 1,
    },
    items: [
      {
        key: "f1",
        title: "Slide 1",
        status: DOWNLOAD_ITEM_STATUS.COMPLETED,
        finalFilename: "CS101/Slide 1.pdf",
      },
      {
        key: "f2",
        title: "Slide 2",
        status: DOWNLOAD_ITEM_STATUS.FAILED,
        reasonCode: REASON_CODE.HTML_INSTEAD_OF_FILE,
        errorText: "Máy chủ trả về HTML",
        plannedPath: "CS101/Slide 2.pdf",
      },
      {
        key: "f3",
        title: "Slide 3",
        status: DOWNLOAD_ITEM_STATUS.COMPLETED,
        finalFilename: "CS101/Slide 3.pdf",
      },
    ],
  };

  model.setJob(sampleJob);
  const jobView = model.getJobView();

  assert.ok(jobView);
  assert.equal(jobView.jobId, "job_12345");
  assert.equal(jobView.courseTitle, "CS101: Nhập môn lập trình");
  assert.equal(jobView.counts.total, 3);
  assert.equal(jobView.counts.completed, 2);
  assert.equal(jobView.counts.failed, 1);
  assert.equal(jobView.progressPercent, 100);
  assert.equal(jobView.isFinished, true);

  // Failed items list
  assert.equal(jobView.failedItems.length, 1);
  assert.equal(jobView.failedItems[0].key, "f2");
  assert.equal(jobView.failedItems[0].errorText, "Máy chủ trả về HTML");

  // Selection of failed items defaults to all failed items
  assert.deepEqual(model.getSelectedFailedKeys(), ["f2"]);

  // Toggle off
  model.toggleFailedKey("f2", false);
  assert.deepEqual(model.getSelectedFailedKeys(), []);

  // Toggle on
  model.toggleFailedKey("f2", true);
  assert.deepEqual(model.getSelectedFailedKeys(), ["f2"]);

  // Toggle all failed
  model.toggleAllFailed(false);
  assert.deepEqual(model.getSelectedFailedKeys(), []);
  model.toggleAllFailed(true);
  assert.deepEqual(model.getSelectedFailedKeys(), ["f2"]);
});

test("PopupModel preserves XSS-like strings as pure plain text and avoids unsafe eval/injection", () => {
  const model = new PopupModel();
  const maliciousCandidate = {
    key: "xss_key",
    kind: CANDIDATE_KIND.FILE,
    status: CANDIDATE_STATUS.READY,
    reasonCode: REASON_CODE.OK,
    title: '<img src=x onerror="alert(1)">',
    filename: '"><script>alert("xss")</script>.pdf',
    sectionTitle: '<b onmouseover="alert(2)">Tuần XSS</b>',
    subfolderPath: ["<script>"],
    sourceUrl: "javascript:alert(3)",
    downloadUrl: "https://moodle.edu/pluginfile.php/1/safe.pdf",
    duplicateCount: 0,
  };

  model.setScan({
    scanId: "scan_xss",
    course: { title: "<svg/onload=alert('course')>" },
    candidates: [maliciousCandidate],
  });

  const scanView = model.getScanView();
  // Plain string data remains intact without interpretation
  assert.equal(scanView.courseTitle, "<svg/onload=alert('course')>");
  assert.equal(scanView.sections[0].sectionTitle, '<b onmouseover="alert(2)">Tuần XSS</b>');
  assert.equal(scanView.sections[0].readyItems[0].title, '<img src=x onerror="alert(1)">');
  assert.equal(scanView.sections[0].readyItems[0].filename, '"><script>alert("xss")</script>.pdf');

  // URL helper rejects the javascript sourceUrl
  const safeUrl = getSafeCandidateUrl(maliciousCandidate);
  assert.equal(safeUrl, "https://moodle.edu/pluginfile.php/1/safe.pdf");
});
