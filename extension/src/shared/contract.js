export const CANDIDATE_KIND = Object.freeze({
  FILE: "file",
  FOLDER_FILE: "folder_file",
  FOLDER_ZIP: "folder_zip",
  INLINE_FILE: "inline_file",
  PAGE_ATTACHMENT: "page_attachment",
  BOOK_ATTACHMENT: "book_attachment",
  ASSIGN_ATTACHMENT: "assign_attachment",
  EXTERNAL_URL: "external_url",
  MANUAL: "manual",
});

export const CANDIDATE_STATUS = Object.freeze({
  READY: "ready",
  EXTERNAL: "external",
  LOCKED: "locked",
  MANUAL: "manual",
  ERROR: "error",
});

export const REASON_CODE = Object.freeze({
  OK: "OK",
  NOT_MOODLE_COURSE: "NOT_MOODLE_COURSE",
  UNSUPPORTED_PAGE: "UNSUPPORTED_PAGE",
  EXTERNAL_LINK: "EXTERNAL_LINK",
  LOCKED_ACTIVITY: "LOCKED_ACTIVITY",
  SESSION_EXPIRED: "SESSION_EXPIRED",
  FORBIDDEN: "FORBIDDEN",
  NOT_FOUND: "NOT_FOUND",
  HTML_INSTEAD_OF_FILE: "HTML_INSTEAD_OF_FILE",
  UNSUPPORTED_FLOW: "UNSUPPORTED_FLOW",
  NO_DOWNLOAD_LINK: "NO_DOWNLOAD_LINK",
  SCAN_LIMIT_REACHED: "SCAN_LIMIT_REACHED",
  NETWORK_ERROR: "NETWORK_ERROR",
  DOWNLOAD_INTERRUPTED: "DOWNLOAD_INTERRUPTED",
  USER_CANCELED: "USER_CANCELED",
  DUPLICATE_SKIPPED: "DUPLICATE_SKIPPED",
});

export const DOWNLOAD_ITEM_STATUS = Object.freeze({
  QUEUED: "queued",
  DOWNLOADING: "downloading",
  COMPLETED: "completed",
  FAILED: "failed",
});

export const MSG = Object.freeze({
  GET_STATE: "GET_STATE",
  SCAN_ACTIVE_TAB: "SCAN_ACTIVE_TAB",
  START_DOWNLOAD: "START_DOWNLOAD",
  RETRY_FAILED: "RETRY_FAILED",
  STATE_UPDATED: "STATE_UPDATED",
});

export const STORAGE_KEYS = Object.freeze({
  LAST_SCAN: "moodle_dl_last_scan",
  ACTIVE_JOB: "moodle_dl_active_job",
});

const SENSITIVE_QUERY_KEYS = new Set([
  "token",
  "wstoken",
  "sesskey",
  "key",
  "ticket",
  "code",
  "auth",
  "password",
  "sig",
  "signature",
]);

const REASON_TEXT_VI = Object.freeze({
  [REASON_CODE.OK]: "Sẵn sàng tải",
  [REASON_CODE.NOT_MOODLE_COURSE]: "Trang hiện tại không phải trang môn học Moodle.",
  [REASON_CODE.UNSUPPORTED_PAGE]: "Không thể quét trang trình duyệt này (hãy mở một môn học trên Moodle).",
  [REASON_CODE.EXTERNAL_LINK]: "Liên kết ngoài Moodle — cần mở thủ công.",
  [REASON_CODE.LOCKED_ACTIVITY]: "Mục đang bị khóa hoặc có điều kiện hạn chế truy cập.",
  [REASON_CODE.SESSION_EXPIRED]: "Phiên đăng nhập Moodle đã hết hạn (bị chuyển về trang đăng nhập).",
  [REASON_CODE.FORBIDDEN]: "Không có quyền truy cập tệp hoặc mục này (HTTP 403).",
  [REASON_CODE.NOT_FOUND]: "Không tìm thấy tệp hoặc trang đích (HTTP 404).",
  [REASON_CODE.HTML_INSTEAD_OF_FILE]: "Máy chủ trả về trang HTML thay vì tệp tài liệu.",
  [REASON_CODE.UNSUPPORTED_FLOW]: "Luồng tải chưa được hỗ trợ tự động — cần mở thủ công.",
  [REASON_CODE.NO_DOWNLOAD_LINK]: "Không tìm thấy đường dẫn tải tệp.",
  [REASON_CODE.SCAN_LIMIT_REACHED]: "Đã đạt giới hạn số trang quét — một số section có thể chưa duyệt hết.",
  [REASON_CODE.NETWORK_ERROR]: "Lỗi kết nối mạng khi truy cập Moodle.",
  [REASON_CODE.DOWNLOAD_INTERRUPTED]: "Quá trình tải bị gián đoạn.",
  [REASON_CODE.USER_CANCELED]: "Lượt tải đã bị hủy.",
  [REASON_CODE.DUPLICATE_SKIPPED]: "Tệp trùng lặp đã được gộp theo vị trí xuất hiện đầu tiên.",
});

/**
 * Check whether a URL is a valid http: or https: URL.
 * @param {string} url
 * @returns {boolean}
 */
export function isSafeHttpUrl(url) {
  if (typeof url !== "string" || !url.trim()) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

/**
 * Redact sensitive query parameters before logging or displaying error URLs.
 * @param {string} url
 * @returns {string}
 */
export function redactUrlForLog(url) {
  if (typeof url !== "string" || !url.trim()) return "";
  try {
    const parsed = new URL(url);
    for (const key of [...parsed.searchParams.keys()]) {
      if (SENSITIVE_QUERY_KEYS.has(key.toLowerCase())) {
        parsed.searchParams.set(key, "REDACTED");
      }
    }
    return parsed.toString();
  } catch {
    return "[invalid-url]";
  }
}

/**
 * Return Vietnamese user-facing explanation for a ReasonCode.
 * @param {string} reasonCode
 * @returns {string}
 */
export function reasonTextVi(reasonCode) {
  return REASON_TEXT_VI[reasonCode] || "Không thể xử lý mục này.";
}

/**
 * Compute status counts across download items.
 * @param {Array<{status: string}>} items
 */
export function computeJobCounts(items = []) {
  const counts = { total: items.length, queued: 0, downloading: 0, completed: 0, failed: 0 };
  for (const item of items) {
    if (item.status === DOWNLOAD_ITEM_STATUS.QUEUED) counts.queued += 1;
    else if (item.status === DOWNLOAD_ITEM_STATUS.DOWNLOADING) counts.downloading += 1;
    else if (item.status === DOWNLOAD_ITEM_STATUS.COMPLETED) counts.completed += 1;
    else if (item.status === DOWNLOAD_ITEM_STATUS.FAILED) counts.failed += 1;
  }
  return counts;
}

/**
 * Derive aggregate job status from item counts.
 * @param {{total: number, queued: number, downloading: number, completed: number, failed: number}} counts
 * @returns {"idle"|"running"|"completed"|"completed_with_errors"}
 */
export function deriveJobStatus(counts) {
  if (!counts || counts.total === 0) return "idle";
  if (counts.queued > 0 || counts.downloading > 0) return "running";
  return counts.failed > 0 ? "completed_with_errors" : "completed";
}
