import {
  CANDIDATE_STATUS,
  DOWNLOAD_ITEM_STATUS,
  MSG,
  reasonTextVi,
} from "../shared/contract.js";

import {
  PopupModel,
  getFileTypeBadge,
  getSafeCandidateUrl,
} from "./popup-model.js";

// Initialize pure model
const model = new PopupModel();

// DOM Element references
const els = {
  courseSubtitle: document.getElementById("courseSubtitle"),
  includePhase2Check: document.getElementById("includePhase2Check"),
  scanBtn: document.getElementById("scanBtn"),
  liveStatus: document.getElementById("liveStatus"),

  // Job section elements
  jobSection: document.getElementById("jobSection"),
  jobHeading: document.getElementById("jobHeading"),
  jobStatusBadge: document.getElementById("jobStatusBadge"),
  jobPercentText: document.getElementById("jobPercentText"),
  jobProgressBar: document.getElementById("jobProgressBar"),
  jobProgressFill: document.getElementById("jobProgressFill"),
  statQueued: document.getElementById("statQueued"),
  statDownloading: document.getElementById("statDownloading"),
  statCompleted: document.getElementById("statCompleted"),
  statFailed: document.getElementById("statFailed"),
  failedItemsBox: document.getElementById("failedItemsBox"),
  failedItemsList: document.getElementById("failedItemsList"),
  selectAllFailedCheck: document.getElementById("selectAllFailedCheck"),
  retryFailedBtn: document.getElementById("retryFailedBtn"),

  // State panels
  stateIdle: document.getElementById("stateIdle"),
  stateScanning: document.getElementById("stateScanning"),
  stateNonMoodle: document.getElementById("stateNonMoodle"),
  nonMoodleMessage: document.getElementById("nonMoodleMessage"),
  stateEmpty: document.getElementById("stateEmpty"),
  emptyMessage: document.getElementById("emptyMessage"),
  stateError: document.getElementById("stateError"),
  errorMessage: document.getElementById("errorMessage"),

  // Results panel
  stateResults: document.getElementById("stateResults"),
  incompleteWarning: document.getElementById("incompleteWarning"),
  incompleteNoticeText: document.getElementById("incompleteNoticeText"),
  selectAllReadyCheck: document.getElementById("selectAllReadyCheck"),
  selectAllLabelText: document.getElementById("selectAllLabelText"),
  startDownloadBtn: document.getElementById("startDownloadBtn"),
  downloadLayout: document.getElementById("downloadLayout"),
  downloadBtnText: document.getElementById("downloadBtnText"),
  sectionsContainer: document.getElementById("sectionsContainer"),
  otherSection: document.getElementById("otherSection"),
  otherCount: document.getElementById("otherCount"),
  otherItemsContainer: document.getElementById("otherItemsContainer"),
};

/**
 * Announce message to assistive technology via ARIA live region.
 * Strictly uses textContent.
 * @param {string} msg
 */
function announceStatus(msg) {
  if (els.liveStatus) {
    els.liveStatus.textContent = msg;
  }
}

/**
 * Helper to hide all main state panels.
 */
function hideAllStatePanels() {
  els.stateIdle.classList.add("hidden");
  els.stateScanning.classList.add("hidden");
  els.stateNonMoodle.classList.add("hidden");
  els.stateEmpty.classList.add("hidden");
  els.stateError.classList.add("hidden");
  els.stateResults.classList.add("hidden");
}

/**
 * Render file extension badge element using DOM API (no innerHTML).
 * @param {string} filename
 * @param {string} kind
 * @returns {HTMLSpanElement}
 */
function createFileBadge(filename, kind) {
  const badgeText = getFileTypeBadge(filename, kind);
  const badge = document.createElement("span");
  badge.className = "file-badge";
  badge.textContent = badgeText;

  const lower = badgeText.toLowerCase();
  if (["pdf", "docx", "doc", "pptx", "ppt", "xlsx", "xls", "zip", "rar", "link", "locked"].includes(lower)) {
    badge.classList.add(`badge-${lower}`);
  } else {
    badge.classList.add("badge-default");
  }
  return badge;
}

