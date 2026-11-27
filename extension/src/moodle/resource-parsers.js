import { CANDIDATE_KIND, CANDIDATE_STATUS, REASON_CODE } from "../shared/contract.js";
import {
  HtmlNode,
  findAll,
  findFirst,
  getAttr,
  hasClass,
  parseHtml,
  select,
  selectFirst,
  textContent,
} from "./html-parser.js";
import {
  classifyMoodleUrl,
  canonicalizeUrl,
  isLoginHtml,
  isLoginUrl,
  isMutatingOrUnsafeUrl,
  isSameOrigin,
  resolveUrl,
} from "./url-utils.js";

const FILE_EXTENSIONS = new Set([
  "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx",
  "zip", "rar", "7z", "tar", "gz",
  "txt", "csv", "rtf", "odt", "ods", "odp",
  "mp3", "mp4", "m4a", "wav", "png", "jpg", "jpeg",
]);

function hasFileExtension(href) {
  if (!href) return false;
  try {
    const p = new URL(href, "https://example.com").pathname;
    const dot = p.lastIndexOf(".");
    if (dot <= 0 || dot === p.length - 1) return false;
    const ext = p.slice(dot + 1).toLowerCase();
    return FILE_EXTENSIONS.has(ext);
  } catch {
    return false;
  }
}

/**
 * Parse File resource wrapper page (/mod/resource/view.php).
 * Extracts the real downloadable file URL or flags error/no-link.
 * @param {string} html
 * @param {string} pageUrl
 * @returns {{ ok: boolean, downloadUrl?: string, filename?: string, reasonCode?: string, status?: string }}
 */
export function parseFileResourcePage(html, pageUrl) {
  if (isLoginUrl(pageUrl) || isLoginHtml(html)) {
    return {
      ok: false,
      reasonCode: REASON_CODE.SESSION_EXPIRED,
      status: CANDIDATE_STATUS.ERROR,
    };
  }

  const doc = parseHtml(html);

  // 1. Check for .resourceworkaround a
  const workaroundLink = selectFirst(doc, ".resourceworkaround a[href]");
  if (workaroundLink) {
    const rawHref = getAttr(workaroundLink, "href");
    const resolved = resolveUrl(rawHref, pageUrl);
    if (resolved && isSameOrigin(resolved, pageUrl) && !isMutatingOrUnsafeUrl(resolved)) {
      return {
        ok: true,
        downloadUrl: resolved,
        filename: textContent(workaroundLink, { excludeAccesshide: true }),
        status: CANDIDATE_STATUS.READY,
        reasonCode: REASON_CODE.OK,
      };
    }
  }

  // 2. Check for embedded object, embed, or iframe
  const embeddedObj = selectFirst(doc, "object[data], embed[src], iframe[src]");
  if (embeddedObj) {
    const srcAttr = embeddedObj.tag === "object" ? "data" : "src";
    const rawSrc = getAttr(embeddedObj, srcAttr);
    const resolved = resolveUrl(rawSrc, pageUrl);
    if (resolved && isSameOrigin(resolved, pageUrl) && !isMutatingOrUnsafeUrl(resolved)) {
      return {
        ok: true,
        downloadUrl: resolved,
        filename: "",
        status: CANDIDATE_STATUS.READY,
        reasonCode: REASON_CODE.OK,
      };
    }
  }

  // 3. Check for any direct pluginfile.php link or forcedownload link
  const pluginLinks = select(doc, "a[href*='pluginfile.php'], a[href*='forcedownload=1']");
  for (const a of pluginLinks) {
    const rawHref = getAttr(a, "href");
    const resolved = resolveUrl(rawHref, pageUrl);
    if (resolved && isSameOrigin(resolved, pageUrl) && !isMutatingOrUnsafeUrl(resolved)) {
      return {
        ok: true,
        downloadUrl: resolved,
        filename: textContent(a, { excludeAccesshide: true }),
        status: CANDIDATE_STATUS.READY,
        reasonCode: REASON_CODE.OK,
      };
    }
  }

  // 4. No download link found
  return {
    ok: false,
    downloadUrl: null,
    reasonCode: REASON_CODE.NO_DOWNLOAD_LINK,
    status: CANDIDATE_STATUS.MANUAL,
  };
}

