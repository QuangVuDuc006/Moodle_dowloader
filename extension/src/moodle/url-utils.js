import { isSafeHttpUrl } from "../shared/contract.js";
import { getAttr, hasClass, selectFirst } from "./html-parser.js";

const LOGIN_PATH_RE = /(\/login\/|login\/index\.php|\/sso\/|\/cas\/login|\/saml|\/oauth2\/authorize)/i;
const MUTATING_PATH_RE = /\/(logout|delete|remove|edit|submit|enrol|unenrol|switchrole)\.php/i;

const OUT_OF_SCOPE_PATHS = [
  "/mod/quiz/",
  "/mod/forum/",
  "/mod/choice/",
  "/mod/feedback/",
  "/mod/chat/",
  "/mod/workshop/",
  "/grade/",
  "/user/view.php",
  "/user/index.php",
  "/calendar/",
  "/backup/",
];

/**
 * Resolve relative or absolute href against baseUrl.
 * Returns null for invalid, non-http(s), or unsafe schemes.
 * @param {string} href
 * @param {string} baseUrl
 * @returns {string|null}
 */
export function resolveUrl(href, baseUrl) {
  if (typeof href !== "string" || !href.trim()) return null;
  const trimmed = href.trim();
  if (
    trimmed.startsWith("javascript:") ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("vbscript:") ||
    trimmed.startsWith("mailto:")
  ) {
    return null;
  }

  try {
    const resolved = new URL(trimmed, baseUrl);
    if (!isSafeHttpUrl(resolved.toString())) return null;
    return resolved.toString();
  } catch {
    return null;
  }
}

/**
 * Canonicalize URL: strips fragment (#...), preserves search parameters.
 * @param {string} url
 * @returns {string}
 */
export function canonicalizeUrl(url) {
  if (typeof url !== "string" || !url.trim()) return "";
  try {
    const parsed = new URL(url);
    parsed.hash = "";
    return parsed.toString();
  } catch {
    return url.split("#")[0];
  }
}

/**
 * Check if two URLs share the same origin.
 * @param {string} urlA
 * @param {string} urlB
 * @returns {boolean}
 */
export function isSameOrigin(urlA, urlB) {
  try {
    return new URL(urlA).origin === new URL(urlB).origin;
  } catch {
    return false;
  }
}

/**
 * Check if URL points to a Moodle login/SSO endpoint.
 * @param {string} url
 * @returns {boolean}
 */
export function isLoginUrl(url) {
  if (typeof url !== "string" || !url.trim()) return false;
  try {
    const parsed = new URL(url);
    return LOGIN_PATH_RE.test(parsed.pathname) || LOGIN_PATH_RE.test(parsed.href);
  } catch {
    return LOGIN_PATH_RE.test(url);
  }
}

/**
 * Check if HTML content represents a login page (session expired / auth required).
 * @param {string} html
 * @returns {boolean}
 */
export function isLoginHtml(html) {
  if (typeof html !== "string" || !html) return false;
  const lower = html.toLowerCase();
  if (
    lower.includes('id="page-login-index"') ||
    lower.includes("id='page-login-index'") ||
    lower.includes('class="loginbox"') ||
    lower.includes("class='loginbox'") ||
    lower.includes('action="login/index.php"') ||
    lower.includes("action='login/index.php'") ||
    lower.includes('action="/login/index.php"') ||
    lower.includes("action='/login/index.php'")
  ) {
    return true;
  }
  if (
    (lower.includes('name="username"') || lower.includes("name='username'")) &&
    (lower.includes('name="password"') || lower.includes("name='password'"))
  ) {
    return true;
  }
  return false;
}

/**
 * Check if URL could mutate state or represents an unsafe operation.
 * @param {string} url
 * @returns {boolean}
 */
export function isMutatingOrUnsafeUrl(url) {
  if (typeof url !== "string" || !url.trim()) return true;
  const trimmed = url.trim();
  if (
    trimmed.startsWith("javascript:") ||
    trimmed.startsWith("data:") ||
    trimmed.startsWith("mailto:")
  ) {
    return true;
  }

  try {
    const parsed = new URL(url);
    if (MUTATING_PATH_RE.test(parsed.pathname)) return true;
    if (parsed.searchParams.has("sesskey")) return true;
    const action = parsed.searchParams.get("action");
    if (action && (action === "delete" || action === "remove" || action === "edit")) return true;
    return false;
  } catch {
    return true;
  }
}

/**
 * Extract course ID from URL or parsed DOM document.
 * @param {string} url
 * @param {import("./html-parser.js").HtmlNode} [doc]
 * @returns {string}
 */
export function extractCourseId(url, doc) {
  if (typeof url === "string" && url.trim()) {
    try {
      const parsed = new URL(url);
      const idParam = parsed.searchParams.get("id");
      if (idParam && /^\d+$/.test(idParam)) {
        return idParam;
      }
    } catch {
      // ignore
    }
  }

  if (doc) {
    // Check body or html element for data-courseid or course-ID class
    const bodyNode = selectFirst(doc, "body") || doc;
    if (bodyNode) {
      const dataCourseId = getAttr(bodyNode, "data-courseid");
      if (dataCourseId && /^\d+$/.test(dataCourseId)) {
        return dataCourseId;
      }
      const cls = getAttr(bodyNode, "class") || "";
      const match = cls.match(/\bcourse-(\d+)\b/);
      if (match) return match[1];
    }

    // Check hidden input name="id"
    const inputNode = selectFirst(doc, 'input[name="id"]');
    if (inputNode) {
      const val = getAttr(inputNode, "value");
      if (val && /^\d+$/.test(val)) return val;
    }
  }

  return "";
}

/**
 * Classify Moodle URL into resource types.
 * @param {string} url
 * @returns {"course"|"resource"|"folder"|"page"|"book"|"assign"|"url"|"pluginfile"|"login"|"out_of_scope"|"other"}
 */
export function classifyMoodleUrl(url) {
  if (typeof url !== "string" || !url.trim()) return "other";
  try {
    const parsed = new URL(url);
    const p = parsed.pathname.toLowerCase();

    for (const outPath of OUT_OF_SCOPE_PATHS) {
      if (p.includes(outPath)) return "out_of_scope";
    }

    if (p.includes("/login/")) return "login";
    if (p.includes("/mod/resource/view.php")) return "resource";
    if (p.includes("/mod/folder/view.php") || p.includes("/mod/folder/download_folder.php")) return "folder";
    if (p.includes("/mod/page/view.php")) return "page";
    if (p.includes("/mod/book/view.php")) return "book";
    if (p.includes("/mod/assign/view.php")) return "assign";
    if (p.includes("/mod/url/view.php")) return "url";
    if (p.includes("pluginfile.php")) return "pluginfile";
    if (p.includes("/course/view.php") || p.includes("/course/section.php")) return "course";

    return "other";
  } catch {
    return "other";
  }
}