/**
 * Render the download job progress section.
 */
function renderJobView() {
  const jobView = model.getJobView();
  if (!jobView || (!jobView.isRunning && !jobView.isFinished)) {
    els.jobSection.classList.add("hidden");
    return;
  }

  els.jobSection.classList.remove("hidden");
  els.jobHeading.textContent = jobView.courseTitle;
  els.jobPercentText.textContent = `${jobView.progressPercent}%`;

  els.jobProgressBar.setAttribute("aria-valuenow", String(jobView.progressPercent));
  els.jobProgressFill.style.width = `${jobView.progressPercent}%`;

  // Status badge text
  if (jobView.isRunning) {
    els.jobStatusBadge.textContent = "Đang tải";
    els.jobStatusBadge.style.backgroundColor = "var(--color-primary)";
  } else if (jobView.counts.failed > 0) {
    els.jobStatusBadge.textContent = "Có lỗi";
    els.jobStatusBadge.style.backgroundColor = "var(--color-error)";
  } else {
    els.jobStatusBadge.textContent = "Hoàn tất";
    els.jobStatusBadge.style.backgroundColor = "var(--color-success)";
  }

  // Live count pills
  els.statQueued.textContent = `Chờ: ${jobView.counts.queued}`;
  els.statDownloading.textContent = `Đang tải: ${jobView.counts.downloading}`;
  els.statCompleted.textContent = `Xong: ${jobView.counts.completed}`;
  els.statFailed.textContent = `Lỗi: ${jobView.counts.failed}`;

  // Render failed items list if any
  if (jobView.failedItems.length > 0) {
    els.failedItemsBox.classList.remove("hidden");
    els.failedItemsList.replaceChildren();

    els.selectAllFailedCheck.checked = jobView.allFailedSelected;

    for (const item of jobView.failedItems) {
      const li = document.createElement("li");
      li.className = "failed-item-row";

      const check = document.createElement("input");
      check.type = "checkbox";
      check.id = `failed_chk_${item.key}`;
      check.checked = model.selectedFailedKeys.has(item.key);
      check.addEventListener("change", (e) => {
        model.toggleFailedKey(item.key, e.target.checked);
        renderJobView();
      });

      const info = document.createElement("label");
      info.className = "failed-item-info";
      info.setAttribute("for", `failed_chk_${item.key}`);

      const title = document.createElement("span");
      title.className = "failed-item-title";
      title.textContent = item.title || item.displayFilename;

      const reason = document.createElement("span");
      reason.className = "failed-item-reason";
      reason.textContent = item.errorText;

      info.appendChild(title);
      info.appendChild(reason);

      li.appendChild(check);
      li.appendChild(info);
      els.failedItemsList.appendChild(li);
    }

    els.retryFailedBtn.textContent = `Thử lại mục lỗi đã chọn (${jobView.selectedFailedCount})`;
    els.retryFailedBtn.disabled = jobView.selectedFailedCount === 0;
  } else {
    els.failedItemsBox.classList.add("hidden");
  }
}

/**
 * Render the main scan views based on model state.
 */
