import {
  CANDIDATE_KIND,
  CANDIDATE_STATUS,
  REASON_CODE,
  isSafeHttpUrl,
  reasonTextVi,
} from "../shared/contract.js";
import {
  extractFilenameFromUrl,
  parseContentDispositionFilename,
} from "../shared/paths.js";
import { isMoodleCoursePage, parseCoursePage } from "./course-parser.js";
import {
  parseAssignment,
  parseBookChapter,
  parseFileResourcePage,
  parseFolderPage,
  parsePage,
} from "./resource-parsers.js";
import {
  canonicalizeUrl,
  classifyMoodleUrl,
  extractCourseId,
  isLoginHtml,
  isLoginUrl,
  isMutatingOrUnsafeUrl,
  isSameOrigin,
} from "./url-utils.js";

/**
 * Scan a Moodle course page and its sub-resources.
 *
 * @param {object} params
 * @param {string} params.entryUrl
 * @param {string} params.entryHtml
 * @param {string} [params.entryTitle=""]
 * @param {Function} [params.fetchPage] - async (url) => ({ status, ok, finalUrl, contentType, contentDisposition, isHtml, html, networkError })
 * @param {object} [params.options={}]
 * @param {number} [params.options.maxPages=60]
 * @param {boolean} [params.options.includePhase2=true]
 * @returns {Promise<object>} ScanResult
 */
