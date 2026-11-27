import test from "node:test";
import assert from "node:assert/strict";

import {
  CANDIDATE_KIND,
  CANDIDATE_STATUS,
  DOWNLOAD_ITEM_STATUS,
  REASON_CODE,
  isSafeHttpUrl,
  redactUrlForLog,
} from "../extension/src/shared/contract.js";
import {
  allocateUniquePath,
  buildRelativeDownloadPath,
  extractFilenameFromUrl,
  parseContentDispositionFilename,
  sanitizeSegment,
  splitFilename,
} from "../extension/src/shared/paths.js";
import { DownloadManager } from "../extension/src/background/download-manager.js";

function createFakeStorage(initial = {}) {
  const data = { ...initial };
  return {
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const k of list) {
        if (k in data) out[k] = structuredClone(data[k]);
      }
      return out;
    },
    async set(obj) {
      for (const [k, v] of Object.entries(obj)) {
        data[k] = structuredClone(v);
      }
    },
    _raw: data,
  };
}

function createFakeDownloadsApi() {
  let nextId = 1;
  const records = new Map();
  const started = [];
  return {
    async download(opts) {
      const id = nextId++;
      const rec = {
        id,
        url: opts.url,
        finalUrl: opts.url,
        filename: "",
        mime: "application/pdf",
        state: "in_progress",
        bytesReceived: 0,
      };
      records.set(id, rec);
      started.push({ id, opts });
      return id;
    },
    async search(query = {}) {
      if (typeof query.id === "number") {
        const rec = records.get(query.id);
        return rec ? [structuredClone(rec)] : [];
      }
      return [...records.values()].map((r) => structuredClone(r));
    },
    _records: records,
    _started: started,
  };
}

function makeSampleScan() {
  return {
    scanId: "scan_1",
    scannedAt: Date.now(),
    incomplete: false,
    sectionNotices: [],
    course: {
      id: "42",
      title: "CS101: Lập trình C++",
      url: "https://moodle.example.edu/course/view.php?id=42",
      origin: "https://moodle.example.edu",
    },
    candidates: [
      {
        key: "k1",
        kind: CANDIDATE_KIND.FILE,
        status: CANDIDATE_STATUS.READY,
        reasonCode: REASON_CODE.OK,
        title: "Bài giảng tuần 1",
        filename: "Bai:giang*<1>.pdf",
        sectionTitle: "Tuần 1 / Giới thiệu",
        subfolderPath: [],
        sourceUrl: "https://moodle.example.edu/mod/resource/view.php?id=10",
        downloadUrl: "https://moodle.example.edu/pluginfile.php/10/mod_resource/content/1/Bai%20giang.pdf",
        duplicateCount: 0,
      },
      {
        key: "k2",
        kind: CANDIDATE_KIND.FILE,
        status: CANDIDATE_STATUS.READY,
        reasonCode: REASON_CODE.OK,
        title: "Slides trùng tên",
        filename: "slides.pdf",
        sectionTitle: "Tuần 1 / Giới thiệu",
        subfolderPath: [],
        sourceUrl: "https://moodle.example.edu/mod/resource/view.php?id=11",
        downloadUrl: "https://moodle.example.edu/pluginfile.php/11/mod_resource/content/1/slides.pdf",
        duplicateCount: 0,
      },
      {
        key: "k3",
        kind: CANDIDATE_KIND.FILE,
        status: CANDIDATE_STATUS.READY,
        reasonCode: REASON_CODE.OK,
        title: "Slides trùng tên khác nội dung",
        filename: "slides.pdf",
        sectionTitle: "Tuần 1 / Giới thiệu",
        subfolderPath: [],
        sourceUrl: "https://moodle.example.edu/mod/resource/view.php?id=12",
        downloadUrl: "https://moodle.example.edu/pluginfile.php/12/mod_resource/content/2/slides.pdf",
        duplicateCount: 0,
      },
      {
        key: "k_ext",
        kind: CANDIDATE_KIND.EXTERNAL_URL,
        status: CANDIDATE_STATUS.EXTERNAL,
        reasonCode: REASON_CODE.EXTERNAL_LINK,
        title: "Google Drive",
        sectionTitle: "Tuần 1 / Giới thiệu",
        subfolderPath: [],
        sourceUrl: "https://drive.google.com/file/d/abc",
        downloadUrl: null,
        duplicateCount: 0,
      },
    ],
  };
}

