import {
  CANDIDATE_STATUS,
  DOWNLOAD_ITEM_STATUS,
  REASON_CODE,
  computeJobCounts,
  deriveJobStatus,
  isSafeHttpUrl,
  reasonTextVi,
} from "../shared/contract.js";

/**
 * Determine the file extension badge label.
 * @param {string} filename
 * @param {string} kind
 * @returns {string}
 */
export function getFileTypeBadge(filename = "", kind = "") {
  if (filename) {
    const dotIndex = filename.lastIndexOf(".");
    if (dotIndex > 0 && dotIndex < filename.length - 1) {
      const ext = filename.slice(dotIndex + 1).toUpperCase();
      if (ext.length <= 5 && /^[A-Z0-9]+$/.test(ext)) {
        return ext;
      }
    }
  }
  if (kind) {
    const k = String(kind).toUpperCase();
    if (k.includes("ZIP")) return "ZIP";
    if (k.includes("EXTERNAL")) return "LINK";
    if (k.includes("PAGE")) return "PAGE";
    if (k.includes("BOOK")) return "BOOK";
    if (k.includes("ASSIGN")) return "ASSIGN";
  }
  return "FILE";
}

/**
 * Return safe external or source HTTP(S) link for candidate, or null.
 * Rejects javascript:, file:, data:, and empty links.
 * @param {{ sourceUrl?: string, downloadUrl?: string }} item
 * @returns {string|null}
 */
export function getSafeCandidateUrl(item) {
  if (!item) return null;
  if (isSafeHttpUrl(item.sourceUrl)) return item.sourceUrl;
  if (isSafeHttpUrl(item.downloadUrl)) return item.downloadUrl;
  return null;
}

/**
 * Group candidates by section preserving appearance order.
 * Splits into ready vs other items.
 * @param {Array<object>} candidates
 * @returns {Array<{ sectionTitle: string, readyItems: Array<object>, otherItems: Array<object> }>}
 */
export function groupCandidatesBySection(candidates = []) {
  const sectionsMap = new Map();

  for (const candidate of candidates) {
    const sectionTitle = candidate.sectionTitle?.trim() || "Chung";
    if (!sectionsMap.has(sectionTitle)) {
      sectionsMap.set(sectionTitle, {
        sectionTitle,
        readyItems: [],
        otherItems: [],
      });
    }
    const section = sectionsMap.get(sectionTitle);
    if (candidate.status === CANDIDATE_STATUS.READY) {
      section.readyItems.push(candidate);
    } else {
      section.otherItems.push(candidate);
    }
  }

  return Array.from(sectionsMap.values());
}

/**
 * Check whether a scan result indicates a non-Moodle or unsupported page.
 * @param {object} scan
 * @returns {boolean}
 */
export function isNonMoodleScan(scan) {
  if (!scan) return false;
  if (scan.reasonCode === REASON_CODE.NOT_MOODLE_COURSE || scan.reasonCode === REASON_CODE.UNSUPPORTED_PAGE) {
    return true;
  }
  if (Array.isArray(scan.sectionNotices)) {
    return scan.sectionNotices.some(
      (n) => n.reasonCode === REASON_CODE.NOT_MOODLE_COURSE || n.reasonCode === REASON_CODE.UNSUPPORTED_PAGE
    );
  }
  return false;
}

/**
 * Pure ES View-Model for the popup state & user interactions.
 */
export class PopupModel {
  constructor() {
    this.scan = null;
    this.job = null;
    this.isScanning = false;
    this.scanError = null;

    /** @type {Set<string>} */
    this.selectedReadyKeys = new Set();
    /** @type {Set<string>} */
    this.selectedFailedKeys = new Set();
  }

  /**
   * Set active scan result and initialize ready selection.
   * @param {object} scan
   */
  setScan(scan) {
    this.scan = scan || null;
    this.scanError = null;
    this.selectedReadyKeys.clear();

    if (this.scan && Array.isArray(this.scan.candidates)) {
      for (const candidate of this.scan.candidates) {
        if (candidate.status === CANDIDATE_STATUS.READY && candidate.key) {
          this.selectedReadyKeys.add(candidate.key);
        }
      }
    }
  }

  /**
   * Set active download job and update failed item selection.
   * @param {object} job
   */
  setJob(job) {
    this.job = job || null;
    this.selectedFailedKeys.clear();

    if (this.job && Array.isArray(this.job.items)) {
      for (const item of this.job.items) {
        if (item.status === DOWNLOAD_ITEM_STATUS.FAILED && item.key) {
          this.selectedFailedKeys.add(item.key);
        }
      }
    }
  }

  setScanning(scanning) {
    this.isScanning = Boolean(scanning);
    if (this.isScanning) {
      this.scanError = null;
    }
  }

  setScanError(err) {
    this.isScanning = false;
    this.scanError = err ? String(err) : null;
  }

  /**
   * Toggle a ready candidate selection.
   * @param {string} key
   * @param {boolean} [force]
   */
  toggleReadyKey(key, force) {
    if (typeof force === "boolean") {
      if (force) this.selectedReadyKeys.add(key);
      else this.selectedReadyKeys.delete(key);
    } else {
      if (this.selectedReadyKeys.has(key)) {
        this.selectedReadyKeys.delete(key);
      } else {
        this.selectedReadyKeys.add(key);
      }
    }
  }

