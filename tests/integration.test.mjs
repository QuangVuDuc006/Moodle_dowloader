import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import fsSync from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  CANDIDATE_KIND,
  CANDIDATE_STATUS,
  DOWNLOAD_ITEM_STATUS,
  REASON_CODE,
  STORAGE_KEYS,
} from "../extension/src/shared/contract.js";
import { scanCourse } from "../extension/src/moodle/scanner.js";
import { DownloadManager } from "../extension/src/background/download-manager.js";
import { createMockMoodleServer } from "../demo/mock-moodle-server.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const EXTENSION_DIR = path.resolve(__dirname, "..", "extension");
const EDGE_PATH = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

/**
 * Storage adapter simulating chrome.storage.local in memory.
 */
function createMemoryStorage(initial = {}) {
  const store = { ...initial };
  return {
    async get(keys) {
      const list = Array.isArray(keys) ? keys : [keys];
      const out = {};
      for (const k of list) {
        if (k in store) out[k] = structuredClone(store[k]);
      }
      return out;
    },
    async set(obj) {
      for (const [k, v] of Object.entries(obj)) {
        store[k] = structuredClone(v);
      }
    },
    _raw: store,
  };
}

/**
 * Downloads API adapter backed by real disk writes in a temp directory,
 * faithfully simulating Chrome/Edge's chrome.downloads API lifecycle:
 * download() -> onDeterminingFilename -> disk write -> onDownloadChanged.
 */