/**
 * Walk folder tree DOM structure to collect folder files with subfolder paths.
 * @param {HtmlNode} treeNode
 * @param {string} baseUrl
 * @param {string} sectionTitle
 * @param {string} rootFolderName
 * @returns {Array<object>}
 */
export function parseInlineFolderTree(treeNode, baseUrl, sectionTitle, rootFolderName = "") {
  const candidates = [];
  if (!treeNode) return candidates;

  function walk(node, currentPath) {
    for (const child of node.children) {
      if (child.type !== "element") continue;

      // Check if child is a subfolder node
      const isFolder =
        hasClass(child, "fp-folder") ||
        (child.tag === "li" && hasClass(child, "folder")) ||
        (child.tag === "li" && selectFirst(child, "ul"));

      if (isFolder) {
        // Find folder name
        const nameNode =
          selectFirst(child, ".fp-filename") ||
          selectFirst(child, ".ygtvlabel") ||
          selectFirst(child, "span");
        const folderName = nameNode ? textContent(nameNode, { excludeAccesshide: true }) : "Subfolder";
        const nextPath = [...currentPath, folderName.trim()];

        // Look for content container inside folder
        const contentContainer = selectFirst(child, ".fp-content") || selectFirst(child, "ul") || child;
        walk(contentContainer, nextPath);
        continue;
      }

      // Check if child is a file node
      const isFile =
        hasClass(child, "fp-file") ||
        (child.tag === "li" && selectFirst(child, "a[href]")) ||
        child.tag === "a";

      if (isFile) {
        const link = child.tag === "a" ? child : selectFirst(child, "a[href]");
        if (link) {
          const rawHref = getAttr(link, "href");
          const resolved = resolveUrl(rawHref, baseUrl);
          if (resolved && isSameOrigin(resolved, baseUrl) && !isMutatingOrUnsafeUrl(resolved)) {
            const fileNameNode = selectFirst(child, ".fp-filename") || link;
            const fileTitle = textContent(fileNameNode, { excludeAccesshide: true }) || "File";
            candidates.push({
              kind: CANDIDATE_KIND.FOLDER_FILE,
              status: CANDIDATE_STATUS.READY,
              reasonCode: REASON_CODE.OK,
              title: fileTitle,
              filename: fileTitle,
              sectionTitle,
              subfolderPath: [...currentPath],
              sourceUrl: baseUrl,
              downloadUrl: resolved,
              duplicateCount: 0,
            });
            continue;
          }
        }
      }

      // If generic container (div, ul), continue recursion
      if (child.children && child.children.length > 0) {
        walk(child, currentPath);
      }
    }
  }

  walk(treeNode, []);
  return candidates;
}

/**
 * Parse Folder view page (/mod/folder/view.php).
 * Extracts all folder files, nested subfolders, or ZIP download.
 * @param {string} html
 * @param {string} folderUrl
 * @param {string} sectionTitle
 * @param {string} [folderTitle=""]
 * @returns {{ ok: boolean, candidates: Array<object>, reasonCode?: string, status?: string }}
 */
