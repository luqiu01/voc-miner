// Collect customer feedback into one list of items: {id, source, url, date, text}.
// Author names are not kept: the report is about what was said, not who said it.
import { htmlToText } from "./html.js";

/** RFC 4180 CSV: quoted fields, doubled quotes, newlines inside quotes, CRLF. Returns rows of strings. */
export function parseCSV(text) {
  const rows = [];
  let row = [], field = "", inQ = false;
  const s = String(text).replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQ) {
      if (c === '"') { if (s[i + 1] === '"') { field += '"'; i++; } else inQ = false; }
      else field += c;
    } else if (c === '"' && field === "") inQ = true;
    else if (c === ",") { row.push(field); field = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.length > 1 || row[0] !== "") rows.push(row);
      row = [];
    } else field += c;
  }
  if (inQ) throw new Error("CSV has an unclosed quote");
  if (field !== "" || row.length) { row.push(field); rows.push(row); }
  return rows;
}

/**
 * Rows from a CSV with a header. `column` is the text column; `urlColumn`, `dateColumn` optional.
 * Without `column`, picks the first header that looks like free text.
 */
export function itemsFromCSV(text, { column, urlColumn, dateColumn, source = "csv" } = {}) {
  const [header, ...rows] = parseCSV(text);
  if (!header) return [];
  const h = header.map((x) => x.trim().toLowerCase());
  const pickCol = (name) => (name ? h.indexOf(name.toLowerCase()) : -1);
  let ti = pickCol(column);
  if (column && ti < 0) throw new Error(`CSV has no column "${column}". Columns: ${header.join(", ")}`);
  if (ti < 0) ti = h.findIndex((x) => /^(text|review|comment|feedback|body|response|answer|content|message)s?$/.test(x));
  if (ti < 0) throw new Error(`Couldn't tell which CSV column holds the feedback. Set "column". Columns: ${header.join(", ")}`);
  const ui = pickCol(urlColumn), di = pickCol(dateColumn);
  return rows.map((r) => ({ source, url: ui >= 0 ? r[ui] || null : null, date: di >= 0 ? r[di] || null : null, text: (r[ti] || "").trim() }));
}

/** A JSON array of strings or objects with a text-like field. */
export function itemsFromJSON(data, { field, source = "json" } = {}) {
  if (!Array.isArray(data)) throw new Error("JSON input must be an array");
  return data.map((d) => {
    if (typeof d === "string") return { source, url: null, date: null, text: d.trim() };
    const text = field ? d[field] : d.text ?? d.review ?? d.comment ?? d.body ?? d.content;
    return { source, url: d.url || null, date: d.date || d.created_at || null, text: String(text || "").trim() };
  });
}

/**
 * Hacker News comments matching a query, via the public Algolia API (no key).
 * @param {{query: string, limit?: number, since?: string}} q  since: YYYY-MM-DD
 */
export async function itemsFromHN({ query, limit = 100, since }, { fetch: f = globalThis.fetch } = {}) {
  const out = [];
  const per = Math.min(100, limit);
  for (let page = 0; out.length < limit && page < 10; page++) {
    const params = new URLSearchParams({ query, tags: "comment", hitsPerPage: String(per), page: String(page) });
    if (since) params.set("numericFilters", `created_at_i>${Math.floor(Date.parse(since) / 1000)}`);
    const r = await f(`https://hn.algolia.com/api/v1/search_by_date?${params}`, { headers: { "user-agent": "voc-miner/1.0 (+https://github.com/luqiu01/voc-miner)" } });
    if (!r.ok) throw new Error(`Hacker News search failed: HTTP ${r.status}`);
    const data = await r.json();
    for (const h of data.hits || []) {
      const text = htmlToText(h.comment_text || "", { keepLayout: true }).replace(/\n+/g, " ");
      if (text) out.push({ source: `hn:${query}`, url: `https://news.ycombinator.com/item?id=${h.objectID}`, date: (h.created_at || "").slice(0, 10) || null, text });
    }
    if (!data.hits?.length || page + 1 >= (data.nbPages || 1)) break;
  }
  return out.slice(0, limit);
}

/**
 * Clean up and number items: drop empty, very short and duplicate texts, cap length, assign F1..Fn.
 * Contact details are removed from the text before it goes anywhere.
 */
export function prepare(items, { minChars = 20, maxChars = 2000, max = 400 } = {}) {
  const seen = new Set();
  const out = [];
  for (const it of items) {
    const text = scrub(String(it.text || "")).replace(/\s+/g, " ").trim();
    if (text.length < minChars) continue;
    const key = text.toLowerCase().replace(/[^a-z0-9]+/g, "");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...it, text: text.length > maxChars ? text.slice(0, maxChars) + "..." : text });
    if (out.length >= max) break;
  }
  return out.map((it, i) => ({ id: "F" + (i + 1), ...it }));
}

/** Remove emails and phone numbers. */
export function scrub(s) {
  return s
    .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[email]")
    .replace(/(?<![\w$])(\+?\d[\d\s().-]{8,}\d)(?![\w%])/g, (m) => (m.replace(/\D/g, "").length >= 9 ? "[phone]" : m));
}