export async function scanCourse({
  entryUrl,
  entryHtml,
  entryTitle = "",
  fetchPage = null,
  options = {},
}) {
  const scanId = `scan_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const scannedAt = Date.now();
  const maxPages = typeof options.maxPages === "number" ? Math.max(1, options.maxPages) : 60;

  // 1. Validate if entry page is a Moodle course page
  if (!entryUrl || !isSafeHttpUrl(entryUrl) || !isMoodleCoursePage(entryHtml, entryUrl)) {
    return {
      scanId,
      scannedAt,
      incomplete: false,
      sectionNotices: [
        {
          sectionTitle: "Trang hiện tại",
          reasonCode: REASON_CODE.NOT_MOODLE_COURSE,
          message: reasonTextVi(REASON_CODE.NOT_MOODLE_COURSE),
        },
      ],
      course: {
        id: "",
        title: entryTitle || "Trang hiện tại",
        url: entryUrl || "",
        origin: entryUrl && isSafeHttpUrl(entryUrl) ? new URL(entryUrl).origin : "",
      },
      candidates: [],
    };
  }

  // 2. Parse entry course page
  const mainParsed = parseCoursePage(entryHtml, entryUrl, entryTitle, options);
  const course = mainParsed.course;
  let rawCandidates = [...mainParsed.candidates];
  const sectionNotices = [];
  let incomplete = false;

  // 3. Follow separate section pages
  const visitedUrls = new Set([canonicalizeUrl(entryUrl)]);
  let sectionQueue = [...mainParsed.separateSectionLinks];
  let pagesVisited = 1;

  while (sectionQueue.length > 0) {
    const nextItem = sectionQueue.shift();
    const targetUrl = canonicalizeUrl(nextItem.url);

    if (visitedUrls.has(targetUrl)) {
      continue;
    }

    if (pagesVisited >= maxPages) {
      sectionNotices.push({
        sectionTitle: nextItem.sectionTitle || "Khóa học",
        reasonCode: REASON_CODE.SCAN_LIMIT_REACHED,
        message: reasonTextVi(REASON_CODE.SCAN_LIMIT_REACHED),
      });
      incomplete = true;
      break;
    }

    if (!fetchPage) {
      // Cannot fetch subpages without fetchPage
      break;
    }

    visitedUrls.add(targetUrl);
    pagesVisited += 1;

    try {
      const res = await fetchPage(targetUrl);

      if (!res) {
        sectionNotices.push({
          sectionTitle: nextItem.sectionTitle || "Section",
          reasonCode: REASON_CODE.NETWORK_ERROR,
          message: reasonTextVi(REASON_CODE.NETWORK_ERROR),
        });
        incomplete = true;
        continue;
      }

      if (res.status === 403) {
        sectionNotices.push({
          sectionTitle: nextItem.sectionTitle || "Section",
          reasonCode: REASON_CODE.FORBIDDEN,
          message: reasonTextVi(REASON_CODE.FORBIDDEN),
        });
        incomplete = true;
        continue;
      }

      if (res.status === 404) {
        sectionNotices.push({
          sectionTitle: nextItem.sectionTitle || "Section",
          reasonCode: REASON_CODE.NOT_FOUND,
          message: reasonTextVi(REASON_CODE.NOT_FOUND),
        });
        incomplete = true;
        continue;
      }

      if (isLoginUrl(res.finalUrl) || (res.html && isLoginHtml(res.html))) {
        sectionNotices.push({
          sectionTitle: nextItem.sectionTitle || "Section",
          reasonCode: REASON_CODE.SESSION_EXPIRED,
          message: reasonTextVi(REASON_CODE.SESSION_EXPIRED),
        });
        incomplete = true;
        continue;
      }

      if (!res.ok || res.networkError || !res.html) {
        sectionNotices.push({
          sectionTitle: nextItem.sectionTitle || "Section",
          reasonCode: REASON_CODE.NETWORK_ERROR,
          message: reasonTextVi(REASON_CODE.NETWORK_ERROR),
        });
        incomplete = true;
        continue;
      }

      // Parse fetched section page
      const secParsed = parseCoursePage(res.html, res.finalUrl, course.title, options);
      rawCandidates.push(...secParsed.candidates);

      // Add any new separate section links discovered
      for (const newLink of secParsed.separateSectionLinks) {
        const newCanon = canonicalizeUrl(newLink.url);
        if (!visitedUrls.has(newCanon)) {
          sectionQueue.push(newLink);
        }
      }
    } catch {
      sectionNotices.push({
        sectionTitle: nextItem.sectionTitle || "Section",
        reasonCode: REASON_CODE.NETWORK_ERROR,
        message: reasonTextVi(REASON_CODE.NETWORK_ERROR),
      });
      incomplete = true;
    }
  }

  // 4. Resolve wrapper resources (mod/resource and mod/folder)
  const resolvedCandidates = [];

  for (const cand of rawCandidates) {
    if (cand.status === CANDIDATE_STATUS.LOCKED || cand.status === CANDIDATE_STATUS.EXTERNAL) {
      resolvedCandidates.push(cand);
      continue;
    }

    // Direct download already resolved
    if (cand.downloadUrl) {
      resolvedCandidates.push(cand);
      continue;
    }

    if (!fetchPage) {
      // Cannot resolve wrapper without fetchPage
      resolvedCandidates.push(cand);
      continue;
    }

    const classification = classifyMoodleUrl(cand.sourceUrl);

    // Resolve File wrapper (/mod/resource/view.php)
    if (classification === "resource") {
      try {
        const res = await fetchPage(cand.sourceUrl);
        if (!res) {
          cand.status = CANDIDATE_STATUS.ERROR;
          cand.reasonCode = REASON_CODE.NETWORK_ERROR;
          resolvedCandidates.push(cand);
          continue;
        }

        if (res.status === 403) {
          cand.status = CANDIDATE_STATUS.ERROR;
          cand.reasonCode = REASON_CODE.FORBIDDEN;
          resolvedCandidates.push(cand);
          continue;
        }

        if (res.status === 404) {
          cand.status = CANDIDATE_STATUS.ERROR;
          cand.reasonCode = REASON_CODE.NOT_FOUND;
          resolvedCandidates.push(cand);
          continue;
        }

        // Cross-origin redirect guard
        if (course.origin && res.finalUrl && !isSameOrigin(res.finalUrl, course.origin)) {
          if (isLoginUrl(res.finalUrl)) {
            cand.status = CANDIDATE_STATUS.ERROR;
            cand.reasonCode = REASON_CODE.SESSION_EXPIRED;
          } else {
            cand.kind = CANDIDATE_KIND.EXTERNAL_URL;
            cand.status = CANDIDATE_STATUS.EXTERNAL;
            cand.reasonCode = REASON_CODE.EXTERNAL_LINK;
            cand.downloadUrl = null;
            cand.sourceUrl = res.finalUrl;
          }
          resolvedCandidates.push(cand);
          continue;
        }

        if (isLoginUrl(res.finalUrl) || (res.html && isLoginHtml(res.html))) {
          cand.status = CANDIDATE_STATUS.ERROR;
          cand.reasonCode = REASON_CODE.SESSION_EXPIRED;
          resolvedCandidates.push(cand);
          continue;
        }

        // If the server directly served the binary file
        if (!res.isHtml && res.ok && res.finalUrl) {
          cand.downloadUrl = res.finalUrl;
          const dispoName = parseContentDispositionFilename(res.contentDisposition);
          cand.filename = dispoName || extractFilenameFromUrl(res.finalUrl) || cand.title;
          cand.status = CANDIDATE_STATUS.READY;
          cand.reasonCode = REASON_CODE.OK;
          resolvedCandidates.push(cand);
          continue;
        }

        if (res.html) {
          const wrapperResult = parseFileResourcePage(res.html, res.finalUrl);
          if (wrapperResult.ok && wrapperResult.downloadUrl) {
            if (course.origin && !isSameOrigin(wrapperResult.downloadUrl, course.origin)) {
              cand.kind = CANDIDATE_KIND.EXTERNAL_URL;
              cand.status = CANDIDATE_STATUS.EXTERNAL;
              cand.reasonCode = REASON_CODE.EXTERNAL_LINK;
              cand.downloadUrl = null;
              cand.sourceUrl = wrapperResult.downloadUrl;
            } else {
              cand.downloadUrl = wrapperResult.downloadUrl;
              cand.filename = wrapperResult.filename || extractFilenameFromUrl(wrapperResult.downloadUrl) || cand.title;
              cand.status = CANDIDATE_STATUS.READY;
              cand.reasonCode = REASON_CODE.OK;
            }
          } else {
            cand.status = wrapperResult.status || CANDIDATE_STATUS.MANUAL;
            cand.reasonCode = wrapperResult.reasonCode || REASON_CODE.NO_DOWNLOAD_LINK;
          }
        } else {
          cand.status = CANDIDATE_STATUS.ERROR;
          cand.reasonCode = REASON_CODE.NETWORK_ERROR;
        }
      } catch {
        cand.status = CANDIDATE_STATUS.ERROR;
        cand.reasonCode = REASON_CODE.NETWORK_ERROR;
      }
      resolvedCandidates.push(cand);
      continue;
    }

    // Resolve Folder (/mod/folder/view.php)
    if (classification === "folder") {
      try {
        const res = await fetchPage(cand.sourceUrl);
        if (!res) {
          cand.status = CANDIDATE_STATUS.ERROR;
          cand.reasonCode = REASON_CODE.NETWORK_ERROR;
          resolvedCandidates.push(cand);
          continue;
        }

        if (res.status === 403) {
          cand.status = CANDIDATE_STATUS.ERROR;
          cand.reasonCode = REASON_CODE.FORBIDDEN;
          resolvedCandidates.push(cand);
          continue;
        }

        if (res.status === 404) {
          cand.status = CANDIDATE_STATUS.ERROR;
          cand.reasonCode = REASON_CODE.NOT_FOUND;
          resolvedCandidates.push(cand);
          continue;
        }

        // Cross-origin redirect guard
        if (course.origin && res.finalUrl && !isSameOrigin(res.finalUrl, course.origin)) {
          if (isLoginUrl(res.finalUrl)) {
            cand.status = CANDIDATE_STATUS.ERROR;
            cand.reasonCode = REASON_CODE.SESSION_EXPIRED;
          } else {
            cand.kind = CANDIDATE_KIND.EXTERNAL_URL;
            cand.status = CANDIDATE_STATUS.EXTERNAL;
            cand.reasonCode = REASON_CODE.EXTERNAL_LINK;
            cand.downloadUrl = null;
            cand.sourceUrl = res.finalUrl;
          }
          resolvedCandidates.push(cand);
          continue;
        }

        if (isLoginUrl(res.finalUrl) || (res.html && isLoginHtml(res.html))) {
          cand.status = CANDIDATE_STATUS.ERROR;
          cand.reasonCode = REASON_CODE.SESSION_EXPIRED;
          resolvedCandidates.push(cand);
          continue;
        }

        if (res.html) {
          const folderResult = parseFolderPage(res.html, res.finalUrl, cand.sectionTitle, cand.title);
          if (folderResult.candidates && folderResult.candidates.length > 0) {
            resolvedCandidates.push(...folderResult.candidates);
          } else {
            cand.status = CANDIDATE_STATUS.MANUAL;
            cand.reasonCode = REASON_CODE.NO_DOWNLOAD_LINK;
            resolvedCandidates.push(cand);
          }
        } else {
          cand.status = CANDIDATE_STATUS.ERROR;
          cand.reasonCode = REASON_CODE.NETWORK_ERROR;
          resolvedCandidates.push(cand);
        }
      } catch {
        cand.status = CANDIDATE_STATUS.ERROR;
        cand.reasonCode = REASON_CODE.NETWORK_ERROR;
        resolvedCandidates.push(cand);
      }
      continue;
    }

    // Resolve Page (/mod/page/view.php)
    if (classification === "page" || cand.kind === CANDIDATE_KIND.PAGE_ATTACHMENT) {
      try {
        const res = await fetchPage(cand.sourceUrl);
        if (!res || !res.ok || res.networkError) {
          const code = res?.status === 403 ? REASON_CODE.FORBIDDEN : res?.status === 404 ? REASON_CODE.NOT_FOUND : REASON_CODE.NETWORK_ERROR;
          sectionNotices.push({ sectionTitle: cand.sectionTitle, reasonCode: code, message: reasonTextVi(code) });
          incomplete = true;
          cand.status = CANDIDATE_STATUS.ERROR;
          cand.reasonCode = code;
          resolvedCandidates.push(cand);
          continue;
        }

        if (isLoginUrl(res.finalUrl) || (res.html && isLoginHtml(res.html))) {
          sectionNotices.push({ sectionTitle: cand.sectionTitle, reasonCode: REASON_CODE.SESSION_EXPIRED, message: reasonTextVi(REASON_CODE.SESSION_EXPIRED) });
          incomplete = true;
          cand.status = CANDIDATE_STATUS.ERROR;
          cand.reasonCode = REASON_CODE.SESSION_EXPIRED;
          resolvedCandidates.push(cand);
          continue;
        }

        if (res.html) {
          const pageResult = parsePage(res.html, res.finalUrl, cand.sectionTitle, cand.title);
          if (!pageResult.ok) {
            sectionNotices.push({ sectionTitle: cand.sectionTitle, reasonCode: pageResult.reasonCode, message: reasonTextVi(pageResult.reasonCode) });
            incomplete = true;
            cand.status = CANDIDATE_STATUS.ERROR;
            cand.reasonCode = pageResult.reasonCode;
            resolvedCandidates.push(cand);
            continue;
          }
          if (pageResult.candidates && pageResult.candidates.length > 0) {
            resolvedCandidates.push(...pageResult.candidates);
          }
        }
      } catch {
        sectionNotices.push({ sectionTitle: cand.sectionTitle, reasonCode: REASON_CODE.NETWORK_ERROR, message: reasonTextVi(REASON_CODE.NETWORK_ERROR) });
        incomplete = true;
        cand.status = CANDIDATE_STATUS.ERROR;
        cand.reasonCode = REASON_CODE.NETWORK_ERROR;
        resolvedCandidates.push(cand);
      }
      continue;
    }

    // Resolve Book (/mod/book/view.php)
    if (classification === "book" || cand.kind === CANDIDATE_KIND.BOOK_ATTACHMENT) {
      try {
        const bookVisited = new Set();
        const bookQueue = [cand.sourceUrl];

        while (bookQueue.length > 0) {
          const chapterUrl = bookQueue.shift();
          const canonChap = canonicalizeUrl(chapterUrl);
          if (bookVisited.has(canonChap)) continue;
          bookVisited.add(canonChap);

          if (pagesVisited >= maxPages) {
            sectionNotices.push({ sectionTitle: cand.sectionTitle, reasonCode: REASON_CODE.SCAN_LIMIT_REACHED, message: reasonTextVi(REASON_CODE.SCAN_LIMIT_REACHED) });
            incomplete = true;
            break;
          }
          pagesVisited += 1;

          const res = await fetchPage(chapterUrl);
          if (!res || !res.ok || res.networkError) {
            const code = res?.status === 403 ? REASON_CODE.FORBIDDEN : res?.status === 404 ? REASON_CODE.NOT_FOUND : REASON_CODE.NETWORK_ERROR;
            sectionNotices.push({ sectionTitle: cand.sectionTitle, reasonCode: code, message: reasonTextVi(code) });
            incomplete = true;
            continue;
          }

          if (isLoginUrl(res.finalUrl) || (res.html && isLoginHtml(res.html))) {
            sectionNotices.push({ sectionTitle: cand.sectionTitle, reasonCode: REASON_CODE.SESSION_EXPIRED, message: reasonTextVi(REASON_CODE.SESSION_EXPIRED) });
            incomplete = true;
            continue;
          }

          if (res.html) {
            const chapResult = parseBookChapter(res.html, res.finalUrl, cand.sectionTitle, cand.title);
            if (!chapResult.ok) {
              sectionNotices.push({ sectionTitle: cand.sectionTitle, reasonCode: chapResult.reasonCode, message: reasonTextVi(chapResult.reasonCode) });
              incomplete = true;
              continue;
            }
            if (chapResult.candidates && chapResult.candidates.length > 0) {
              resolvedCandidates.push(...chapResult.candidates);
            }
            if (chapResult.chapterLinks) {
              for (const chLink of chapResult.chapterLinks) {
                const canonNext = canonicalizeUrl(chLink.url);
                if (!bookVisited.has(canonNext)) {
                  bookQueue.push(chLink.url);
                }
              }
            }
          }
        }
      } catch {
        sectionNotices.push({ sectionTitle: cand.sectionTitle, reasonCode: REASON_CODE.NETWORK_ERROR, message: reasonTextVi(REASON_CODE.NETWORK_ERROR) });
        incomplete = true;
      }
      continue;
    }

    // Resolve Assignment (/mod/assign/view.php)
    if (classification === "assign" || cand.kind === CANDIDATE_KIND.ASSIGN_ATTACHMENT) {
      try {
        const res = await fetchPage(cand.sourceUrl);
        if (!res || !res.ok || res.networkError) {
          const code = res?.status === 403 ? REASON_CODE.FORBIDDEN : res?.status === 404 ? REASON_CODE.NOT_FOUND : REASON_CODE.NETWORK_ERROR;
          sectionNotices.push({ sectionTitle: cand.sectionTitle, reasonCode: code, message: reasonTextVi(code) });
          incomplete = true;
          cand.status = CANDIDATE_STATUS.ERROR;
          cand.reasonCode = code;
          resolvedCandidates.push(cand);
          continue;
        }

        if (isLoginUrl(res.finalUrl) || (res.html && isLoginHtml(res.html))) {
          sectionNotices.push({ sectionTitle: cand.sectionTitle, reasonCode: REASON_CODE.SESSION_EXPIRED, message: reasonTextVi(REASON_CODE.SESSION_EXPIRED) });
          incomplete = true;
          cand.status = CANDIDATE_STATUS.ERROR;
          cand.reasonCode = REASON_CODE.SESSION_EXPIRED;
          resolvedCandidates.push(cand);
          continue;
        }

        if (res.html) {
          const assignResult = parseAssignment(res.html, res.finalUrl, cand.sectionTitle, cand.title);
          if (!assignResult.ok) {
            sectionNotices.push({ sectionTitle: cand.sectionTitle, reasonCode: assignResult.reasonCode, message: reasonTextVi(assignResult.reasonCode) });
            incomplete = true;
            cand.status = CANDIDATE_STATUS.ERROR;
            cand.reasonCode = assignResult.reasonCode;
            resolvedCandidates.push(cand);
            continue;
          }
          if (assignResult.candidates && assignResult.candidates.length > 0) {
            resolvedCandidates.push(...assignResult.candidates);
          }
        }
      } catch {
        sectionNotices.push({ sectionTitle: cand.sectionTitle, reasonCode: REASON_CODE.NETWORK_ERROR, message: reasonTextVi(REASON_CODE.NETWORK_ERROR) });
        incomplete = true;
        cand.status = CANDIDATE_STATUS.ERROR;
        cand.reasonCode = REASON_CODE.NETWORK_ERROR;
        resolvedCandidates.push(cand);
      }
      continue;
    }

    resolvedCandidates.push(cand);
  }

  // 5. Deduplication and candidate normalization
  // Specification:
  // "Deduplicate ready items by canonical downloadUrl keeping first appearance in section order and incrementing duplicateCount; preserve two same-name files with DIFFERENT canonical URLs!"
  const seenCanonicalUrls = new Map();
  const normalizedCandidates = [];
  let keyIndex = 1;

  for (const item of resolvedCandidates) {
    // Ensure filename is populated
    if (!item.filename) {
      item.filename = (item.downloadUrl && extractFilenameFromUrl(item.downloadUrl)) || item.title || "document";
    }

    if (item.status === CANDIDATE_STATUS.READY && item.downloadUrl) {
      const canon = canonicalizeUrl(item.downloadUrl);
      if (seenCanonicalUrls.has(canon)) {
        const first = seenCanonicalUrls.get(canon);
        first.duplicateCount = (first.duplicateCount || 0) + 1;
        continue;
      }

      item.key = `cand_${keyIndex++}`;
      item.duplicateCount = 0;
      seenCanonicalUrls.set(canon, item);
      normalizedCandidates.push(item);
    } else {
      item.key = `cand_${keyIndex++}`;
      item.duplicateCount = 0;
      normalizedCandidates.push(item);
    }
  }

  return {
    scanId,
    scannedAt,
    incomplete,
    sectionNotices,
    course,
    candidates: normalizedCandidates,
  };
}