function renderScanView() {
  const scanView = model.getScanView();
  hideAllStatePanels();

  if (scanView.state === "idle") {
    els.courseSubtitle.textContent = "Sẵn sàng quét tài liệu môn học";
    els.stateIdle.classList.remove("hidden");
    els.scanBtn.disabled = false;
    return;
  }

  if (scanView.state === "scanning") {
    els.courseSubtitle.textContent = "Đang quét môn học...";
    els.stateScanning.classList.remove("hidden");
    els.scanBtn.disabled = true;
    announceStatus("Đang quét tài liệu môn học, vui lòng chờ.");
    return;
  }

  els.scanBtn.disabled = false;

  if (scanView.state === "error") {
    els.courseSubtitle.textContent = "Lỗi khi quét";
    els.errorMessage.textContent = scanView.error || "Không thể quét trang môn học.";
    els.stateError.classList.remove("hidden");
    announceStatus(`Lỗi khi quét: ${scanView.error}`);
    return;
  }

  if (scanView.state === "non_moodle") {
    els.courseSubtitle.textContent = "Không phải trang Moodle";
    els.nonMoodleMessage.textContent = scanView.message || "Vui lòng mở một môn học trên Moodle.";
    els.stateNonMoodle.classList.remove("hidden");
    announceStatus(scanView.message);
    return;
  }

  if (scanView.state === "empty") {
    els.courseSubtitle.textContent = scanView.courseTitle;
    els.emptyMessage.textContent = scanView.message;
    els.stateEmpty.classList.remove("hidden");
    announceStatus("Không tìm thấy tài liệu nào trong môn học này.");
    return;
  }

  if (scanView.state === "ready") {
    els.courseSubtitle.textContent = scanView.courseTitle;
    els.stateResults.classList.remove("hidden");

    // Warnings & Incomplete scan
    if (scanView.isIncomplete || scanView.sectionNotices.length > 0) {
      els.incompleteWarning.classList.remove("hidden");
      const noticeTexts = scanView.sectionNotices.map(
        (n) => (n.sectionTitle ? `[${n.sectionTitle}] ` : "") + (n.message || reasonTextVi(n.reasonCode))
      );
      els.incompleteNoticeText.textContent =
        noticeTexts.length > 0
          ? noticeTexts.join("; ")
          : "Một số phần môn học chưa được quét hết do giới hạn số trang hoặc quyền truy cập.";
    } else {
      els.incompleteWarning.classList.add("hidden");
    }

    // Action bar counts and checkboxes
    els.selectAllReadyCheck.checked = scanView.allReadySelected;
    els.selectAllReadyCheck.indeterminate = scanView.someReadySelected;
    els.selectAllLabelText.textContent = `Chọn tất cả (${scanView.totalReady})`;

    els.downloadBtnText.textContent = `Tải mục đã chọn (${scanView.selectedReadyCount})`;
    els.startDownloadBtn.disabled = scanView.selectedReadyCount === 0;

    // Render grouped downloadable sections
    els.sectionsContainer.replaceChildren();

    for (const section of scanView.sections) {
      if (section.readyItems.length === 0) continue;

      const groupEl = document.createElement("div");
      groupEl.className = "section-group";

      const headerEl = document.createElement("div");
      headerEl.className = "section-header";

      const titleEl = document.createElement("span");
      titleEl.className = "section-title";
      titleEl.textContent = section.sectionTitle;

      const countBadge = document.createElement("span");
      countBadge.className = "section-count-badge";
      countBadge.textContent = `${section.readyItems.length} tệp`;

      headerEl.appendChild(titleEl);
      headerEl.appendChild(countBadge);
      groupEl.appendChild(headerEl);

      const itemsList = document.createElement("div");
      itemsList.className = "items-list";

      for (const item of section.readyItems) {
        const row = document.createElement("div");
        row.className = "candidate-row";

        const chkWrapper = document.createElement("div");
        chkWrapper.className = "candidate-checkbox-wrapper";

        const chk = document.createElement("input");
        chk.type = "checkbox";
        chk.id = `candidate_${item.key}`;
        chk.checked = model.selectedReadyKeys.has(item.key);
        chk.setAttribute("aria-label", `Chọn tệp: ${item.title}`);
        chk.addEventListener("change", (e) => {
          model.toggleReadyKey(item.key, e.target.checked);
          renderScanView();
        });
        chkWrapper.appendChild(chk);

        const details = document.createElement("label");
        details.className = "candidate-details";
        details.setAttribute("for", `candidate_${item.key}`);

        const titleLine = document.createElement("div");
        titleLine.className = "candidate-title-line";

        // File badge
        const badge = createFileBadge(item.filename, item.kind);
        titleLine.appendChild(badge);

        const titleSpan = document.createElement("span");
        titleSpan.className = "candidate-title";
        titleSpan.textContent = item.title;
        titleLine.appendChild(titleSpan);

        // Duplicate badge
        if (item.duplicateCount > 0) {
          const dupBadge = document.createElement("span");
          dupBadge.className = "badge-duplicate";
          dupBadge.textContent = `Trùng lặp (${item.duplicateCount})`;
          titleLine.appendChild(dupBadge);
        }

        details.appendChild(titleLine);

        // Subfolder path or filename meta
        const metaLine = document.createElement("div");
        metaLine.className = "candidate-meta-line";

        if (Array.isArray(item.subfolderPath) && item.subfolderPath.length > 0) {
          const breadcrumb = document.createElement("span");
          breadcrumb.className = "candidate-breadcrumb";
          breadcrumb.textContent = `📁 ${item.subfolderPath.join(" / ")}`;
          metaLine.appendChild(breadcrumb);
        }

        if (item.filename && item.filename !== item.title) {
          const filenameSpan = document.createElement("span");
          filenameSpan.textContent = item.filename;
          metaLine.appendChild(filenameSpan);
        }

        if (metaLine.childNodes.length > 0) {
          details.appendChild(metaLine);
        }

        row.appendChild(chkWrapper);
        row.appendChild(details);
        itemsList.appendChild(row);
      }

      groupEl.appendChild(itemsList);
      els.sectionsContainer.appendChild(groupEl);
    }

    // Render other items (external, locked, manual, error)
    const otherCandidates = [];
    for (const section of scanView.sections) {
      for (const item of section.otherItems) {
        otherCandidates.push(item);
      }
    }

    if (otherCandidates.length > 0) {
      els.otherSection.classList.remove("hidden");
      els.otherCount.textContent = String(otherCandidates.length);
      els.otherItemsContainer.replaceChildren();

      for (const item of otherCandidates) {
        const row = document.createElement("div");
        row.className = "other-item-row";

        const info = document.createElement("div");
        info.className = "other-item-info";

        const titleLine = document.createElement("div");
        titleLine.className = "candidate-title-line";

        const badge = document.createElement("span");
        badge.className = "file-badge";
        if (item.status === CANDIDATE_STATUS.EXTERNAL) {
          badge.textContent = "LIÊN KẾT NGOÀI";
          badge.classList.add("badge-link");
        } else if (item.status === CANDIDATE_STATUS.LOCKED) {
          badge.textContent = "BỊ KHÓA";
          badge.classList.add("badge-locked");
        } else {
          badge.textContent = "THỦ CÔNG";
          badge.classList.add("badge-default");
        }
        titleLine.appendChild(badge);

        const title = document.createElement("span");
        title.className = "other-item-title";
        title.textContent = item.title;
        titleLine.appendChild(title);

        info.appendChild(titleLine);

        const reason = document.createElement("span");
        reason.className = "other-item-reason";
        reason.textContent = reasonTextVi(item.reasonCode);
        info.appendChild(reason);

        row.appendChild(info);

        // Safe external link if available
        const safeUrl = getSafeCandidateUrl(item);
        if (safeUrl) {
          const link = document.createElement("a");
          link.className = "other-item-action";
          link.href = safeUrl;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.textContent = "Mở ↗";
          row.appendChild(link);
        }

        els.otherItemsContainer.appendChild(row);
      }
    } else {
      els.otherSection.classList.add("hidden");
    }

    announceStatus(`Quét hoàn tất: tìm thấy ${scanView.totalReady} tài liệu sẵn sàng tải.`);
  }
}