test("contract URL helpers validate http(s) and redact sensitive params", () => {
  assert.equal(isSafeHttpUrl("https://moodle.example.edu/course/view.php?id=1"), true);
  assert.equal(isSafeHttpUrl("javascript:alert(1)"), false);
  assert.equal(isSafeHttpUrl("file:///C:/secret.txt"), false);

  const redacted = redactUrlForLog(
    "https://moodle.example.edu/pluginfile.php?id=5&token=secret123&sesskey=abc"
  );
  assert.match(redacted, /id=5/);
  assert.match(redacted, /token=REDACTED/);
  assert.match(redacted, /sesskey=REDACTED/);
  assert.doesNotMatch(redacted, /secret123/);
});

test("paths.js sanitizes Windows illegal chars, reserved names, traversal, and collisions", () => {
  assert.equal(sanitizeSegment('Bao:cao*<2026>?.pdf', "doc", 80, true), "Bao_cao__2026__.pdf");
  assert.equal(sanitizeSegment("CON.pdf", "doc", 80, true), "_CON.pdf");
  assert.equal(sanitizeSegment("con.tar.gz", "doc", 80, true), "_con.tar.gz");
  assert.equal(sanitizeSegment("NUL", "doc", 80, false), "_NUL");
  assert.equal(sanitizeSegment("..", "doc", 80, false), "doc");
  assert.equal(sanitizeSegment("readme.   ", "doc", 80, true), "readme");
  assert.deepEqual(splitFilename("Makefile"), { stem: "Makefile", ext: "" });
  assert.deepEqual(splitFilename(".gitignore"), { stem: ".gitignore", ext: "" });

  assert.equal(
    parseContentDispositionFilename("attachment; filename*=UTF-8''B%C3%A0i%20t%E1%BA%ADp.pdf"),
    "Bài tập.pdf"
  );
  assert.equal(
    extractFilenameFromUrl("https://moodle.example.edu/mod/resource/view.php?id=5"),
    null
  );
  assert.equal(
    extractFilenameFromUrl("https://moodle.example.edu/pluginfile.php/1/README"),
    "README"
  );

  const used = new Set();
  const p1 = allocateUniquePath(
    buildRelativeDownloadPath({
      courseTitle: "CS101: C++",
      sectionTitle: "Tuần 1/2",
      subfolderPath: ["Lab 1"],
      filename: "slides.pdf",
    }),
    used
  );
  const p2 = allocateUniquePath(
    buildRelativeDownloadPath({
      courseTitle: "CS101: C++",
      sectionTitle: "Tuần 1/2",
      subfolderPath: ["Lab 1"],
      filename: "SLIDES.PDF",
    }),
    used
  );
  assert.equal(p1, "CS101_ C++/Tuần 1_2/Lab 1/slides.pdf");
  assert.equal(p2, "CS101_ C++/Tuần 1_2/Lab 1/SLIDES (2).PDF");
});

test("DownloadManager enforces concurrency, rejects unauthorized keys, and avoids overwriting same-name files", async () => {
  const storageApi = createFakeStorage();
  const downloadsApi = createFakeDownloadsApi();
  const manager = new DownloadManager({ downloadsApi, storageApi, concurrency: 2 });

  const scan = makeSampleScan();
  await manager.saveScan(scan);

  // Rejects non-ready or unknown keys
  const bad = await manager.startDownload({ scanId: scan.scanId, keys: ["k_ext"] });
  assert.equal(bad.ok, false);

  const started = await manager.startDownload({
    scanId: scan.scanId,
    keys: ["k1", "k2", "k3"],
  });
  assert.equal(started.ok, true);
  assert.equal(downloadsApi._started.length, 2); // concurrency = 2

  // Simulate onDeterminingFilename for k2 and k3 (both named slides.pdf)
  let suggested1 = null;
  await manager.handleDeterminingFilename({ id: 1, filename: "view.php" }, (s) => {
    suggested1 = s;
  });
  assert.equal(suggested1.filename, "CS101_ Lập trình C++/Tuần 1 _ Giới thiệu/Bai_giang__1_.pdf");
  assert.equal(suggested1.conflictAction, "uniquify");

  let suggested2 = null;
  await manager.handleDeterminingFilename({ id: 2, filename: "slides.pdf" }, (s) => {
    suggested2 = s;
  });
  assert.equal(suggested2.filename, "CS101_ Lập trình C++/Tuần 1 _ Giới thiệu/slides.pdf");

  // Complete download 1 -> pumps k3 (id 3)
  downloadsApi._records.get(1).state = "complete";
  downloadsApi._records.get(1).filename = suggested1.filename;
  await manager.handleDownloadChanged({ id: 1, state: { current: "complete" } });

  assert.equal(downloadsApi._started.length, 3);
  let suggested3 = null;
  await manager.handleDeterminingFilename({ id: 3, filename: "slides.pdf" }, (s) => {
    suggested3 = s;
  });
  assert.equal(suggested3.filename, "CS101_ Lập trình C++/Tuần 1 _ Giới thiệu/slides (2).pdf");
});