export function parseFolderPage(html, folderUrl, sectionTitle, folderTitle = "") {
  if (isLoginUrl(folderUrl) || isLoginHtml(html)) {
    return {
      ok: false,
      candidates: [
        {
          kind: CANDIDATE_KIND.FOLDER_FILE,
          status: CANDIDATE_STATUS.ERROR,
          reasonCode: REASON_CODE.SESSION_EXPIRED,
          title: folderTitle || "Folder",
          filename: "",
          sectionTitle,
          subfolderPath: [],
          sourceUrl: folderUrl,
          downloadUrl: null,
          duplicateCount: 0,
        },
      ],
      reasonCode: REASON_CODE.SESSION_EXPIRED,
      status: CANDIDATE_STATUS.ERROR,
    };
  }

  const doc = parseHtml(html);
  const candidates = [];

  // Check for foldertree
  const foldertree = selectFirst(doc, ".foldertree");
  if (foldertree) {
    const parsedFiles = parseInlineFolderTree(foldertree, folderUrl, sectionTitle, folderTitle);
    candidates.push(...parsedFiles);
  }

  // If no files found via foldertree, search for any pluginfile links in the main region
  if (candidates.length === 0) {
    const mainRegion = selectFirst(doc, "#region-main") || selectFirst(doc, ".course-content") || doc;
    const fileLinks = select(mainRegion, "a[href*='pluginfile.php']");
    for (const a of fileLinks) {
      const rawHref = getAttr(a, "href");
      const resolved = resolveUrl(rawHref, folderUrl);
      if (resolved && isSameOrigin(resolved, folderUrl) && !isMutatingOrUnsafeUrl(resolved)) {
        const title = textContent(a, { excludeAccesshide: true }) || "Folder File";
        candidates.push({
          kind: CANDIDATE_KIND.FOLDER_FILE,
          status: CANDIDATE_STATUS.READY,
          reasonCode: REASON_CODE.OK,
          title,
          filename: title,
          sectionTitle,
          subfolderPath: [],
          sourceUrl: folderUrl,
          downloadUrl: resolved,
          duplicateCount: 0,
        });
      }
    }
  }

  // Check for "Download folder" ZIP link or form
  // Case A: Direct GET link <a href="...download_folder.php?id=...">
  const zipLink = selectFirst(doc, "a[href*='download_folder.php']");
  if (zipLink) {
    const rawZipHref = getAttr(zipLink, "href");
    const resolvedZip = resolveUrl(rawZipHref, folderUrl);
    if (resolvedZip && isSameOrigin(resolvedZip, folderUrl) && !isMutatingOrUnsafeUrl(resolvedZip)) {
      // If no files were found, the ZIP is the primary way to download this folder
      if (candidates.length === 0) {
        candidates.push({
          kind: CANDIDATE_KIND.FOLDER_ZIP,
          status: CANDIDATE_STATUS.READY,
          reasonCode: REASON_CODE.OK,
          title: folderTitle ? `${folderTitle} (ZIP)` : "Folder (ZIP)",
          filename: folderTitle ? `${folderTitle}.zip` : "folder.zip",
          sectionTitle,
          subfolderPath: [],
          sourceUrl: folderUrl,
          downloadUrl: resolvedZip,
          duplicateCount: 0,
        });
      }
    }
  }

  // Case B: POST form <form action="...download_folder.php..." method="post">
  const postForm = selectFirst(doc, "form[action*='download_folder.php'][method='post'], form[action*='download_folder.php']");
  if (postForm && candidates.length === 0) {
    const formMethod = (getAttr(postForm, "method") || "post").toLowerCase();
    if (formMethod === "post") {
      candidates.push({
        kind: CANDIDATE_KIND.MANUAL,
        status: CANDIDATE_STATUS.MANUAL,
        reasonCode: REASON_CODE.UNSUPPORTED_FLOW,
        title: folderTitle || "Folder (Yêu cầu xác nhận qua trang)",
        filename: "",
        sectionTitle,
        subfolderPath: [],
        sourceUrl: folderUrl,
        downloadUrl: null,
        duplicateCount: 0,
      });
    }
  }

  // If still completely empty
  if (candidates.length === 0) {
    candidates.push({
      kind: CANDIDATE_KIND.FOLDER_FILE,
      status: CANDIDATE_STATUS.MANUAL,
      reasonCode: REASON_CODE.NO_DOWNLOAD_LINK,
      title: folderTitle || "Empty Folder",
      filename: "",
      sectionTitle,
      subfolderPath: [],
      sourceUrl: folderUrl,
      downloadUrl: null,
      duplicateCount: 0,
    });
  }

  return {
    ok: true,
    candidates,
  };
}

