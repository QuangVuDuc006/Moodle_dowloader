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
  canonicalizeUrl,
  classifyMoodleUrl,
  extractCourseId,
  isLoginHtml,
  isLoginUrl,
  isMutatingOrUnsafeUrl,
  isSameOrigin,
  resolveUrl,
} from "./url-utils.js";
import { parseInlineFolderTree } from "./resource-parsers.js";

const FILE_EXTENSIONS = new Set([
  "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx",
  "zip", "rar", "7z", "tar", "gz",
  "txt", "csv", "rtf", "odt", "ods", "odp",
  "mp3", "mp4", "m4a", "wav", "png", "jpg", "jpeg",
]);

/**
 * Check if URL or HTML indicates a Moodle course page.
 * @param {string} html
 * @param {string} url
 * @returns {boolean}
 */
export function isMoodleCoursePage(html, url) {
  if (isLoginUrl(url) || isLoginHtml(html)) return false;

  const urlLower = String(url || "").toLowerCase();
  const isCourseUrl = urlLower.includes("/course/view.php") || urlLower.includes("/course/section.php");

  if (typeof html !== "string" || !html) {
    return isCourseUrl;
  }

  const htmlLower = html.toLowerCase();
  const hasCourseBody =
    htmlLower.includes('id="page-course-view-') ||
    htmlLower.includes("id='page-course-view-") ||
    htmlLower.includes("format-topics") ||
    htmlLower.includes("format-weeks") ||
    htmlLower.includes("format-tiles");

  const hasCourseElements =
    htmlLower.includes('class="topics"') ||
    htmlLower.includes('class="weeks"') ||
    htmlLower.includes('class="course-content"') ||
    htmlLower.includes('data-sectionid=') ||
    htmlLower.includes('class="section main');

  return isCourseUrl || hasCourseBody || hasCourseElements;
}

/**
 * Extract course info: id, title, url, origin.
 * @param {HtmlNode} doc
 * @param {string} pageUrl
 * @param {string} [defaultTitle=""]
 * @returns {{ id: string, title: string, url: string, origin: string }}
 */
export function parseCourseInfo(doc, pageUrl, defaultTitle = "") {
  let origin = "";
  try {
    origin = new URL(pageUrl).origin;
  } catch {
    // ignore
  }

  const id = extractCourseId(pageUrl, doc);

  // Extract title: from h1.page-header-headings, header h1, or title
  let title = "";
  const h1 =
    selectFirst(doc, ".page-header-headings h1") ||
    selectFirst(doc, "header h1") ||
    selectFirst(doc, "h1");

  if (h1) {
    title = textContent(h1);
  }

  if (!title) {
    const titleNode = selectFirst(doc, "title");
    if (titleNode) {
      title = textContent(titleNode);
      // Clean up common Moodle prefixes: "Course: ...", "Khóa học: ..."
      title = title.replace(/^(Course:|Khóa học:|Môn học:)\s*/i, "").trim();
      const pipeIndex = title.indexOf("|");
      if (pipeIndex > 0) title = title.slice(0, pipeIndex).trim();
    }
  }

  if (!title) {
    title = defaultTitle || "Moodle Course";
  }

  return {
    id,
    title,
    url: canonicalizeUrl(pageUrl),
    origin,
  };
}

/**
 * Check if an activity element is marked as locked/restricted.
 * @param {HtmlNode} node
 * @returns {boolean}
 */
export function isLockedActivity(node) {
  if (!node || node.type !== "element") return false;

  if (
    hasClass(node, "dimmed") ||
    hasClass(node, "dimmed_text") ||
    hasClass(node, "conditionalhidden")
  ) {
    return true;
  }

  // Check availability info inside this specific activity node
  const avail = selectFirst(node, ".availabilityinfo");
  if (avail) {
    return true;
  }

  // Check if immediate parent or grandparent has dimmed (e.g. li.activity.dimmed when node is inner div)
  let parent = node.parent;
  let depth = 0;
  while (parent && parent.type === "element" && depth < 2) {
    if (
      hasClass(parent, "dimmed") ||
      hasClass(parent, "dimmed_text") ||
      hasClass(parent, "conditionalhidden")
    ) {
      return true;
    }
    parent = parent.parent;
    depth += 1;
  }

  return false;
}

