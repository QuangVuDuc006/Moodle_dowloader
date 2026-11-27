import {
  CANDIDATE_STATUS,
  DOWNLOAD_ITEM_STATUS,
  REASON_CODE,
  STORAGE_KEYS,
  computeJobCounts,
  deriveJobStatus,
  isSafeHttpUrl,
  reasonTextVi,
  redactUrlForLog,
} from "../shared/contract.js";
import {
  allocateUniquePath,
  buildRelativeDownloadPath,
  extractFilenameFromUrl,
  splitFilename,
} from "../shared/paths.js";

const GENERIC_FILENAMES = new Set([
  "view.php",
  "index.php",
  "download_folder.php",
  "pluginfile.php",
  "download",
  "file",
]);

const LOGIN_URL_RE = /(\/login\/|login\/index\.php|\/sso\/|\/cas\/login|\/saml|\/oauth2\/authorize)/i;

function isHtmlMime(mime) {
  const m = String(mime || "").toLowerCase();
  return m.includes("text/html") || m.includes("application/xhtml+xml");
}

function isHtmlExtension(filename) {
  const { ext } = splitFilename(filename || "");
  const lower = ext.toLowerCase();
  return lower === ".html" || lower === ".htm";
}

function mapDownloadError(errorCode) {
  const code = String(errorCode || "").toUpperCase();
  if (code === "USER_CANCELED") return REASON_CODE.USER_CANCELED;
  if (code === "SERVER_FORBIDDEN" || code === "SERVER_UNAUTHORIZED") return REASON_CODE.FORBIDDEN;
  if (code.startsWith("NETWORK_") || code === "SERVER_FAILED" || code === "SERVER_NO_RANGE") {
    return REASON_CODE.NETWORK_ERROR;
  }
  return REASON_CODE.DOWNLOAD_INTERRUPTED;
}

function basenameOf(filePath) {
  if (!filePath) return "";
  return String(filePath).split(/[\\/]/).pop() || "";
}

/**
 * Dependency-injected download queue & state manager.
 * Works identically in Edge MV3 Service Worker and Node unit/integration tests.
 */
export class DownloadManager {
  constructor({ downloadsApi, storageApi, onStateChange = () => {}, concurrency = 3 }) {
    this.downloadsApi = downloadsApi;
    this.storageApi = storageApi;
    this.onStateChange = onStateChange;
    this.concurrency = Math.max(1, concurrency);
    this.lastScan = null;
    this.activeJob = null;
    this._loaded = false;
    this._pumping = false;
  }

  async init() {
    if (this._loaded) return this.getState();
    const stored = await this.storageApi.get([STORAGE_KEYS.LAST_SCAN, STORAGE_KEYS.ACTIVE_JOB]);
    this.lastScan = stored?.[STORAGE_KEYS.LAST_SCAN] || null;
    this.activeJob = stored?.[STORAGE_KEYS.ACTIVE_JOB] || null;
    this._loaded = true;
    await this.reconcileActiveJob();
    if (this.activeJob && !this._pumping) {
      const counts = computeJobCounts(this.activeJob.items || []);
      if (counts.queued > 0 && counts.downloading < this.concurrency) {
        await this.pumpQueue();
      }
    }
    return this.getState();
  }

  getState() {
    return {
      lastScan: this.lastScan,
      activeJob: this.activeJob,
    };
  }

  async saveScan(scanResult) {
    await this.init();
    this.lastScan = scanResult;
    await this.storageApi.set({ [STORAGE_KEYS.LAST_SCAN]: scanResult });
    this._emitState();
    return this.getState();
  }

  async _persistJob() {
    if (this.activeJob) {
      this.activeJob.counts = computeJobCounts(this.activeJob.items);
      this.activeJob.status = deriveJobStatus(this.activeJob.counts);
      this.activeJob.updatedAt = Date.now();
    }
    await this.storageApi.set({ [STORAGE_KEYS.ACTIVE_JOB]: this.activeJob });
    this._emitState();
  }

  _emitState() {
    try {
      this.onStateChange(this.getState());
    } catch {
      // ignore listener errors when popup is closed
    }
  }

  _validateDownloadRecord(record, item) {
    const finalUrl = record.finalUrl || record.url || item.downloadUrl;
    if (LOGIN_URL_RE.test(finalUrl)) {
      return { ok: false, reasonCode: REASON_CODE.SESSION_EXPIRED };
    }
    if (this.activeJob?.course?.origin && isSafeHttpUrl(finalUrl)) {
      const origin = new URL(finalUrl).origin;
      if (origin !== this.activeJob.course.origin) {
        return { ok: false, reasonCode: REASON_CODE.FORBIDDEN };
      }
    }
    if (isHtmlMime(record.mime) && !isHtmlExtension(item.filename)) {
      return { ok: false, reasonCode: REASON_CODE.HTML_INSTEAD_OF_FILE };
    }
    return { ok: true };
  }