test("Downloads across chapters share one folder and keep distinct names when retried after restart", async () => {
  const storageApi = createFakeStorage();
  const downloadsApi = createFakeDownloadsApi();
  const manager = new DownloadManager({ downloadsApi, storageApi });
  const scan = makeSampleScan();
  scan.candidates[2].sectionTitle = "Tuần 2";
  scan.candidates[2].subfolderPath = ["Lab"];
  await manager.saveScan(scan);
  const started = await manager.startDownload({
    scanId: scan.scanId,
    keys: ["k2", "k3"],
    flattenFolders: true,
  });
  assert.equal(started.ok, true);

  const suggestedPaths = [];
  const recordPath = (suggestion) => suggestedPaths.push(suggestion.filename);
  await manager.handleDeterminingFilename({ id: 1, filename: "slides.pdf" }, recordPath);
  await manager.handleDeterminingFilename({ id: 2, filename: "slides.pdf" }, recordPath);
  const folder = "CS101_ Lập trình C++ - Tất cả tài liệu";
  assert.deepEqual(suggestedPaths, [`${folder}/slides.pdf`, `${folder}/slides (2).pdf`]);

  downloadsApi._records.get(2).state = "interrupted";
  const restartedManager = new DownloadManager({ downloadsApi, storageApi });
  const retry = await restartedManager.retryFailed({ jobId: started.job.jobId, keys: ["k3"] });
  assert.equal(retry.retried, 1);
  await restartedManager.handleDeterminingFilename({ id: 3, filename: "slides.pdf" }, recordPath);
  assert.equal(suggestedPaths.at(-1), `${folder}/slides (2).pdf`);
});

test("DownloadManager flags login redirect and HTML-instead-of-file as FAILED, and reconciles before selective retry", async () => {
  const storageApi = createFakeStorage();
  const downloadsApi = createFakeDownloadsApi();
  const manager = new DownloadManager({ downloadsApi, storageApi, concurrency: 3 });

  const scan = makeSampleScan();
  await manager.saveScan(scan);
  const res = await manager.startDownload({ scanId: scan.scanId, keys: ["k1", "k2", "k3"] });
  assert.equal(res.ok, true);

  // Download 1 completes but redirected to login
  const rec1 = downloadsApi._records.get(1);
  rec1.state = "complete";
  rec1.finalUrl = "https://moodle.example.edu/login/index.php";
  rec1.mime = "text/html";
  await manager.handleDownloadChanged({ id: 1, state: { current: "complete" } });

  // Download 2 completes with text/html instead of PDF
  const rec2 = downloadsApi._records.get(2);
  rec2.state = "complete";
  rec2.mime = "text/html; charset=utf-8";
  await manager.handleDownloadChanged({ id: 2, state: { current: "complete" } });

  // Download 3 interrupted while SW was "restarted", then completed in browser before retry
  const rec3 = downloadsApi._records.get(3);
  rec3.state = "interrupted";
  await manager.handleDownloadChanged({
    id: 3,
    state: { current: "interrupted" },
    error: { current: "NETWORK_FAILED" },
  });

  // Simulate SW restart by creating a new DownloadManager with same storage & downloadsApi
  // and suppose browser finished #3 in the meantime
  rec3.state = "complete";
  rec3.mime = "application/pdf";
  rec3.filename = "Downloads/slides (2).pdf";

  const restartedManager = new DownloadManager({ downloadsApi, storageApi, concurrency: 3 });
  const state = await restartedManager.init();
  assert.equal(state.activeJob.items[0].reasonCode, REASON_CODE.SESSION_EXPIRED);
  assert.equal(state.activeJob.items[1].reasonCode, REASON_CODE.HTML_INSTEAD_OF_FILE);
  assert.equal(state.activeJob.items[2].status, DOWNLOAD_ITEM_STATUS.COMPLETED);

  // Selective retry ONLY k1 (not k2)
  const retryRes = await restartedManager.retryFailed({
    jobId: state.activeJob.jobId,
    keys: ["k1"],
  });
  assert.equal(retryRes.ok, true);
  assert.equal(retryRes.retried, 1);
  assert.equal(restartedManager.activeJob.items[0].status, DOWNLOAD_ITEM_STATUS.DOWNLOADING);
  assert.equal(restartedManager.activeJob.items[1].status, DOWNLOAD_ITEM_STATUS.FAILED);
});
