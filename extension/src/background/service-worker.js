import { MSG, REASON_CODE, reasonTextVi } from "../shared/contract.js";
import { scanCourse } from "../moodle/scanner.js";
import { DownloadManager } from "./download-manager.js";
import {
  captureActiveTabSnapshot,
  createTabFetcher,
  isSupportedTabUrl,
} from "./tab-bridge.js";

const manager = new DownloadManager({
  downloadsApi: chrome.downloads,
  storageApi: chrome.storage.local,
  concurrency: 3,
  onStateChange: (state) => {
    chrome.runtime.sendMessage({ type: MSG.STATE_UPDATED, state }).catch(() => {
      // Popup is closed; state is already persisted in chrome.storage.local
    });
  },
});

// Register MV3 download listeners synchronously at top level
chrome.downloads.onDeterminingFilename.addListener((downloadItem, suggest) => {
  manager.handleDeterminingFilename(downloadItem, suggest).catch(() => suggest());
  return true;
});

chrome.downloads.onChanged.addListener((delta) => {
  manager.handleDownloadChanged(delta).catch(() => {});
});

async function handleScanActiveTab(options = {}) {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id || !isSupportedTabUrl(tab.url)) {
    return {
      ok: false,
      reasonCode: REASON_CODE.UNSUPPORTED_PAGE,
      error: reasonTextVi(REASON_CODE.UNSUPPORTED_PAGE),
    };
  }

  const snapshot = await captureActiveTabSnapshot(tab.id);
  const origin = new URL(snapshot.url).origin;
  const fetchPage = createTabFetcher(tab.id, origin);

  const scanResult = await scanCourse({
    entryUrl: snapshot.url,
    entryHtml: snapshot.html,
    entryTitle: snapshot.title,
    fetchPage,
    options: {
      includePhase2: options.includePhase2 !== false,
    },
  });

  await manager.saveScan(scanResult);
  return { ok: true, scan: scanResult };
}

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  (async () => {
    if (!message || typeof message.type !== "string") {
      sendResponse({ ok: false, error: "Invalid message" });
      return;
    }

    if (message.type === MSG.GET_STATE) {
      const state = await manager.init();
      sendResponse({ ok: true, state });
      return;
    }

    if (message.type === MSG.SCAN_ACTIVE_TAB) {
      const res = await handleScanActiveTab(message.options || {});
      sendResponse(res);
      return;
    }

    if (message.type === MSG.START_DOWNLOAD) {
      const res = await manager.startDownload({
        scanId: message.scanId,
        keys: message.keys,
        flattenFolders: message.flattenFolders,
      });
      sendResponse(res);
      return;
    }

    if (message.type === MSG.RETRY_FAILED) {
      const res = await manager.retryFailed({
        jobId: message.jobId,
        keys: message.keys,
      });
      sendResponse(res);
      return;
    }

    sendResponse({ ok: false, error: `Unknown message type: ${message.type}` });
  })().catch((err) => {
    sendResponse({ ok: false, error: err?.message || "Lỗi xử lý trong Service Worker." });
  });

  return true;
});
