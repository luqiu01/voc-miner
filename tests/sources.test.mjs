import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCSV, itemsFromCSV, itemsFromJSON, itemsFromHN, prepare, scrub } from "../src/sources.js";

test("CSV: quotes, doubled quotes, newlines in quotes, CRLF, BOM, blank lines", () => {
  const csv = '﻿a,b\r\n"x, y","he said ""hi"""\r\n\r\n"multi\nline",2\n';
  assert.deepEqual(parseCSV(csv), [["a", "b"], ["x, y", 'he said "hi"'], ["multi\nline", "2"]]);
  assert.throws(() => parseCSV('a\n"open'), /unclosed/);
});

test("CSV items: explicit column, guessed column, helpful errors", () => {
  const csv = "id,Review,link\n1,Great tool,https://x\n";
  assert.deepEqual(itemsFromCSV(csv, { column: "review", urlColumn: "link", source: "s" }), [{ source: "s", url: "https://x", date: null, text: "Great tool" }]);
  assert.equal(itemsFromCSV(csv)[0].text, "Great tool");
  assert.throws(() => itemsFromCSV(csv, { column: "nope" }), /Columns: id, Review, link/);
  assert.throws(() => itemsFromCSV("id,score\n1,5\n"), /Set "column"/);
});

test("JSON items: strings, objects, custom field", () => {
  assert.deepEqual(itemsFromJSON(["hello there"]).map((x) => x.text), ["hello there"]);
  assert.equal(itemsFromJSON([{ comment: "c", url: "u" }])[0].url, "u");
  assert.equal(itemsFromJSON([{ answer: "a" }], { field: "answer" })[0].text, "a");
  assert.throws(() => itemsFromJSON({}), /array/);
});

test("prepare: drops short, duplicate and empty items, numbers them, caps", () => {
  const out = prepare([{ text: "too short" }, { text: "This is long enough to keep." }, { text: "this is LONG enough to keep!" }, { text: "Another useful piece of feedback." }], { max: 10 });
  assert.deepEqual(out.map((x) => [x.id, x.text]), [["F1", "This is long enough to keep."], ["F2", "Another useful piece of feedback."]]);
  assert.equal(prepare([{ text: "x".repeat(50) }], { maxChars: 30 })[0].text.length, 33);
});

test("scrub removes emails and phone numbers but keeps prices, years and versions", () => {
  assert.equal(scrub("mail me at a.b+c@d.co.uk or call +1 (415) 555-0100"), "mail me at [email] or call [phone]");
  assert.equal(scrub("Paid $1,200 in 2025 on v2.10.3, about 20-30 invoices"), "Paid $1,200 in 2025 on v2.10.3, about 20-30 invoices");
});

test("Hacker News: maps hits, pages until limit, strips HTML, reports errors", async () => {
  const calls = [];
  const f = async (url) => {
    calls.push(new URL(url));
    const page = Number(new URL(url).searchParams.get("page"));
    const hits = page === 0
      ? [{ objectID: "1", created_at: "2026-11-01T00:00:00Z", comment_text: "<p>We use <i>Clay</i> &amp; it&#x27;s great</p>", author: "pg" }, { objectID: "2", comment_text: "" }]
      : [{ objectID: "3", created_at: "2026-11-02T00:00:00Z", comment_text: "Second page" }];
    return new Response(JSON.stringify({ hits, nbPages: 2 }));
  };
  const items = await itemsFromHN({ query: "clay", limit: 3, since: "2026-01-01" }, { fetch: f });
  assert.deepEqual(items.map((i) => i.text), ["We use Clay & it's great", "Second page"]);
  assert.equal(items[0].url, "https://news.ycombinator.com/item?id=1");
  assert.equal(items[0].date, "2026-11-01");
  assert.equal(items[0].author, undefined, "authors are not kept");
  assert.equal(calls[0].searchParams.get("tags"), "comment");
  assert.match(calls[0].searchParams.get("numericFilters"), /^created_at_i>\d+$/);
  await assert.rejects(itemsFromHN({ query: "x" }, { fetch: async () => new Response("", { status: 503 }) }), /HTTP 503/);
});