/**
 * Re-render both scan and job components.
 */
function renderAll() {
  renderJobView();
  renderScanView();
}

// -------------------------------------------------------------
// EVENT HANDLERS
// -------------------------------------------------------------

// 1. Scan active tab button
els.scanBtn.addEventListener("click", () => {
  const includePhase2 = els.includePhase2Check.checked;
  model.setScanning(true);
  renderScanView();

  chrome.runtime.sendMessage(
    {
      type: MSG.SCAN_ACTIVE_TAB,
      options: { includePhase2 },
    },
    (response) => {
      model.setScanning(false);
      if (chrome.runtime.lastError) {
        model.setScanError(chrome.runtime.lastError.message);
      } else if (!response || !response.ok) {
        if (response?.scan) {
          model.setScan(response.scan);
        } else {
          model.setScanError(response?.error || "Không thể quét trang này.");
        }
      } else {
        model.setScan(response.scan);
      }
      renderScanView();
    }
  );
});

// 2. Select / Deselect all ready items
els.selectAllReadyCheck.addEventListener("change", (e) => {
  model.toggleAllReady(e.target.checked);
  renderScanView();
});

// 3. Start download for selected ready items
els.startDownloadBtn.addEventListener("click", () => {
  const selectedKeys = model.getSelectedReadyKeys();
  if (!model.scan || selectedKeys.length === 0) return;

  els.startDownloadBtn.disabled = true;
  announceStatus("Đang bắt đầu tải các tệp đã chọn...");

  chrome.runtime.sendMessage(
    {
      type: MSG.START_DOWNLOAD,
      scanId: model.scan.scanId,
      keys: selectedKeys,
      flattenFolders: els.downloadLayout.value === "flat",
    },
    (response) => {
      els.startDownloadBtn.disabled = false;
      if (chrome.runtime.lastError) {
        announceStatus(`Lỗi khi tải: ${chrome.runtime.lastError.message}`);
      } else if (!response || !response.ok) {
        announceStatus(`Lỗi khi tải: ${response?.error || "Không thể bắt đầu tải."}`);
      } else if (response.job) {
        model.setJob(response.job);
        renderJobView();
        announceStatus(`Đã bắt đầu tải ${response.job.counts.total} tệp.`);
      }
    }
  );
});