  /**
   * Toggle all ready candidates across all sections.
   * @param {boolean} selectAll
   */
  toggleAllReady(selectAll) {
    this.selectedReadyKeys.clear();
    if (selectAll && this.scan && Array.isArray(this.scan.candidates)) {
      for (const c of this.scan.candidates) {
        if (c.status === CANDIDATE_STATUS.READY && c.key) {
          this.selectedReadyKeys.add(c.key);
        }
      }
    }
  }

  /**
   * Toggle a failed item selection.
   * @param {string} key
   * @param {boolean} [force]
   */
  toggleFailedKey(key, force) {
    if (typeof force === "boolean") {
      if (force) this.selectedFailedKeys.add(key);
      else this.selectedFailedKeys.delete(key);
    } else {
      if (this.selectedFailedKeys.has(key)) {
        this.selectedFailedKeys.delete(key);
      } else {
        this.selectedFailedKeys.add(key);
      }
    }
  }

  /**
   * Toggle all failed items in current job.
   * @param {boolean} selectAll
   */
  toggleAllFailed(selectAll) {
    this.selectedFailedKeys.clear();
    if (selectAll && this.job && Array.isArray(this.job.items)) {
      for (const item of this.job.items) {
        if (item.status === DOWNLOAD_ITEM_STATUS.FAILED && item.key) {
          this.selectedFailedKeys.add(item.key);
        }
      }
    }
  }

  getSelectedReadyKeys() {
    return Array.from(this.selectedReadyKeys);
  }

  getSelectedFailedKeys() {
    return Array.from(this.selectedFailedKeys);
  }

  /**
   * Compute aggregate scan view details.
   */
  getScanView() {
    const scan = this.scan;
    const isScanning = this.isScanning;
    const scanError = this.scanError;

    if (isScanning) {
      return { state: "scanning" };
    }
    if (scanError) {
      return { state: "error", error: scanError };
    }
    if (!scan) {
      return { state: "idle" };
    }

    if (isNonMoodleScan(scan)) {
      const notice = Array.isArray(scan.sectionNotices)
        ? scan.sectionNotices.find(
            (n) => n.reasonCode === REASON_CODE.NOT_MOODLE_COURSE || n.reasonCode === REASON_CODE.UNSUPPORTED_PAGE
          )
        : null;
      return {
        state: "non_moodle",
        message: notice?.message || reasonTextVi(scan.reasonCode || REASON_CODE.NOT_MOODLE_COURSE),
      };
    }

    const candidates = Array.isArray(scan.candidates) ? scan.candidates : [];
    if (candidates.length === 0) {
      return {
        state: "empty",
        courseTitle: scan.course?.title || "Môn học Moodle",
        courseUrl: scan.course?.url || "",
        message: "Không tìm thấy tài liệu nào trong môn học này.",
      };
    }

    const sections = groupCandidatesBySection(candidates);
    const readyCandidates = candidates.filter((c) => c.status === CANDIDATE_STATUS.READY);
    const otherCandidates = candidates.filter((c) => c.status !== CANDIDATE_STATUS.READY);

    const totalReady = readyCandidates.length;
    const selectedReadyCount = this.selectedReadyKeys.size;
    const allReadySelected = totalReady > 0 && selectedReadyCount === totalReady;
    const someReadySelected = selectedReadyCount > 0 && selectedReadyCount < totalReady;

    return {
      state: "ready",
      courseTitle: scan.course?.title || "Môn học Moodle",
      courseUrl: scan.course?.url || "",
      sections,
      totalCandidates: candidates.length,
      totalReady,
      totalOther: otherCandidates.length,
      selectedReadyCount,
      allReadySelected,
      someReadySelected,
      isIncomplete: Boolean(scan.incomplete),
      sectionNotices: Array.isArray(scan.sectionNotices) ? scan.sectionNotices : [],
    };
  }

  /**
   * Compute aggregate job view details for the progress panel.
   */
  getJobView() {
    const job = this.job;
    if (!job) return null;

    const items = Array.isArray(job.items) ? job.items : [];
    const counts = job.counts || computeJobCounts(items);
    const status = job.status || deriveJobStatus(counts);
    const isRunning = counts.queued > 0 || counts.downloading > 0;
    const isFinished = !isRunning && counts.total > 0;

    const failedItems = items.filter((it) => it.status === DOWNLOAD_ITEM_STATUS.FAILED);
    const selectedFailedCount = this.selectedFailedKeys.size;
    const allFailedSelected = failedItems.length > 0 && selectedFailedCount === failedItems.length;

    // Percent completion: (completed + failed) / total
    const progressPercent = counts.total > 0
      ? Math.round(((counts.completed + counts.failed) / counts.total) * 100)
      : 0;

    return {
      jobId: job.jobId,
      courseTitle: job.course?.title || "Đợt tải môn học",
      status,
      counts,
      isRunning,
      isFinished,
      progressPercent,
      items: items.map((it) => ({
        key: it.key,
        title: it.title,
        status: it.status,
        reasonCode: it.reasonCode,
        errorText: it.errorText || (it.reasonCode ? reasonTextVi(it.reasonCode) : null),
        displayFilename: it.finalFilename || it.plannedPath || it.filename || it.title,
      })),
      failedItems: failedItems.map((it) => ({
        key: it.key,
        title: it.title,
        reasonCode: it.reasonCode,
        errorText: it.errorText || (it.reasonCode ? reasonTextVi(it.reasonCode) : "Lỗi khi tải tệp"),
        displayFilename: it.finalFilename || it.plannedPath || it.filename || it.title,
      })),
      selectedFailedCount,
      allFailedSelected,
    };
  }
}
