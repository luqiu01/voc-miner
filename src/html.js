// Turn an HTML page into stable, diffable text: one block of visible text per line.
// No dependencies. It is not a full HTML parser; it only has to be stable from week to week.

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-", hellip: "...", rsquo: "'", lsquo: "'", rdquo: '"', ldquo: '"', copy: "(c)", reg: "(R)", trade: "(TM)", middot: "·", times: "x", euro: "€", pound: "£", yen: "¥" };

export function decodeEntities(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") {
      const code = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    const v = ENTITIES[e.toLowerCase()];
    return v === undefined ? m : v;
  });
}

const DROP = ["script", "style", "noscript", "svg", "template", "iframe", "head"];
const DROP_LAYOUT = ["nav", "footer", "header"];
const BLOCK = /<\/?(p|div|section|article|main|aside|li|ul|ol|tr|td|th|table|h[1-6]|br|hr|dt|dd|dl|blockquote|pre|figure|figcaption|summary|details|button|label|option)\b[^>]*>/gi;

/**
 * @param {string} html
 * @param {{ keepLayout?: boolean, selector?: string }} [opts]
 *   keepLayout: keep nav/header/footer (off by default: menus change often and rarely matter).
 *   selector: "main" or "#id" or ".class" — keep only the first matching element's contents.
 */
export function htmlToText(html, opts = {}) {
  let s = String(html || "");
  s = s.replace(/<!--[\s\S]*?-->/g, " ");
  for (const t of DROP) s = s.replace(new RegExp(`<${t}\\b[\\s\\S]*?<\\/${t}>`, "gi"), " ");
  if (opts.selector) s = pick(s, opts.selector) ?? s;
  if (!opts.keepLayout) for (const t of DROP_LAYOUT) s = s.replace(new RegExp(`<${t}\\b[\\s\\S]*?<\\/${t}>`, "gi"), " ");
  s = s.replace(BLOCK, "\n");
  s = s.replace(/<[^>]+>/g, " ");
  s = decodeEntities(s);
  const lines = s.split("\n").map((l) => l.replace(/[\s ]+/g, " ").trim()).filter(Boolean);
  // Collapse immediate duplicates (responsive pages often render the same text twice).
  const out = [];
  for (const l of lines) if (out[out.length - 1] !== l) out.push(l);
  return out.join("\n");
}

/** Very small selector support: tag, #id, .class. Returns inner HTML of the first match, with nesting handled. */
export function pick(html, selector) {
  let open;
  if (selector.startsWith("#")) open = new RegExp(`<([a-z0-9]+)\\b[^>]*\\bid=["']${esc(selector.slice(1))}["'][^>]*>`, "i");
  else if (selector.startsWith(".")) open = new RegExp(`<([a-z0-9]+)\\b[^>]*\\bclass=["'][^"']*\\b${esc(selector.slice(1))}\\b[^"']*["'][^>]*>`, "i");
  else open = new RegExp(`<(${esc(selector)})\\b[^>]*>`, "i");
  const m = open.exec(html);
  if (!m) return null;
  const tag = m[1].toLowerCase();
  const re = new RegExp(`<(/?)${tag}\\b[^>]*>`, "gi");
  re.lastIndex = m.index + m[0].length;
  let depth = 1, t;
  while ((t = re.exec(html))) {
    if (t[0].endsWith("/>")) continue;
    depth += t[1] ? -1 : 1;
    if (depth === 0) return html.slice(m.index + m[0].length, t.index);
  }
  return html.slice(m.index + m[0].length);
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