  async reconcileActiveJob() {
    if (!this.activeJob || !Array.isArray(this.activeJob.items)) return;
    let changed = false;
    const allDownloads = await this.downloadsApi.search({});
    const byId = new Map(allDownloads.map((d) => [d.id, d]));

    for (const item of this.activeJob.items) {
      if (item.downloadId == null) {
        if (item.status === DOWNLOAD_ITEM_STATUS.DOWNLOADING) {
          item.status = DOWNLOAD_ITEM_STATUS.QUEUED;
          changed = true;
        }
        continue;
      }
      const rec = byId.get(item.downloadId);
      if (!rec) continue;

      if (rec.state === "complete") {
        const check = this._validateDownloadRecord(rec, item);
        if (check.ok && item.status !== DOWNLOAD_ITEM_STATUS.COMPLETED) {
          item.status = DOWNLOAD_ITEM_STATUS.COMPLETED;
          item.reasonCode = REASON_CODE.OK;
          item.errorText = null;
          item.finalFilename = rec.filename || item.plannedPath || item.filename;
          item.bytesReceived = rec.bytesReceived ?? rec.fileSize ?? null;
          changed = true;
        } else if (!check.ok && item.status !== DOWNLOAD_ITEM_STATUS.FAILED) {
          item.status = DOWNLOAD_ITEM_STATUS.FAILED;
          item.reasonCode = check.reasonCode;
          item.errorText = reasonTextVi(check.reasonCode);
          changed = true;
        }
      } else if (rec.state === "interrupted" && item.status !== DOWNLOAD_ITEM_STATUS.FAILED) {
        const reason = mapDownloadError(rec.error);
        item.status = DOWNLOAD_ITEM_STATUS.FAILED;
        item.reasonCode = reason;
        item.errorText = reasonTextVi(reason);
        changed = true;
      }
    }

    if (changed) {
      await this._persistJob();
    }
  }

