import { isSafeHttpUrl, redactUrlForLog } from "../shared/contract.js";

const MUTATING_PATH_RE = /\/(logout|delete|remove|edit|submit|enrol|unenrol)\.php/i;

/**
 * Check whether a browser tab URL is a supported http(s) page.
 * @param {string} url
 * @returns {boolean}
 */
export function isSupportedTabUrl(url) {
  return isSafeHttpUrl(url);
}

/**
 * Capture the active tab's URL, title, and DOM outerHTML via scripting.executeScript.
 * @param {number} tabId
 */
export async function captureActiveTabSnapshot(tabId) {
  const results = await chrome.scripting.executeScript({
    target: { tabId },
    func: () => ({
      url: location.href,
      title: document.title || "",
      html: (document.documentElement?.outerHTML || "").slice(0, 8 * 1024 * 1024),
    }),
  });

  const payload = results?.[0]?.result;
  if (!payload || !payload.url) {
    throw new Error("Không thể đọc nội dung trang hiện tại.");
  }
  return payload;
}

/**
 * Create a same-origin fetchPage(url) helper executing inside the active Moodle tab
 * so it uses the browser's active session without reading cookies or tokens.
 * @param {number} tabId
 * @param {string} expectedOrigin
 */
export function createTabFetcher(tabId, expectedOrigin) {
  return async function fetchPage(targetUrl) {
    if (!isSafeHttpUrl(targetUrl)) {
      throw new Error(`URL không hợp lệ: ${redactUrlForLog(targetUrl)}`);
    }
    const parsed = new URL(targetUrl);
    if (parsed.origin !== expectedOrigin) {
      throw new Error(`Từ chối truy cập ngoài origin: ${parsed.origin}`);
    }
    if (MUTATING_PATH_RE.test(parsed.pathname) || parsed.searchParams.has("sesskey")) {
      throw new Error(`Từ chối URL có khả năng thay đổi trạng thái: ${redactUrlForLog(targetUrl)}`);
    }

    const results = await chrome.scripting.executeScript({
      target: { tabId },
      args: [targetUrl],
      func: async (url) => {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        try {
          const res = await fetch(url, {
            credentials: "same-origin",
            redirect: "follow",
            signal: controller.signal,
          });
          const contentType = (res.headers.get("content-type") || "").toLowerCase();
          const contentDisposition = res.headers.get("content-disposition") || "";
          const isHtml =
            contentType.includes("text/html") || contentType.includes("application/xhtml+xml");

          let html = null;
          if (isHtml) {
            html = (await res.text()).slice(0, 2 * 1024 * 1024);
          } else {
            await res.body?.cancel?.();
          }

          return {
            status: res.status,
            ok: res.ok,
            finalUrl: res.url || url,
            contentType,
            contentDisposition,
            isHtml,
            html,
          };
        } catch (err) {
          return {
            status: 0,
            ok: false,
            finalUrl: url,
            contentType: "",
            contentDisposition: "",
            isHtml: false,
            html: null,
            networkError: err?.name === "AbortError" ? "Timeout" : String(err?.message || err),
          };
        } finally {
          clearTimeout(timer);
        }
      },
    });

    const response = results?.[0]?.result;
    if (!response) {
      return {
        status: 0,
        ok: false,
        finalUrl: targetUrl,
        contentType: "",
        contentDisposition: "",
        isHtml: false,
        html: null,
        networkError: "Không nhận được phản hồi từ tab.",
      };
    }
    return response;
  };
}