/**
 * Parse Page resource (/mod/page/view.php).
 * Extracts downloadable attachment links inside content area; external links marked EXTERNAL.
 * Full HTML/PDF export of page body is out of scope.
 */
export function parsePage(html, pageUrl, sectionTitle, pageTitle = "") {
  if (isLoginUrl(pageUrl) || isLoginHtml(html)) {
    return { ok: false, candidates: [], reasonCode: REASON_CODE.SESSION_EXPIRED, status: CANDIDATE_STATUS.ERROR };
  }

  const doc = parseHtml(html);
  const candidates = [];
  const content = selectFirst(doc, "#region-main .box.generalbox, #region-main, .box.generalbox, .no-overflow") || doc;
  const links = select(content, "a[href]");

  for (const a of links) {
    const raw = getAttr(a, "href");
    const resolved = resolveUrl(raw, pageUrl);
    if (!resolved || isMutatingOrUnsafeUrl(resolved)) continue;

    const title = textContent(a, { excludeAccesshide: true }) || "Page Attachment";

    if (!isSameOrigin(resolved, pageUrl)) {
      candidates.push({
        kind: CANDIDATE_KIND.EXTERNAL_URL,
        status: CANDIDATE_STATUS.EXTERNAL,
        reasonCode: REASON_CODE.EXTERNAL_LINK,
        title,
        filename: "",
        sectionTitle,
        subfolderPath: [],
        sourceUrl: resolved,
        downloadUrl: null,
        duplicateCount: 0,
      });
      continue;
    }

    const classification = classifyMoodleUrl(resolved);
    if (classification === "pluginfile" || hasFileExtension(resolved)) {
      candidates.push({
        kind: CANDIDATE_KIND.PAGE_ATTACHMENT,
        status: CANDIDATE_STATUS.READY,
        reasonCode: REASON_CODE.OK,
        title,
        filename: title,
        sectionTitle,
        subfolderPath: pageTitle ? [pageTitle] : [],
        sourceUrl: pageUrl,
        downloadUrl: resolved,
        duplicateCount: 0,
      });
    }
  }

  return { ok: true, candidates };
}

/**
 * Parse Book chapter (/mod/book/view.php?id=...&chapterid=...).
 * Extracts chapter attachments and TOC links for the same book.
 */
