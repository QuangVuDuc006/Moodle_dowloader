/**
 * Pure JavaScript lightweight HTML parser.
 * Runs in Node 24 and Edge MV3 Service Worker (zero DOM/DOMParser dependencies).
 */

const VOID_ELEMENTS = new Set([
  "area",
  "base",
  "br",
  "col",
  "embed",
  "hr",
  "img",
  "input",
  "link",
  "meta",
  "param",
  "source",
  "track",
  "wbr",
]);

const RAW_TEXT_ELEMENTS = new Set(["script", "style"]);

const NAMED_ENTITIES = {
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
  "&nbsp;": " ",
  "&copy;": "©",
  "&reg;": "®",
  "&trade;": "™",
  "&ndash;": "–",
  "&mdash;": "—",
  "&bull;": "•",
  "&hellip;": "…",
  "&euro;": "€",
  "&pound;": "£",
  "&yen;": "¥",
};

/**
 * Decode HTML entities in text strings.
 * @param {string} text
 * @returns {string}
 */
export function decodeHtmlEntities(text) {
  if (typeof text !== "string" || !text.includes("&")) return text || "";

  return text.replace(
    /&([a-zA-Z0-9]+|#[0-9]{1,7}|#[xX][0-9a-fA-F]{1,6});/g,
    (match, entity) => {
      if (match in NAMED_ENTITIES) {
        return NAMED_ENTITIES[match];
      }
      if (entity.startsWith("#x") || entity.startsWith("#X")) {
        const code = parseInt(entity.slice(2), 16);
        if (!isNaN(code) && code <= 0x10ffff) {
          try {
            return String.fromCodePoint(code);
          } catch {
            return match;
          }
        }
      } else if (entity.startsWith("#")) {
        const code = parseInt(entity.slice(1), 10);
        if (!isNaN(code) && code <= 0x10ffff) {
          try {
            return String.fromCodePoint(code);
          } catch {
            return match;
          }
        }
      }
      return match;
    }
  );
}

/**
 * Node representation for parsed HTML tree.
 */
export class HtmlNode {
  constructor({ type = "element", tag = "", attrs = {}, parent = null, text = "" } = {}) {
    this.type = type; // "element" | "text" | "comment" | "root"
    this.tag = String(tag || "").toLowerCase();
    this.attrs = attrs;
    this.children = [];
    this.parent = parent;
    this.text = text;
  }
}

/**
 * Parse HTML string into an HtmlNode tree.
 * @param {string} html
 * @returns {HtmlNode}
 */
export function parseHtml(html) {
  const root = new HtmlNode({ type: "root", tag: "#document" });
  if (typeof html !== "string" || !html) return root;

  let current = root;
  let pos = 0;
  const len = html.length;

  while (pos < len) {
    // If inside a raw text element (script, style), consume up to the closing tag
    if (current && RAW_TEXT_ELEMENTS.has(current.tag)) {
      const closeTag = `</${current.tag}`;
      const closeIndex = html.toLowerCase().indexOf(closeTag, pos);
      if (closeIndex === -1) {
        // No closing tag found, consume rest as text
        const textContent = html.slice(pos);
        if (textContent) {
          const textNode = new HtmlNode({
            type: "text",
            text: textContent,
            parent: current,
          });
          current.children.push(textNode);
        }
        break;
      } else {
        const textContent = html.slice(pos, closeIndex);
        if (textContent) {
          const textNode = new HtmlNode({
            type: "text",
            text: textContent,
            parent: current,
          });
          current.children.push(textNode);
        }
        const endTagClose = html.indexOf(">", closeIndex);
        pos = endTagClose === -1 ? len : endTagClose + 1;
        current = current.parent || root;
        continue;
      }
    }

    const nextTag = html.indexOf("<", pos);
    if (nextTag === -1) {
      // Remaining text
      const rawText = html.slice(pos);
      if (rawText) {
        current.children.push(
          new HtmlNode({
            type: "text",
            text: decodeHtmlEntities(rawText),
            parent: current,
          })
        );
      }
      break;
    }

    if (nextTag > pos) {
      const rawText = html.slice(pos, nextTag);
      if (rawText) {
        current.children.push(
          new HtmlNode({
            type: "text",
            text: decodeHtmlEntities(rawText),
            parent: current,
          })
        );
      }
      pos = nextTag;
    }

    // Comment: <!-- ... -->
    if (html.startsWith("<!--", pos)) {
      const commentEnd = html.indexOf("-->", pos + 4);
      if (commentEnd === -1) {
        const commentText = html.slice(pos + 4);
        current.children.push(
          new HtmlNode({ type: "comment", text: commentText, parent: current })
        );
        break;
      } else {
        const commentText = html.slice(pos + 4, commentEnd);
        current.children.push(
          new HtmlNode({ type: "comment", text: commentText, parent: current })
        );
        pos = commentEnd + 3;
        continue;
      }
    }

    // Doctype / XML declaration: <!DOCTYPE ...> or <?xml ...>
    if (html.startsWith("<!", pos) || html.startsWith("<?", pos)) {
      const tagEnd = html.indexOf(">", pos);
      pos = tagEnd === -1 ? len : tagEnd + 1;
      continue;
    }

    // End tag: </tag>
    if (html.startsWith("</", pos)) {
      const endTagClose = html.indexOf(">", pos);
      if (endTagClose === -1) break;
      const rawClosingTag = html.slice(pos + 2, endTagClose).trim().toLowerCase();
      const closingTag = rawClosingTag.split(/\s+/)[0];

      // Climb parent chain looking for matching tag
      let node = current;
      while (node && node !== root && node.tag !== closingTag) {
        node = node.parent;
      }
      if (node && node !== root) {
        current = node.parent || root;
      }
      pos = endTagClose + 1;
      continue;
    }

    // Start tag: <tag ...>
    const tagEnd = html.indexOf(">", pos);
    if (tagEnd === -1) {
      // Malformed tag, treat rest as text
      const rawText = html.slice(pos);
      current.children.push(
        new HtmlNode({
          type: "text",
          text: decodeHtmlEntities(rawText),
          parent: current,
        })
      );
      break;
    }

    const tagContent = html.slice(pos + 1, tagEnd);
    pos = tagEnd + 1;

    const isSelfClosing = tagContent.endsWith("/");
    const cleanTagContent = isSelfClosing ? tagContent.slice(0, -1).trim() : tagContent.trim();
    if (!cleanTagContent) continue;

    // Match tag name and attributes
    const firstSpace = cleanTagContent.search(/\s/);
    const tagName = (firstSpace === -1 ? cleanTagContent : cleanTagContent.slice(0, firstSpace)).toLowerCase();
    const rawAttrs = firstSpace === -1 ? "" : cleanTagContent.slice(firstSpace);

    const attrs = parseAttributes(rawAttrs);
    const elemNode = new HtmlNode({
      type: "element",
      tag: tagName,
      attrs,
      parent: current,
    });
    current.children.push(elemNode);

    if (!isSelfClosing && !VOID_ELEMENTS.has(tagName)) {
      current = elemNode;
    }
  }

  return root;
}

/**
 * Parse attributes string into key-value map.
 * @param {string} raw
 * @returns {Record<string, string>}
 */
function parseAttributes(raw) {
  const attrs = {};
  if (!raw || !raw.trim()) return attrs;

  const attrRegex = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  while ((match = attrRegex.exec(raw)) !== null) {
    const name = match[1].toLowerCase();
    const value = match[2] !== undefined ? match[2] : match[3] !== undefined ? match[3] : match[4] !== undefined ? match[4] : "";
    attrs[name] = decodeHtmlEntities(value);
  }
  return attrs;
}

/**
 * Depth-first traversal finding all nodes matching predicate.
 * @param {HtmlNode} node
 * @param {(node: HtmlNode) => boolean} predicate
 * @returns {HtmlNode[]}
 */
export function findAll(node, predicate) {
  const results = [];
  if (!node || !Array.isArray(node.children)) return results;

  function traverse(curr) {
    for (const child of curr.children) {
      if (predicate(child)) {
        results.push(child);
      }
      if (child.children && child.children.length > 0) {
        traverse(child);
      }
    }
  }

  traverse(node);
  return results;
}

/**
 * Find first node matching predicate.
 * @param {HtmlNode} node
 * @param {(node: HtmlNode) => boolean} predicate
 * @returns {HtmlNode|null}
 */
export function findFirst(node, predicate) {
  if (!node || !Array.isArray(node.children)) return null;

  function traverse(curr) {
    for (const child of curr.children) {
      if (predicate(child)) return child;
      if (child.children && child.children.length > 0) {
        const found = traverse(child);
        if (found) return found;
      }
    }
    return null;
  }

  return traverse(node);
}

/**
 * Check if node has given class.
 * @param {HtmlNode} node
 * @param {string} className
 * @returns {boolean}
 */
export function hasClass(node, className) {
  if (!node || !node.attrs || typeof node.attrs.class !== "string") return false;
  const classes = node.attrs.class.trim().split(/\s+/);
  return classes.includes(className);
}

/**
 * Get attribute value from node.
 * @param {HtmlNode} node
 * @param {string} attrName
 * @returns {string|null}
 */
export function getAttr(node, attrName) {
  if (!node || !node.attrs) return null;
  const val = node.attrs[String(attrName).toLowerCase()];
  return val !== undefined ? val : null;
}

/**
 * Extract clean text content from node and descendants, optionally excluding hidden elements.
 * @param {HtmlNode} node
 * @param {{ excludeAccesshide?: boolean }} [opts]
 * @returns {string}
 */
export function textContent(node, opts = {}) {
  if (!node) return "";
  const excludeAccesshide = opts.excludeAccesshide !== false;

  const parts = [];
  function traverse(curr) {
    if (curr.type === "text") {
      parts.push(curr.text);
      return;
    }
    if (curr.type === "element") {
      if (excludeAccesshide && hasClass(curr, "accesshide")) {
        return;
      }
      for (const child of curr.children) {
        traverse(child);
      }
    }
  }

  traverse(node);
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

/**
 * Simple selector matcher supporting:
 * - tag: "a", "div"
 * - class: ".activity", ".modtype_resource"
 * - id: "#section-1"
 * - attr: "[href]", "[data-sectionid]", "[href*='val']", "[href^='val']", "[href$='val']"
 * - compound: "div.activity.modtype_resource", "li.section"
 * - hierarchy: descendant ("ul.topics li.section") and child ("ul > li")
 */
function matchesSimpleSelector(node, selector) {
  if (node.type !== "element") return false;

  const tokens = selector.match(/([a-zA-Z0-9:-]+)|(\.[a-zA-Z0-9_-]+)|(#[a-zA-Z0-9_-]+)|(\[[^\]]+\])/g);
  if (!tokens) return false;

  for (const token of tokens) {
    if (token.startsWith(".")) {
      const cls = token.slice(1);
      if (!hasClass(node, cls)) return false;
    } else if (token.startsWith("#")) {
      const id = token.slice(1);
      if (getAttr(node, "id") !== id) return false;
    } else if (token.startsWith("[")) {
      const inner = token.slice(1, -1).trim();
      if (inner.includes("*=")) {
        const [k, v] = inner.split("*=").map((s) => s.trim().replace(/^["']|["']$/g, ""));
        const val = getAttr(node, k);
        if (!val || !val.includes(v)) return false;
      } else if (inner.includes("^=")) {
        const [k, v] = inner.split("^=").map((s) => s.trim().replace(/^["']|["']$/g, ""));
        const val = getAttr(node, k);
        if (!val || !val.startsWith(v)) return false;
      } else if (inner.includes("$=")) {
        const [k, v] = inner.split("$=").map((s) => s.trim().replace(/^["']|["']$/g, ""));
        const val = getAttr(node, k);
        if (!val || !val.endsWith(v)) return false;
      } else if (inner.includes("=")) {
        const [k, v] = inner.split("=").map((s) => s.trim().replace(/^["']|["']$/g, ""));
        const val = getAttr(node, k);
        if (val !== v) return false;
      } else {
        if (getAttr(node, inner) === null) return false;
      }
    } else {
      if (node.tag !== token.toLowerCase()) return false;
    }
  }

  return true;
}

/**
 * Select all elements matching a selector query.
 * @param {HtmlNode} rootNode
 * @param {string} selector
 * @returns {HtmlNode[]}
 */
export function select(rootNode, selector) {
  if (!rootNode || !selector) return [];

  // Handle comma-separated selector groups
  if (selector.includes(",")) {
    const commaParts = [];
    let cur = "";
    let inBracket = false;
    for (let i = 0; i < selector.length; i++) {
      const ch = selector[i];
      if (ch === "[") inBracket = true;
      else if (ch === "]") inBracket = false;
      if (ch === "," && !inBracket) {
        commaParts.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) commaParts.push(cur.trim());

    if (commaParts.length > 1) {
      const results = [];
      const seen = new Set();
      for (const part of commaParts) {
        const matches = select(rootNode, part);
        for (const m of matches) {
          if (!seen.has(m)) {
            seen.add(m);
            results.push(m);
          }
        }
      }
      return results;
    }
  }

  // Split selector into parts by combinators (space, '>')
  const parts = selector.trim().split(/\s+/);
  if (parts.length === 1) {
    return findAll(rootNode, (n) => matchesSimpleSelector(n, parts[0]));
  }

  let candidates = [rootNode];

  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (part === ">") {
      const nextPart = parts[++i];
      const nextCandidates = [];
      for (const parent of candidates) {
        for (const child of parent.children) {
          if (matchesSimpleSelector(child, nextPart)) {
            nextCandidates.push(child);
          }
        }
      }
      candidates = nextCandidates;
    } else {
      const nextCandidates = [];
      for (const parent of candidates) {
        const matched = findAll(parent, (n) => matchesSimpleSelector(n, part));
        nextCandidates.push(...matched);
      }
      candidates = nextCandidates;
    }
  }

  return candidates;
}

/**
 * Select first element matching selector.
 * @param {HtmlNode} rootNode
 * @param {string} selector
 * @returns {HtmlNode|null}
 */
export function selectFirst(rootNode, selector) {
  const matches = select(rootNode, selector);
  return matches.length > 0 ? matches[0] : null;
}