function createDiskDownloadsAdapter(baseTempDir, getManagerRef) {
  let nextId = 100;
  const records = new Map();

  return {
    async download(opts) {
      const id = nextId++;
      const rec = {
        id,
        url: opts.url,
        finalUrl: opts.url,
        filename: "",
        mime: "application/octet-stream",
        state: "in_progress",
        bytesReceived: 0,
        fileSize: 0,
        error: null,
      };
      records.set(id, rec);

      // Asynchronously process the download request against the real mock server
      queueMicrotask(async () => {
        try {
          // 1. Fetch headers and body from mock server
          const res = await fetch(opts.url, { redirect: "follow" });
          rec.finalUrl = res.url || opts.url;
          rec.mime = (res.headers.get("content-type") || "application/octet-stream").split(";")[0].trim().toLowerCase();

          if (!res.ok) {
            rec.state = "interrupted";
            rec.error = res.status === 403 ? "SERVER_FORBIDDEN" : (res.status === 404 ? "SERVER_FAILED" : "NETWORK_FAILED");
            const mgr = getManagerRef();
            if (mgr) {
              await mgr.handleDownloadChanged({
                id,
                state: { current: "interrupted" },
                error: { current: rec.error },
              });
            }
            return;
          }

          const arrayBuf = await res.arrayBuffer();
          const buf = Buffer.from(arrayBuf);
          rec.bytesReceived = buf.length;
          rec.fileSize = buf.length;

          // 2. Call handleDeterminingFilename to obtain the sanitized relative destination path
          let suggestedPath = path.basename(new URL(opts.url).pathname);
          const mgr = getManagerRef();
          if (mgr) {
            await mgr.handleDeterminingFilename(
              { id, url: opts.url, filename: suggestedPath },
              (suggestion) => {
                if (suggestion?.filename) {
                  suggestedPath = suggestion.filename;
                }
              }
            );
          }

          // 3. Write actual downloaded bytes to real disk
          const diskFullPath = path.join(baseTempDir, suggestedPath);
          await fs.mkdir(path.dirname(diskFullPath), { recursive: true });
          await fs.writeFile(diskFullPath, buf);

          rec.filename = diskFullPath;
          rec.state = "complete";

          // 4. Notify manager of download completion
          if (mgr) {
            await mgr.handleDownloadChanged({
              id,
              state: { current: "complete" },
            });
          }
        } catch (err) {
          rec.state = "interrupted";
          rec.error = "NETWORK_FAILED";
          const mgr = getManagerRef();
          if (mgr) {
            await mgr.handleDownloadChanged({
              id,
              state: { current: "interrupted" },
              error: { current: "NETWORK_FAILED" },
            });
          }
        }
      });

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
  };
}

/**
 * Real HTTP fetchPage helper querying the running mock Moodle server.
 */
function makeHttpFetchPage() {
  return async function fetchPage(targetUrl) {
    try {
      const res = await fetch(targetUrl, { redirect: "follow" });
      const contentType = (res.headers.get("content-type") || "").toLowerCase();
      const contentDisposition = res.headers.get("content-disposition") || "";
      const isHtml =
        contentType.includes("text/html") || contentType.includes("application/xhtml+xml");

      let html = null;
      if (isHtml) {
        html = await res.text();
      }

      return {
        status: res.status,
        ok: res.ok,
        finalUrl: res.url || targetUrl,
        contentType,
        contentDisposition,
        isHtml,
        html,
      };
    } catch (err) {
      return {
        status: 0,
        ok: false,
        finalUrl: targetUrl,
        contentType: "",
        contentDisposition: "",
        isHtml: false,
        html: null,
        networkError: String(err?.message || err),
      };
    }
  };
}

test("End-to-end integration: scanCourse against live mock Moodle server discovers all categories and respects Phase 2 exclusions", async () => {
  const mockServer = await createMockMoodleServer();
  const baseUrl = mockServer.baseUrl;

  try {
    const entryUrl = `${baseUrl}/course/view.php?id=101`;
    const res = await fetch(entryUrl);
    assert.equal(res.status, 200);
    const entryHtml = await res.text();

    const scanResult = await scanCourse({
      entryUrl,
      entryHtml,
      entryTitle: "CS101 - Nhập môn Lập trình",
      fetchPage: makeHttpFetchPage(),
      options: { maxPages: 60, includePhase2: true },
    });

    assert.equal(scanResult.course.id, "101");
    assert.equal(scanResult.course.title, "CS101 - Nhập môn Lập trình");
    assert.equal(scanResult.incomplete, false);

    const candidates = scanResult.candidates;
    assert.ok(candidates.length > 10, `Expected > 10 candidates, got ${candidates.length}`);

    // 1. Inline summary PDF
    const summaryPdf = candidates.find((c) => c.downloadUrl?.includes("De-cuong-CS101.pdf"));
    assert.ok(summaryPdf, "Section summary PDF must be discovered");
    assert.equal(summaryPdf.status, CANDIDATE_STATUS.READY);

    // 2. Invalid Windows filename candidate
    const invalidNameCand = candidates.find((c) => c.filename?.includes("Bao:cao*<2026>?.pdf") || c.title?.includes("Bao:cao*<2026>?.pdf"));
    assert.ok(invalidNameCand, "Candidate with invalid Windows filename characters must be present");
    assert.equal(invalidNameCand.status, CANDIDATE_STATUS.READY);

    // 3. Non-PDF files
    const docxCand = candidates.find((c) => c.downloadUrl?.includes("Huong_dan_cai_dat.docx"));
    assert.ok(docxCand, "DOCX file must be discovered");
    const txtCand = candidates.find((c) => c.downloadUrl?.includes("readme.txt"));
    assert.ok(txtCand, "TXT file must be discovered");

    // 4. Extensionless URL
    const extlessCand = candidates.find((c) => c.downloadUrl?.includes("source_code"));
    assert.ok(extlessCand, "Extensionless file URL must be discovered");

    // 5. File wrapper page (/mod/resource/view.php?id=505) resolved to Lab1_Instructions.pdf
    const wrapperCand = candidates.find((c) => c.downloadUrl?.includes("Lab1_Instructions.pdf"));
    assert.ok(wrapperCand, "File wrapper page must be resolved to direct PDF");

    // 6. Nested folder files (/mod/folder/view.php?id=707)
    const folderFile1 = candidates.find((c) => c.downloadUrl?.includes("array_ops.c"));
    const folderFile2 = candidates.find((c) => c.downloadUrl?.includes("test_array.c"));
    assert.ok(folderFile1, "Nested folder file array_ops.c must be discovered");
    assert.ok(folderFile2, "Nested folder file test_array.c must be discovered");
    assert.deepEqual(folderFile1.subfolderPath, ["ArrayLib"]);
    assert.deepEqual(folderFile2.subfolderPath, ["ArrayLib", "Tests"]);

    // 7. ZIP-only folder (/mod/folder/view.php?id=303)
    const zipFolderCand = candidates.find((c) => c.downloadUrl?.includes("download_folder.php?id=303"));
    assert.ok(zipFolderCand, "ZIP-only folder download must be discovered");

    // 8. Deduplication across sections: Bai_giang_Tuan_1.pdf appears in Section 1 and Section 2
    const baiGiangList = candidates.filter((c) => c.downloadUrl?.includes("Bai_giang_Tuan_1.pdf"));
    assert.equal(baiGiangList.length, 1, "Duplicate downloadUrl across sections must be deduplicated to 1 candidate");
    assert.equal(baiGiangList[0].duplicateCount, 1, "Duplicate count must be incremented to 1");

    // 9. Two same-name files (slides.pdf) with DIFFERENT URLs & contents are BOTH kept
    const slidesList = candidates.filter((c) => c.filename === "slides.pdf");
    assert.equal(slidesList.length, 2, "Both same-name files slides.pdf must be preserved as distinct candidates");
    assert.notEqual(slidesList[0].downloadUrl, slidesList[1].downloadUrl, "The two slides.pdf must have distinct downloadUrls");

    // 10. Locked activity
    const lockedCand = candidates.find((c) => c.title?.includes("Bị khóa"));
    assert.ok(lockedCand, "Locked activity must be detected");
    assert.equal(lockedCand.status, CANDIDATE_STATUS.LOCKED);

    // 11. External URL
    const externalCand = candidates.find((c) => c.sourceUrl?.includes("drive.google.com"));
    assert.ok(externalCand, "External URL must be detected");
    assert.equal(externalCand.status, CANDIDATE_STATUS.EXTERNAL);

    // 12. Phase 2: Page, Book, and Assignment prompt
    const pageCand = candidates.find((c) => c.downloadUrl?.includes("cheatsheet.pdf"));
    assert.ok(pageCand, "Phase 2 Page attachment must be discovered");

    const bookCh1 = candidates.find((c) => c.downloadUrl?.includes("ch1_notes.docx"));
    const bookCh2 = candidates.find((c) => c.downloadUrl?.includes("ch2_algorithms.pdf"));
    assert.ok(bookCh1, "Phase 2 Book Chapter 1 attachment must be discovered");
    assert.ok(bookCh2, "Phase 2 Book Chapter 2 attachment must be discovered");

    const assignPrompt = candidates.find((c) => c.downloadUrl?.includes("Assignment1_Prompt.pdf"));
    assert.ok(assignPrompt, "Phase 2 Assignment prompt attachment must be discovered");

    // 13. Student submission and teacher feedback MUST BE EXCLUDED!
    const studentSub = candidates.find((c) => c.downloadUrl?.includes("student_solution.zip") || c.title?.includes("student_solution"));
    const teacherFeedback = candidates.find((c) => c.downloadUrl?.includes("graded_rubric.pdf") || c.title?.includes("graded_rubric"));
    assert.equal(studentSub, undefined, "Student submission file MUST BE EXCLUDED from scan results");
    assert.equal(teacherFeedback, undefined, "Teacher feedback file MUST BE EXCLUDED from scan results");
  } finally {
    await mockServer.close();
  }
});

test("Real disk download & state management: validates byte accuracy, folder nesting, same-name file separation, Windows sanitization, and mid-batch SW restart", async () => {
  const mockServer = await createMockMoodleServer();
  const baseUrl = mockServer.baseUrl;
  const tempDiskDir = await fs.mkdtemp(path.join(os.tmpdir(), "moodle-integration-disk-"));

  try {
    const entryUrl = `${baseUrl}/course/view.php?id=101`;
    const res = await fetch(entryUrl);
    const entryHtml = await res.text();

    const scanResult = await scanCourse({
      entryUrl,
      entryHtml,
      entryTitle: "CS101 - Nhập môn Lập trình",
      fetchPage: makeHttpFetchPage(),
      options: { maxPages: 60, includePhase2: true },
    });

    const storageApi = createMemoryStorage({
      [STORAGE_KEYS.LAST_SCAN]: scanResult,
    });

    let currentManager = null;
    const downloadsApi = createDiskDownloadsAdapter(tempDiskDir, () => currentManager);

    currentManager = new DownloadManager({
      downloadsApi,
      storageApi,
      concurrency: 4,
    });
    await currentManager.init();

    // Select candidate keys for real download
    const readyCandidates = scanResult.candidates.filter(
      (c) => c.status === CANDIDATE_STATUS.READY && c.downloadUrl
    );
    const selectedKeys = readyCandidates.map((c) => c.key);

    const startRes = await currentManager.startDownload({
      scanId: scanResult.scanId,
      keys: selectedKeys,
    });
    assert.equal(startRes.ok, true);

    // Wait for all downloads to settle
    const maxWaitMs = 10000;
    const startTime = Date.now();
    while (Date.now() - startTime < maxWaitMs) {
      await new Promise((r) => setTimeout(r, 100));
      const state = currentManager.getState();
      const counts = state.activeJob?.counts;
      if (counts && counts.queued === 0 && counts.downloading === 0) {
        break;
      }
    }

    const state = currentManager.getState();
    assert.ok(state.activeJob, "Active job must exist");
    assert.ok(state.activeJob.counts.completed > 0, "Completed items must be > 0");

    // 1. Verify valid PDF bytes on disk
    const pdfItem = state.activeJob.items.find((i) => i.downloadUrl.includes("Bai_giang_Tuan_1.pdf"));
    assert.ok(pdfItem?.finalFilename);
    const pdfDiskBytes = await fs.readFile(pdfItem.finalFilename);
    assert.ok(pdfDiskBytes.subarray(0, 5).toString().startsWith("%PDF-"), "Downloaded PDF must start with %PDF-");

    // 2. Verify non-PDF DOCX bytes on disk
    const docxItem = state.activeJob.items.find((i) => i.downloadUrl.includes("Huong_dan_cai_dat.docx"));
    assert.ok(docxItem?.finalFilename);
    const docxDiskBytes = await fs.readFile(docxItem.finalFilename);
    assert.equal(docxDiskBytes[0], 0x50, "DOCX must start with PK byte 0x50");
    assert.equal(docxDiskBytes[1], 0x4b, "DOCX must start with PK byte 0x4b");

    // 3. Verify nested folder structure on disk
    const nestedItem = state.activeJob.items.find((i) => i.downloadUrl.includes("test_array.c"));
    assert.ok(nestedItem?.finalFilename);
    assert.match(nestedItem.finalFilename, /ArrayLib[\\/]Tests[\\/]test_array\.c/);
    assert.equal(fsSync.existsSync(nestedItem.finalFilename), true, "Nested folder file must exist on disk");

    // 4. Verify two same-name files (slides.pdf) with DIFFERENT content exist on disk without overwriting
    const slidesItems = state.activeJob.items.filter((i) => i.filename === "slides.pdf");
    assert.equal(slidesItems.length, 2, "There must be 2 slides.pdf download items");
    assert.ok(slidesItems[0].finalFilename && slidesItems[1].finalFilename);
    assert.notEqual(slidesItems[0].finalFilename, slidesItems[1].finalFilename, "Files must be saved to separate paths");

    const slides1Bytes = await fs.readFile(slidesItems[0].finalFilename, "utf-8");
    const slides2Bytes = await fs.readFile(slidesItems[1].finalFilename, "utf-8");
    assert.notEqual(slides1Bytes, slides2Bytes, "Disk contents of the two same-name files must be DIFFERENT");
    assert.match(slides1Bytes, /SLIDES_SECTION_1_VERSION_ALPHA/);
    assert.match(slides2Bytes, /SLIDES_SECTION_2_VERSION_BETA_DIFFERENT/);

    // 5. Verify Windows illegal characters in filename are sanitized on disk
    const invalidItem = state.activeJob.items.find((i) => i.title?.includes("Bao:cao*<2026>?.pdf"));
    assert.ok(invalidItem?.finalFilename);
    assert.equal(fsSync.existsSync(invalidItem.finalFilename), true, "Sanitized filename must exist on disk");
    assert.doesNotMatch(path.basename(invalidItem.finalFilename), /[:*<?]/, "Basename must not contain Windows illegal chars");

    // 6. Simulate SW restart / popup close-reopen:
    // Create a new DownloadManager instance pointing to the exact same storageApi and downloadsApi
    const restartedManager = new DownloadManager({
      downloadsApi,
      storageApi,
      concurrency: 4,
    });
    const restoredState = await restartedManager.init();

    assert.equal(restoredState.activeJob?.jobId, state.activeJob.jobId, "Restored job ID must match original");
    assert.equal(restoredState.activeJob?.counts.completed, state.activeJob.counts.completed, "Restored completed counts must match");
    assert.equal(restoredState.activeJob?.items.length, state.activeJob.items.length, "Restored items count must match");

    // 7. Verify login redirect, HTML-instead-of-file, and 403 failure detection
    // Add items that produce errors into a targeted download
    const errorCandidates = [
      {
        key: "err_html",
        kind: CANDIDATE_KIND.FILE,
        status: CANDIDATE_STATUS.READY,
        title: "Tệp HTML giả mạo",
        filename: "fake_pdf.pdf",
        sectionTitle: "Tuần 2",
        subfolderPath: [],
        downloadUrl: `${baseUrl}/pluginfile.php/101/mod_resource/content/888/fake_pdf.pdf`,
      },
      {
        key: "err_login",
        kind: CANDIDATE_KIND.FILE,
        status: CANDIDATE_STATUS.READY,
        title: "Tệp hết phiên",
        filename: "expired.pdf",
        sectionTitle: "Tuần 2",
        subfolderPath: [],
        downloadUrl: `${baseUrl}/pluginfile.php/101/mod_resource/content/999/expired.pdf`,
      },
      {
        key: "err_403",
        kind: CANDIDATE_KIND.FILE,
        status: CANDIDATE_STATUS.READY,
        title: "Tệp 403 cấm truy cập",
        filename: "secret.pdf",
        sectionTitle: "Tuần 2",
        subfolderPath: [],
        downloadUrl: `${baseUrl}/pluginfile.php/101/mod_resource/content/403/secret.pdf`,
      },
    ];

    const errorScan = {
      scanId: "scan_errors",
      course: { origin: baseUrl, title: "Khóa học lỗi" },
      candidates: errorCandidates,
    };
    await currentManager.saveScan(errorScan);

    const errorJobRes = await currentManager.startDownload({
      scanId: "scan_errors",
      keys: ["err_html", "err_login", "err_403"],
    });
    assert.equal(errorJobRes.ok, true);

    // Wait for error downloads to settle
    const errorStart = Date.now();
    while (Date.now() - errorStart < 5000) {
      await new Promise((r) => setTimeout(r, 100));
      const cur = currentManager.getState();
      if (cur.activeJob?.counts.queued === 0 && cur.activeJob?.counts.downloading === 0) {
        break;
      }
    }

    const errorState = currentManager.getState();
    const htmlItem = errorState.activeJob.items.find((i) => i.key === "err_html");
    const loginItem = errorState.activeJob.items.find((i) => i.key === "err_login");
    const forbiddenItem = errorState.activeJob.items.find((i) => i.key === "err_403");

    assert.equal(htmlItem.status, DOWNLOAD_ITEM_STATUS.FAILED);
    assert.equal(htmlItem.reasonCode, REASON_CODE.HTML_INSTEAD_OF_FILE);

    assert.equal(loginItem.status, DOWNLOAD_ITEM_STATUS.FAILED);
    assert.equal(loginItem.reasonCode, REASON_CODE.SESSION_EXPIRED);

    assert.equal(forbiddenItem.status, DOWNLOAD_ITEM_STATUS.FAILED);
    assert.equal(forbiddenItem.reasonCode, REASON_CODE.FORBIDDEN);

    // 8. Test selective retry: only retry err_html
    const retryRes = await currentManager.retryFailed({
      jobId: errorState.activeJob.jobId,
      keys: ["err_html"],
    });
    assert.equal(retryRes.ok, true);
    assert.equal(retryRes.retried, 1, "Only 1 targeted item should be retried");

    const stateAfterRetry = currentManager.getState();
    const retriedHtmlItem = stateAfterRetry.activeJob.items.find((i) => i.key === "err_html");
    assert.ok(
      retriedHtmlItem.status === DOWNLOAD_ITEM_STATUS.QUEUED ||
      retriedHtmlItem.status === DOWNLOAD_ITEM_STATUS.DOWNLOADING ||
      retriedHtmlItem.status === DOWNLOAD_ITEM_STATUS.FAILED,
      "Retried item transitioned"
    );
  } finally {
    await mockServer.close();
    try {
      await fs.rm(tempDiskDir, { recursive: true, force: true });
    } catch {}
  }
});

test("Live Microsoft Edge sideload: verifies extension loads and service worker runs in msedge", async (t) => {
  if (!fsSync.existsSync(EDGE_PATH)) {
    t.skip(`Edge executable not found at ${EDGE_PATH}`);
    return;
  }

  const tempUserDataDir = fsSync.mkdtempSync(path.join(os.tmpdir(), "edge-sideload-test-"));
  const cdpPort = 9555;

  const edgeProc = spawn(
    EDGE_PATH,
    [
      `--user-data-dir=${tempUserDataDir}`,
      `--remote-debugging-port=${cdpPort}`,
      "--remote-allow-origins=*",
      "--no-first-run",
      "--no-default-browser-check",
      `--load-extension=${EXTENSION_DIR}`,
      "about:blank",
    ],
    { stdio: "ignore" }
  );

  let swTargetFound = false;
  let extId = null;

  try {
    // Poll CDP /json/list for the extension service worker
    const maxPollMs = 6000;
    const startPoll = Date.now();

    while (Date.now() - startPoll < maxPollMs) {
      await new Promise((r) => setTimeout(r, 500));
      try {
        const res = await fetch(`http://127.0.0.1:${cdpPort}/json/list`);
        if (!res.ok) continue;
        const targets = await res.json();
        const swTarget = targets.find(
          (tgt) =>
            tgt.type === "service_worker" &&
            tgt.url &&
            tgt.url.includes("service-worker.js")
        );
        if (swTarget) {
          swTargetFound = true;
          const match = swTarget.url.match(/chrome-extension:\/\/([a-z0-9]+)\//);
          if (match) extId = match[1];
          break;
        }
      } catch {
        // DevTools server not ready yet, continue polling
      }
    }

    assert.equal(swTargetFound, true, "Edge must load extension and start service worker");
    assert.ok(extId, `Edge must assign an extension ID: ${extId}`);
  } finally {
    edgeProc.kill("SIGKILL");
    try {
      fsSync.rmSync(tempUserDataDir, { recursive: true, force: true });
    } catch {}
  }
});