  async startDownload({ scanId, keys, flattenFolders }) {
    await this.init();
    if (!this.lastScan || this.lastScan.scanId !== scanId) {
      return { ok: false, error: "Phiên quét không khớp hoặc đã cũ. Vui lòng quét lại trang." };
    }
    if (!Array.isArray(keys) || keys.length === 0) {
      return { ok: false, error: "Chưa chọn mục nào để tải." };
    }

    const candidateMap = new Map(this.lastScan.candidates.map((c) => [c.key, c]));
    const seenKeys = new Set();
    const items = [];

    for (const key of keys) {
      if (seenKeys.has(key)) continue;
      seenKeys.add(key);

      const candidate = candidateMap.get(key);
      if (!candidate) {
        return { ok: false, error: `Mục không thuộc kết quả quét hiện tại: ${key}` };
      }
      if (candidate.status !== CANDIDATE_STATUS.READY || !candidate.downloadUrl) {
        return { ok: false, error: `Mục chưa sẵn sàng để tải: ${candidate.title}` };
      }
      if (!isSafeHttpUrl(candidate.downloadUrl)) {
        return { ok: false, error: `URL tải không hợp lệ: ${redactUrlForLog(candidate.downloadUrl)}` };
      }
      if (new URL(candidate.downloadUrl).origin !== this.lastScan.course.origin) {
        return { ok: false, error: `Từ chối URL ngoài origin môn học: ${candidate.title}` };
      }

      items.push({
        key: candidate.key,
        title: candidate.title,
        sectionTitle: candidate.sectionTitle,
        subfolderPath: Array.isArray(candidate.subfolderPath) ? candidate.subfolderPath : [],
        filename: candidate.filename || extractFilenameFromUrl(candidate.downloadUrl) || candidate.title,
        downloadUrl: candidate.downloadUrl,
        status: DOWNLOAD_ITEM_STATUS.QUEUED,
        downloadId: null,
        plannedPath: null,
        finalFilename: null,
        bytesReceived: null,
        reasonCode: null,
        errorText: null,
      });
    }

    this.activeJob = {
      jobId: `job_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      scanId: this.lastScan.scanId,
      course: { ...this.lastScan.course },
      flattenFolders: flattenFolders === true,
      status: "running",
      createdAt: Date.now(),
      updatedAt: Date.now(),
      counts: computeJobCounts(items),
      items,
    };

    await this._persistJob();
    await this.pumpQueue();
    return { ok: true, job: this.activeJob };
  }

  async retryFailed({ jobId, keys }) {
    await this.init();
    if (!this.activeJob || (jobId && this.activeJob.jobId !== jobId)) {
      return { ok: false, error: "Không tìm thấy đợt tải để thử lại." };
    }

    // Reconcile against browser downloads first so already-completed files are not re-downloaded
    await this.reconcileActiveJob();

    const targetKeys = Array.isArray(keys) && keys.length > 0 ? new Set(keys) : null;
    let retried = 0;

    for (const item of this.activeJob.items) {
      if (item.status !== DOWNLOAD_ITEM_STATUS.FAILED) continue;
      if (targetKeys && !targetKeys.has(item.key)) continue;

      item.status = DOWNLOAD_ITEM_STATUS.QUEUED;
      item.downloadId = null;
      item.plannedPath = null;
      item.reasonCode = null;
      item.errorText = null;
      retried += 1;
    }

    if (retried === 0) {
      await this._persistJob();
      return { ok: true, retried: 0, job: this.activeJob };
    }

    await this._persistJob();
    await this.pumpQueue();
    return { ok: true, retried, job: this.activeJob };
  }

  async pumpQueue() {
    if (this._pumping || !this.activeJob) return;
    this._pumping = true;
    try {
      while (this.activeJob) {
        const activeCount = this.activeJob.items.filter(
          (i) => i.status === DOWNLOAD_ITEM_STATUS.DOWNLOADING
        ).length;
        if (activeCount >= this.concurrency) break;

        const nextItem = this.activeJob.items.find(
          (i) => i.status === DOWNLOAD_ITEM_STATUS.QUEUED
        );
        if (!nextItem) break;

        nextItem.status = DOWNLOAD_ITEM_STATUS.DOWNLOADING;
        await this._persistJob();

        try {
          const downloadId = await this.downloadsApi.download({
            url: nextItem.downloadUrl,
            conflictAction: "uniquify",
            saveAs: false,
          });
          if (typeof downloadId !== "number") {
            throw new Error("Downloads API không trả về downloadId hợp lệ.");
          }
          nextItem.downloadId = downloadId;
          await this._persistJob();
        } catch (err) {
          nextItem.status = DOWNLOAD_ITEM_STATUS.FAILED;
          nextItem.reasonCode = REASON_CODE.NETWORK_ERROR;
          nextItem.errorText = err?.message || reasonTextVi(REASON_CODE.NETWORK_ERROR);
          await this._persistJob();
        }
      }
    } finally {
      this._pumping = false;
    }
  }

  async handleDeterminingFilename(downloadItem, suggest) {
    await this.init();
    if (!this.activeJob) {
      suggest();
      return;
    }
    const item = this.activeJob.items.find((i) => i.downloadId === downloadItem.id);
    if (!item) {
      suggest();
      return;
    }

    const usedPathsLower = new Set();
    for (const other of this.activeJob.items) {
      if (other !== item && other.plannedPath) {
        usedPathsLower.add(other.plannedPath.toLowerCase());
      }
    }

    const serverBase = basenameOf(downloadItem.filename);
    const chosenFilename =
      serverBase && !GENERIC_FILENAMES.has(serverBase.toLowerCase())
        ? serverBase
        : item.filename || item.title;

    const desiredPath = buildRelativeDownloadPath({
      courseTitle: this.activeJob.course?.title,
      sectionTitle: item.sectionTitle,
      subfolderPath: item.subfolderPath,
      flattenFolders: this.activeJob.flattenFolders,
      filename: chosenFilename,
      fallbackTitle: item.title,
    });

    const uniquePath = allocateUniquePath(desiredPath, usedPathsLower);
    item.plannedPath = uniquePath;
    await this._persistJob();

    suggest({ filename: uniquePath, conflictAction: "uniquify" });
  }

  async handleDownloadChanged(delta) {
    await this.init();
    if (!this.activeJob || !delta || typeof delta.id !== "number") return;
    const item = this.activeJob.items.find((i) => i.downloadId === delta.id);
    if (!item) return;

    if (delta.state?.current === "complete") {
      const results = await this.downloadsApi.search({ id: delta.id });
      const rec = results?.[0];
      const check = rec ? this._validateDownloadRecord(rec, item) : { ok: true };

      if (check.ok) {
        item.status = DOWNLOAD_ITEM_STATUS.COMPLETED;
        item.reasonCode = REASON_CODE.OK;
        item.errorText = null;
        item.finalFilename = rec?.filename || item.plannedPath || item.filename;
        item.bytesReceived = rec?.bytesReceived ?? rec?.fileSize ?? null;
      } else {
        item.status = DOWNLOAD_ITEM_STATUS.FAILED;
        item.reasonCode = check.reasonCode;
        item.errorText = reasonTextVi(check.reasonCode);
      }
      await this._persistJob();
      await this.pumpQueue();
      return;
    }

    if (delta.state?.current === "interrupted") {
      const reason = mapDownloadError(delta.error?.current);
      item.status = DOWNLOAD_ITEM_STATUS.FAILED;
      item.reasonCode = reason;
      item.errorText = reasonTextVi(reason);
      await this._persistJob();
      await this.pumpQueue();
    }
  }
}
