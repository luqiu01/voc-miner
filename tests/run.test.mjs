import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { analyze, validateConfig } from "../src/run.js";
import { renderReport, mentionsCSV } from "../src/report.js";

const setup = async () => {
  const dir = await mkdtemp(join(tmpdir(), "voc-test-"));
  await writeFile(join(dir, "fb.csv"), 'text\n"Setup took me two full days, ugh."\n"Setup was slow but support helped."\n"Reports are great, my CFO reads them."\n');
  await writeFile(join(dir, "site.html"), "<main><h1>Set up in minutes</h1><p>Reports your CFO will read.</p></main>");
  return dir;
};
const config = { about: { product: "P" }, sources: [{ type: "csv", path: "fb.csv" }, { type: "json", path: "missing.json" }], site: { path: "site.html" } };

test("config validation", () => {
  assert.throws(() => validateConfig({ sources: [] }), /non-empty/);
  assert.throws(() => validateConfig({ sources: [{ type: "hn" }, { type: "rss" }, { type: "csv" }] }), /needs a query[\s\S]*hn, csv, json or text[\s\S]*needs a path/);
});

test("full run with a model: checks, counts, writes three files, reports source errors", async () => {
  const dir = await setup();
  try {
    const steps = [];
    const ask = async (prompt, step) => {
      steps.push(step);
      if (step === "tag") return { mentions: [
        { id: "F1", kind: "pain", label: "setup is slow", quote: "Setup took me two full days" },
        { id: "F2", kind: "pain", label: "setup is slow", quote: "Setup was slow" },
        { id: "F3", kind: "praise", label: "cfo reads reports", quote: "my CFO reads them" },
        { id: "F3", kind: "praise", label: "invented", quote: "best tool ever made" },
      ] };
      if (step === "group") return { themes: [{ name: "Setup is slow", kind: "pain", summary: "Takes days.", labels: ["L1"] }, { name: "CFO reads reports", kind: "praise", labels: ["L2"] }] };
      assert.match(prompt, /Set up in minutes/);
      return { gaps: [{ theme: "T1", status: "covered", site_quote: "Set up in minutes", note: "Claims fast setup." }, { theme: "T2", status: "covered", site_quote: "Reports your CFO will read." }] };
    };
    const out = join(dir, "out");
    const r = await analyze({ config, baseDir: dir, outDir: out, ask, date: "2026-12-04" });
    assert.deepEqual(steps, ["tag", "group", "gaps"]);
    assert.equal(r.mode, "ai");
    assert.equal(r.counts.items, 3);
    assert.equal(r.counts.dropped, 1);
    assert.equal(r.themes[0].count, 2);
    assert.equal(r.sourceErrors.length, 1);
    const md = await readFile(join(out, "report.md"), "utf8");
    assert.match(md, /### T1\. Setup is slow \(2 of 3\)/);
    assert.match(md, /Your site makes a promise customers dispute[\s\S]*Set up in minutes/);
    assert.match(md, /Small sample: 3/);
    assert.match(md, /dropped by the quote check \(quote not found in the feedback: 1\)/);
    assert.match(md, /Couldn't read missing\.json/);
    assert.equal(JSON.parse(await readFile(join(out, "report.json"), "utf8")).counts.themes, 2);
    assert.match(await readFile(join(out, "mentions.csv"), "utf8"), /^feedback_id,source,url,date,kind,label,quote\nF1,fb\.csv,,,pain,setup is slow,Setup took me two full days\n/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("no key: phrase-only report; model failure midway: partial report", async () => {
  const dir = await setup();
  try {
    const plain = await analyze({ config, baseDir: dir, apiKey: "" });
    assert.equal(plain.mode, "plain");
    assert.match(renderReport(plain), /No model key was set/);

    const ask = async (_p, step) => {
      if (step === "tag") return { mentions: [{ id: "F1", kind: "pain", label: "setup is slow", quote: "Setup took me two full days" }] };
      throw new Error("Claude API 529: overloaded");
    };
    const partial = await analyze({ config, baseDir: dir, ask });
    assert.equal(partial.mode, "partial");
    assert.equal(partial.themes.length, 1);
    assert.match(renderReport(partial), /failed partway \(Claude API 529/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("site fetch failure is reported, analysis continues", async () => {
  const dir = await setup();
  try {
    const r = await analyze({ config: { ...config, site: { url: "https://site.example/" } }, baseDir: dir, apiKey: "", fetch: async () => new Response("", { status: 500 }) });
    assert.match(r.siteError, /HTTP 500/);
    assert.match(renderReport(r), /no gap analysis/);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("no usable feedback is an error that names the failing sources", async () => {
  await assert.rejects(analyze({ config: { sources: [{ type: "csv", path: "nope.csv" }] }, baseDir: tmpdir(), apiKey: "" }), /No usable feedback[\s\S]*nope\.csv/);
});

test("CSV export guards against spreadsheet formula injection", () => {
  const csv = mentionsCSV([{ id: "F1", kind: "pain", label: "l", quote: '=HYPERLINK("x")' }], [{ id: "F1", source: "s", url: null, date: null }]);
  assert.match(csv, /,"'=HYPERLINK\(""x""\)"\n$/);
});

test("report escapes markdown in customer text", () => {
  const md = renderReport({ date: "d", about: {}, mode: "ai", model: "m", counts: { items: 40, dropped: 0 }, sources: { s: 40 }, sourceErrors: [], themes: [{ id: "T1", name: "<script>", kind: "pain", summary: "", count: 1, sources: { s: 1 }, quotes: [{ id: "F1", quote: "*bold* [link](x)", source: "s" }] }], gaps: null, phrases: [], dropped: [] });
  assert.match(md, /\\<script\\>/);
  assert.match(md, /\\\*bold\\\* \\\[link\\\]\(x\)/);
  assert.doesNotMatch(md, /Small sample/);
});