export function parseBookChapter(html, chapterUrl, sectionTitle, bookTitle = "") {
  if (isLoginUrl(chapterUrl) || isLoginHtml(html)) {
    return { ok: false, candidates: [], chapterLinks: [], reasonCode: REASON_CODE.SESSION_EXPIRED, status: CANDIDATE_STATUS.ERROR };
  }

  const doc = parseHtml(html);
  const candidates = [];

  // Extract chapter title
  const chapTitleNode = selectFirst(doc, ".book_chapter_title, #region-main h2, #region-main h3");
  const chapterTitle = chapTitleNode ? textContent(chapTitleNode, { excludeAccesshide: true }) : "Chapter";

  // Extract downloadable attachments
  const content = selectFirst(doc, ".book_content, #region-main") || doc;
  const links = select(content, "a[href]");
  for (const a of links) {
    const raw = getAttr(a, "href");
    const resolved = resolveUrl(raw, chapterUrl);
    if (!resolved || isMutatingOrUnsafeUrl(resolved)) continue;

    const title = textContent(a, { excludeAccesshide: true }) || "Book Attachment";

    if (!isSameOrigin(resolved, chapterUrl)) {
      candidates.push({
        kind: CANDIDATE_KIND.EXTERNAL_URL,
        status: CANDIDATE_STATUS.EXTERNAL,
        reasonCode: REASON_CODE.EXTERNAL_LINK,
        title,
        filename: "",
        sectionTitle,
        subfolderPath: [],
        sourceUrl: resolved,
        downloadUrl: null,
        duplicateCount: 0,
      });
      continue;
    }

    const classification = classifyMoodleUrl(resolved);
    if (classification === "pluginfile" || hasFileExtension(resolved)) {
      candidates.push({
        kind: CANDIDATE_KIND.BOOK_ATTACHMENT,
        status: CANDIDATE_STATUS.READY,
        reasonCode: REASON_CODE.OK,
        title,
        filename: title,
        sectionTitle,
        subfolderPath: [bookTitle || "Book", chapterTitle],
        sourceUrl: chapterUrl,
        downloadUrl: resolved,
        duplicateCount: 0,
      });
    }
  }

  // Extract TOC links belonging to the SAME book
  const chapterLinks = [];
  let bookId = "";
  try {
    bookId = new URL(chapterUrl).searchParams.get("id") || "";
  } catch {}

  const toc = selectFirst(doc, ".block_book_toc, #book_toc, .book_toc");
  if (toc) {
    const tocLinks = select(toc, "a[href]");
    for (const a of tocLinks) {
      const raw = getAttr(a, "href");
      const resolved = resolveUrl(raw, chapterUrl);
      if (resolved && isSameOrigin(resolved, chapterUrl) && !isMutatingOrUnsafeUrl(resolved)) {
        try {
          const parsed = new URL(resolved);
          if (bookId && parsed.searchParams.get("id") !== bookId) {
            continue; // belongs to another book
          }
          if (parsed.searchParams.has("chapterid")) {
            chapterLinks.push({
              url: canonicalizeUrl(resolved),
              chapterTitle: textContent(a, { excludeAccesshide: true }) || "Chapter",
            });
          }
        } catch {}
      }
    }
  }

  return { ok: true, candidates, chapterLinks };
}

/**
 * Parse Assignment (/mod/assign/view.php).
 * Extracts attachments ONLY from the prompt/intro area.
 * Explicitly excludes student submission and feedback areas.
 */
export function parseAssignment(html, assignUrl, sectionTitle, assignTitle = "") {
  if (isLoginUrl(assignUrl) || isLoginHtml(html)) {
    return { ok: false, candidates: [], reasonCode: REASON_CODE.SESSION_EXPIRED, status: CANDIDATE_STATUS.ERROR };
  }

  const doc = parseHtml(html);
  const candidates = [];

  // Locate prompt/intro area
  const intro = selectFirst(doc, "#intro, .assignintro, #assign_intro");
  if (!intro) {
    return { ok: true, candidates: [] };
  }

  const links = select(intro, "a[href]");
  for (const a of links) {
    const raw = getAttr(a, "href");
    const resolved = resolveUrl(raw, assignUrl);
    if (!resolved || isMutatingOrUnsafeUrl(resolved)) continue;

    const title = textContent(a, { excludeAccesshide: true }) || "Assignment Prompt";

    if (!isSameOrigin(resolved, assignUrl)) {
      candidates.push({
        kind: CANDIDATE_KIND.EXTERNAL_URL,
        status: CANDIDATE_STATUS.EXTERNAL,
        reasonCode: REASON_CODE.EXTERNAL_LINK,
        title,
        filename: "",
        sectionTitle,
        subfolderPath: [],
        sourceUrl: resolved,
        downloadUrl: null,
        duplicateCount: 0,
      });
      continue;
    }

    const classification = classifyMoodleUrl(resolved);
    if (classification === "pluginfile" || hasFileExtension(resolved)) {
      candidates.push({
        kind: CANDIDATE_KIND.ASSIGN_ATTACHMENT,
        status: CANDIDATE_STATUS.READY,
        reasonCode: REASON_CODE.OK,
        title,
        filename: title,
        sectionTitle,
        subfolderPath: assignTitle ? [assignTitle] : [],
        sourceUrl: assignUrl,
        downloadUrl: resolved,
        duplicateCount: 0,
      });
    }
  }

  return { ok: true, candidates };
}