// 4. Select / Deselect all failed items
els.selectAllFailedCheck.addEventListener("change", (e) => {
  model.toggleAllFailed(e.target.checked);
  renderJobView();
});

// 5. Retry selected failed items
els.retryFailedBtn.addEventListener("click", () => {
  const selectedFailedKeys = model.getSelectedFailedKeys();
  if (!model.job || selectedFailedKeys.length === 0) return;

  els.retryFailedBtn.disabled = true;
  announceStatus("Đang gửi yêu cầu thử lại...");

  chrome.runtime.sendMessage(
    {
      type: MSG.RETRY_FAILED,
      jobId: model.job.jobId,
      keys: selectedFailedKeys,
    },
    (response) => {
      els.retryFailedBtn.disabled = false;
      if (chrome.runtime.lastError) {
        announceStatus(`Lỗi thử lại: ${chrome.runtime.lastError.message}`);
      } else if (!response || !response.ok) {
        announceStatus(`Lỗi thử lại: ${response?.error || "Không thể thử lại."}`);
      } else if (response.job) {
        model.setJob(response.job);
        renderJobView();
        announceStatus(`Đang thử lại ${response.retried || selectedFailedKeys.length} tệp.`);
      }
    }
  );
});

// -------------------------------------------------------------
// RUNTIME STATE SYNCHRONIZATION
// -------------------------------------------------------------

// Listen for background state updates while popup is open
chrome.runtime.onMessage.addListener((message) => {
  if (message && message.type === MSG.STATE_UPDATED && message.state) {
    if (message.state.lastScan) {
      model.setScan(message.state.lastScan);
    }
    if (message.state.activeJob) {
      model.setJob(message.state.activeJob);
    }
    renderAll();
  }
});

// Initial state load on popup open
chrome.runtime.sendMessage({ type: MSG.GET_STATE }, (response) => {
  if (chrome.runtime.lastError) {
    // If background worker is starting up or unavailable
    return;
  }
  if (response && response.ok && response.state) {
    if (response.state.lastScan) {
      model.setScan(response.state.lastScan);
    }
    if (response.state.activeJob) {
      model.setJob(response.state.activeJob);
    }
    renderAll();
  }
});
