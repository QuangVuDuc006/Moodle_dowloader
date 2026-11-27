const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
const GENERIC_MOODLE_FILENAMES = new Set([
  "view.php",
  "index.php",
  "download_folder.php",
  "pluginfile.php",
  "download",
]);

/**
 * Split filename into { stem, ext } without inventing extensions for dotfiles or extensionless files.
 * @param {string} name
 * @returns {{ stem: string, ext: string }}
 */
export function splitFilename(name) {
  const raw = String(name || "").trim();
  const lastDot = raw.lastIndexOf(".");
  if (lastDot <= 0 || lastDot === raw.length - 1) {
    return { stem: raw, ext: "" };
  }
  const ext = raw.slice(lastDot);
  // Treat unreasonably long or whitespace-containing suffixes as part of stem, not an extension
  if (ext.length > 16 || /\s/.test(ext)) {
    return { stem: raw, ext: "" };
  }
  return { stem: raw.slice(0, lastDot), ext };
}

/**
 * Sanitize a single Windows path segment (folder name or file name).
 * @param {string} name
 * @param {string} [fallback="Untitled"]
 * @param {number} [maxLen=80]
 * @param {boolean} [isFilename=false]
 * @returns {string}
 */
export function sanitizeSegment(name, fallback = "Untitled", maxLen = 80, isFilename = false) {
  let cleaned = String(name || "")
    .replace(/[\x00-\x1f\x7f]/g, " ")
    .replace(/[<>:"/\\|?*]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/g, "");

  if (!cleaned || cleaned === "." || cleaned === "..") {
    cleaned = fallback;
  }

  if (isFilename) {
    let { stem, ext } = splitFilename(cleaned);
    stem = stem.replace(/[. ]+$/g, "");
    if (!stem || stem === "." || stem === "..") stem = fallback;
    if (WINDOWS_RESERVED.test(stem.split(".")[0])) stem = `_${stem}`;
    const maxStemLen = Math.max(8, maxLen - ext.length);
    if (stem.length > maxStemLen) {
      stem = stem.slice(0, maxStemLen).replace(/[. ]+$/g, "") || fallback;
    }
    return `${stem}${ext}`;
  }

  if (WINDOWS_RESERVED.test(cleaned)) {
    cleaned = `_${cleaned}`;
  }
  if (cleaned.length > maxLen) {
    cleaned = cleaned.slice(0, maxLen).replace(/[. ]+$/g, "") || fallback;
  }
  return cleaned;
}

/**
 * Parse Content-Disposition header (RFC 5987 filename*= and filename="...") safely.
 * @param {string|null|undefined} headerValue
 * @returns {string|null}
 */
export function parseContentDispositionFilename(headerValue) {
  if (typeof headerValue !== "string" || !headerValue.trim()) return null;

  // Prefer RFC 5987 filename*=UTF-8''...
  const starMatch = headerValue.match(/filename\*\s*=\s*(?:UTF-8''|utf-8''|)([^;\r\n]+)/i);
  if (starMatch) {
    const raw = starMatch[1].trim().replace(/^"(.*)"$/, "$1");
    try {
      const decoded = decodeURIComponent(raw);
      const base = decoded.split(/[\\/]/).pop()?.trim();
      if (base) return base;
    } catch {
      const base = raw.split(/[\\/]/).pop()?.trim();
      if (base) return base;
    }
  }

  const plainMatch = headerValue.match(/filename\s*=\s*"([^"]+)"|filename\s*=\s*([^;\r\n]+)/i);
  if (plainMatch) {
    const raw = (plainMatch[1] || plainMatch[2] || "").trim();
    const base = raw.split(/[\\/]/).pop()?.trim();
    if (base) return base;
  }

  return null;
}

/**
 * Extract decoded basename from a URL path, ignoring generic Moodle PHP endpoints.
 * @param {string} url
 * @returns {string|null}
 */
export function extractFilenameFromUrl(url) {
  if (typeof url !== "string" || !url.trim()) return null;
  try {
    const parsed = new URL(url);
    const segments = parsed.pathname.split("/").filter(Boolean);
    if (segments.length === 0) return null;
    const rawLast = segments[segments.length - 1];
    let decoded = rawLast;
    try {
      decoded = decodeURIComponent(rawLast);
    } catch {
      // keep rawLast if malformed percent-encoding
    }
    if (!decoded || GENERIC_MOODLE_FILENAMES.has(decoded.toLowerCase())) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

/**
 * Build a Windows-safe relative path under Edge's Downloads folder:
 * <Course>/<Section>/[subfolders/]<Filename> or <Course - Tất cả tài liệu>/<Filename>
 */
export function buildRelativeDownloadPath({
  courseTitle,
  sectionTitle,
  subfolderPath = [],
  flattenFolders = false,
  filename,
  fallbackTitle = "document",
}) {
  const courseSeg = sanitizeSegment(courseTitle, "Moodle Course", 50, false);
  const dirParts = [courseSeg];
  if (flattenFolders) {
    dirParts[0] += " - Tất cả tài liệu";
  } else {
    const sectionSeg = sanitizeSegment(sectionTitle, "General", 45, false);
    const subSegs = (Array.isArray(subfolderPath) ? subfolderPath : [])
      .filter(Boolean)
      .slice(0, 4)
      .map((part) => sanitizeSegment(part, "Folder", 30, false));
    dirParts.push(sectionSeg, ...subSegs);
  }
  const dirLen = dirParts.join("/").length + 1;
  const maxFileLen = Math.max(24, Math.min(80, 180 - dirLen));
  const fileSeg = sanitizeSegment(filename || fallbackTitle, "document", maxFileLen, true);

  return [...dirParts, fileSeg].join("/");
}

/**
 * Ensure relative path is unique within a job (case-insensitive on Windows).
 * @param {string} desiredPath
 * @param {Set<string>} usedPathsLower
 * @returns {string}
 */
export function allocateUniquePath(desiredPath, usedPathsLower) {
  const normalized = desiredPath.replace(/\\/g, "/");
  if (!usedPathsLower.has(normalized.toLowerCase())) {
    usedPathsLower.add(normalized.toLowerCase());
    return normalized;
  }

  const lastSlash = normalized.lastIndexOf("/");
  const dir = lastSlash >= 0 ? normalized.slice(0, lastSlash + 1) : "";
  const file = lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;
  const { stem, ext } = splitFilename(file);

  let counter = 2;
  while (counter < 10000) {
    const candidate = `${dir}${stem} (${counter})${ext}`;
    if (!usedPathsLower.has(candidate.toLowerCase())) {
      usedPathsLower.add(candidate.toLowerCase());
      return candidate;
    }
    counter += 1;
  }
  const fallback = `${dir}${stem} (${Date.now()})${ext}`;
  usedPathsLower.add(fallback.toLowerCase());
  return fallback;
}