/**
 * Check if an href has a known file extension.
 * @param {string} href
 * @returns {boolean}
 */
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
 * Parse inline file links found in section summaries or labels.
 * @param {HtmlNode} containerNode
 * @param {string} baseUrl
 * @param {string} sectionTitle
 * @returns {Array<object>}
 */
export function parseInlineFiles(containerNode, baseUrl, sectionTitle) {
  const candidates = [];
  if (!containerNode) return candidates;

  const links = select(containerNode, "a[href]");
  for (const link of links) {
    const rawHref = getAttr(link, "href");
    const resolved = resolveUrl(rawHref, baseUrl);
    if (!resolved || !isSameOrigin(resolved, baseUrl) || isMutatingOrUnsafeUrl(resolved)) {
      continue;
    }

    const classification = classifyMoodleUrl(resolved);
    if (classification === "out_of_scope" || classification === "course" || classification === "login") {
      continue;
    }

    const isPluginFile = classification === "pluginfile";
    const isDirectFile = hasFileExtension(resolved);

    if (isPluginFile || isDirectFile) {
      const linkText = textContent(link, { excludeAccesshide: true });
      candidates.push({
        kind: CANDIDATE_KIND.INLINE_FILE,
        status: CANDIDATE_STATUS.READY,
        reasonCode: REASON_CODE.OK,
        title: linkText || "Inline File",
        filename: "",
        sectionTitle,
        subfolderPath: [],
        sourceUrl: resolved,
        downloadUrl: resolved,
        duplicateCount: 0,
      });
    }
  }

  return candidates;
}

/**
 * Parse activities and inline items within a single section.
 * @param {HtmlNode} sectionNode
 * @param {string} baseUrl
 * @param {string} sectionTitle
 * @param {object} [options={}]
 * @returns {{ candidates: Array<object>, separateSectionLinks: Array<object> }}
 */
export function parseSectionContent(sectionNode, baseUrl, sectionTitle, options = {}) {
  const candidates = [];
  const separateSectionLinks = [];
  const includePhase2 = options.includePhase2 !== false;

  // 1. Check for inline files in section summary
  const summaryNodes = select(sectionNode, ".summary, .section-summary");
  for (const summaryNode of summaryNodes) {
    candidates.push(...parseInlineFiles(summaryNode, baseUrl, sectionTitle));
  }

  // 2. Find activities (Moodle 3.x and 4.x)
  const activityNodes = select(sectionNode, ".activity, .activity-item");
  for (const actNode of activityNodes) {
    const actClass = getAttr(actNode, "class") || "";

    // Ignore out-of-scope activities
    if (
      /\bmodtype_(quiz|forum|choice|feedback|chat|workshop|survey|lti)\b/.test(actClass)
    ) {
      continue;
    }

    // Check for label activity with inline content
    if (actClass.includes("modtype_label")) {
      const labelContent = selectFirst(actNode, ".contentwithoutlink") || actNode;
      candidates.push(...parseInlineFiles(labelContent, baseUrl, sectionTitle));
      continue;
    }

    const locked = isLockedActivity(actNode);

    // Check for inline foldertree inside activity
    const inlineFolderTree = selectFirst(actNode, ".foldertree");
    if (inlineFolderTree && actClass.includes("modtype_folder")) {
      const folderTitleNode = selectFirst(actNode, ".instancename") || selectFirst(actNode, "a.aalink");
      const folderTitle = textContent(folderTitleNode, { excludeAccesshide: true }) || "Folder";
      const folderFiles = parseInlineFolderTree(inlineFolderTree, baseUrl, sectionTitle, folderTitle);
      if (locked) {
        for (const item of folderFiles) {
          item.status = CANDIDATE_STATUS.LOCKED;
          item.reasonCode = REASON_CODE.LOCKED_ACTIVITY;
          item.downloadUrl = null;
        }
      }
      candidates.push(...folderFiles);
      continue;
    }

    // Find main link of the activity
    const mainLink =
      selectFirst(actNode, "a.aalink") ||
      selectFirst(actNode, ".activityinstance a") ||
      selectFirst(actNode, "a[href]");

    if (!mainLink) {
      continue;
    }

    const rawHref = getAttr(mainLink, "href");
    const resolvedHref = resolveUrl(rawHref, baseUrl);
    if (!resolvedHref || isMutatingOrUnsafeUrl(resolvedHref)) {
      continue;
    }

    // Extract title (removing .accesshide text like "File", "Tập tin")
    const titleNode = selectFirst(actNode, ".instancename") || mainLink;
    let title = textContent(titleNode, { excludeAccesshide: true });
    if (!title) {
      title = textContent(mainLink, { excludeAccesshide: true });
    }

    const classification = classifyMoodleUrl(resolvedHref);
    if (classification === "out_of_scope") {
      continue;
    }

    // Handle External URL
    const isExternalOrigin = !isSameOrigin(resolvedHref, baseUrl);
    if (classification === "url" || isExternalOrigin || actClass.includes("modtype_url")) {
      candidates.push({
        kind: CANDIDATE_KIND.EXTERNAL_URL,
        status: CANDIDATE_STATUS.EXTERNAL,
        reasonCode: REASON_CODE.EXTERNAL_LINK,
        title: title || "External Resource",
        filename: "",
        sectionTitle,
        subfolderPath: [],
        sourceUrl: resolvedHref,
        downloadUrl: null,
        duplicateCount: 0,
      });
      continue;
    }

    // Handle locked items
    if (locked) {
      const kind =
        classification === "folder" || actClass.includes("modtype_folder")
          ? CANDIDATE_KIND.FOLDER_FILE
          : CANDIDATE_KIND.FILE;
      candidates.push({
        kind,
        status: CANDIDATE_STATUS.LOCKED,
        reasonCode: REASON_CODE.LOCKED_ACTIVITY,
        title: title || "Locked Item",
        filename: "",
        sectionTitle,
        subfolderPath: [],
        sourceUrl: resolvedHref,
        downloadUrl: null,
        duplicateCount: 0,
      });
      continue;
    }

    // Handle File resource (mod/resource)
    if (classification === "resource" || actClass.includes("modtype_resource")) {
      const isDirectDownload = classification === "pluginfile" || hasFileExtension(resolvedHref);
      candidates.push({
        kind: CANDIDATE_KIND.FILE,
        status: isDirectDownload ? CANDIDATE_STATUS.READY : CANDIDATE_STATUS.READY, // will resolve if wrapper
        reasonCode: REASON_CODE.OK,
        title: title || "Resource File",
        filename: "",
        sectionTitle,
        subfolderPath: [],
        sourceUrl: resolvedHref,
        downloadUrl: isDirectDownload ? resolvedHref : null, // null means requires wrapper fetching
        duplicateCount: 0,
      });
      continue;
    }

    // Handle Folder resource (mod/folder)
    if (classification === "folder" || actClass.includes("modtype_folder")) {
      candidates.push({
        kind: CANDIDATE_KIND.FOLDER_FILE,
        status: CANDIDATE_STATUS.READY,
        reasonCode: REASON_CODE.OK,
        title: title || "Folder",
        filename: "",
        sectionTitle,
        subfolderPath: [],
        sourceUrl: resolvedHref,
        downloadUrl: null, // requires folder fetching
        duplicateCount: 0,
      });
      continue;
    }

    // Phase 2: Page, Book, Assignment
    if (includePhase2) {
      if (classification === "page" || actClass.includes("modtype_page")) {
        candidates.push({
          kind: CANDIDATE_KIND.PAGE_ATTACHMENT,
          status: locked ? CANDIDATE_STATUS.LOCKED : CANDIDATE_STATUS.READY,
          reasonCode: locked ? REASON_CODE.LOCKED_ACTIVITY : REASON_CODE.OK,
          title: title || "Page",
          filename: "",
          sectionTitle,
          subfolderPath: [],
          sourceUrl: resolvedHref,
          downloadUrl: null,
          duplicateCount: 0,
        });
        continue;
      }

      if (classification === "book" || actClass.includes("modtype_book")) {
        candidates.push({
          kind: CANDIDATE_KIND.BOOK_ATTACHMENT,
          status: locked ? CANDIDATE_STATUS.LOCKED : CANDIDATE_STATUS.READY,
          reasonCode: locked ? REASON_CODE.LOCKED_ACTIVITY : REASON_CODE.OK,
          title: title || "Book",
          filename: "",
          sectionTitle,
          subfolderPath: [],
          sourceUrl: resolvedHref,
          downloadUrl: null,
          duplicateCount: 0,
        });
        continue;
      }

      if (classification === "assign" || actClass.includes("modtype_assign")) {
        candidates.push({
          kind: CANDIDATE_KIND.ASSIGN_ATTACHMENT,
          status: locked ? CANDIDATE_STATUS.LOCKED : CANDIDATE_STATUS.READY,
          reasonCode: locked ? REASON_CODE.LOCKED_ACTIVITY : REASON_CODE.OK,
          title: title || "Assignment",
          filename: "",
          sectionTitle,
          subfolderPath: [],
          sourceUrl: resolvedHref,
          downloadUrl: null,
          duplicateCount: 0,
        });
        continue;
      }
    }
  }

  // 3. Check for separate section links inside section or navigation
  const navLinks = select(sectionNode, "a[href*='course/view.php'], a[href*='course/section.php']");
  for (const a of navLinks) {
    const raw = getAttr(a, "href");
    const resolved = resolveUrl(raw, baseUrl);
    if (resolved && isSameOrigin(resolved, baseUrl) && !isMutatingOrUnsafeUrl(resolved)) {
      separateSectionLinks.push({
        url: canonicalizeUrl(resolved),
        sectionTitle: textContent(a, { excludeAccesshide: true }) || "",
      });
    }
  }

  return { candidates, separateSectionLinks };
}

/**
 * Parse an entire Moodle course page into course info, candidates, and separate section links.
 * @param {string} html
 * @param {string} pageUrl
 * @param {string} [defaultTitle=""]
 * @param {object} [options={}]
 * @returns {{ course: object, candidates: Array<object>, separateSectionLinks: Array<object> }}
 */
export function parseCoursePage(html, pageUrl, defaultTitle = "", options = {}) {
  const doc = parseHtml(html);
  const course = parseCourseInfo(doc, pageUrl, defaultTitle);

  const candidates = [];
  const separateSectionLinks = [];

  // Identify sections in Moodle 3.x and 4.x
  let sectionNodes = select(doc, "li.section, section.course-section, section.section");

  if (!sectionNodes || sectionNodes.length === 0) {
    // If no explicit section nodes, look for .course-content or fallback to entire doc
    const content = selectFirst(doc, ".course-content") || selectFirst(doc, "#region-main") || doc;
    const parsed = parseSectionContent(content, pageUrl, "Chung", options);
    candidates.push(...parsed.candidates);
    separateSectionLinks.push(...parsed.separateSectionLinks);
  } else {
    let sectionIdx = 0;
    for (const secNode of sectionNodes) {
      // Determine section title
      let secTitle = getAttr(secNode, "data-sectionname") || getAttr(secNode, "aria-label");
      if (!secTitle) {
        const titleNode =
          selectFirst(secNode, ".sectionname") ||
          selectFirst(secNode, ".section-title") ||
          selectFirst(secNode, "h3.section-title") ||
          selectFirst(secNode, "h3");
        if (titleNode) {
          secTitle = textContent(titleNode, { excludeAccesshide: true });
        }
      }

      if (!secTitle || !secTitle.trim()) {
        secTitle = sectionIdx === 0 ? "Chung" : `Mục ${sectionIdx}`;
      }
      secTitle = secTitle.trim();

      const parsed = parseSectionContent(secNode, pageUrl, secTitle, options);
      candidates.push(...parsed.candidates);
      separateSectionLinks.push(...parsed.separateSectionLinks);
      sectionIdx += 1;
    }
  }

  // Also look for course drawer / index section links outside section containers
  const courseIndexLinks = select(doc, ".courseindex-section a[href], .section-item a[href], a.section-link");
  for (const a of courseIndexLinks) {
    const raw = getAttr(a, "href");
    const resolved = resolveUrl(raw, pageUrl);
    if (resolved && isSameOrigin(resolved, pageUrl) && !isMutatingOrUnsafeUrl(resolved)) {
      separateSectionLinks.push({
        url: canonicalizeUrl(resolved),
        sectionTitle: textContent(a, { excludeAccesshide: true }) || "",
      });
    }
  }

  // Filter separate section links to same course ID
  const filteredSectionLinks = [];
  const seenUrls = new Set();
  const currentCanonical = canonicalizeUrl(pageUrl);

  for (const link of separateSectionLinks) {
    if (!link.url || link.url === currentCanonical || seenUrls.has(link.url)) {
      continue;
    }
    const linkCourseId = extractCourseId(link.url);
    if (!course.id || !linkCourseId || linkCourseId === course.id) {
      seenUrls.add(link.url);
      filteredSectionLinks.push(link);
    }
  }

  return {
    course,
    candidates,
    separateSectionLinks: filteredSectionLinks,
  };
}
