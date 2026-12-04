// One analysis, end to end. Every network and model call is injectable for tests.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join, resolve, dirname } from "node:path";
import { itemsFromCSV, itemsFromJSON, itemsFromHN, prepare } from "./sources.js";
import { htmlToText } from "./html.js";
import { askClaudeJSON, MODEL } from "./claude.js";
import { tagPrompt, checkMentions, labelTable, groupPrompt, buildThemes, themesFromLabels, gapPrompt, checkGaps, phrases } from "./mine.js";
import { renderReport, mentionsCSV } from "./report.js";

export function validateConfig(c) {
  const errs = [];
  if (!c || !Array.isArray(c.sources) || !c.sources.length) errs.push('config needs a non-empty "sources" list');
  for (const [i, s] of (c?.sources || []).entries()) {
    if (!["hn", "csv", "json", "text"].includes(s.type)) errs.push(`sources[${i}].type must be hn, csv, json or text`);
    if (s.type === "hn" && !s.query) errs.push(`sources[${i}] (hn) needs a query`);
    if (s.type !== "hn" && !s.path) errs.push(`sources[${i}] (${s.type}) needs a path`);
  }
  if (c?.site && !c.site.url && !c.site.path) errs.push("site needs a url or a path");
  if (errs.length) throw new Error("Invalid config:\n- " + errs.join("\n- "));
  return c;
}

/**
 * @param {object} o
 * @param {object} o.config
 * @param {string} o.baseDir   paths in the config are relative to this
 * @param {string} [o.outDir]
 * @param {typeof fetch} [o.fetch]        for Hacker News and the site
 * @param {(prompt: string, step: string) => Promise<any>} [o.ask]  model call returning parsed JSON
 * @param {string} [o.apiKey]
 * @param {(m: string) => void} [o.log]
 * @param {string} [o.date]
 */
export async function analyze({ config, baseDir = ".", outDir, fetch: f = globalThis.fetch, ask, apiKey = process.env.ANTHROPIC_API_KEY, log = () => {}, date = new Date().toISOString().slice(0, 10) }) {
  validateConfig(config);
  const about = config.about || {};
  const sourceErrors = [];
  let raw = [];
  for (const s of config.sources) {
    const label = s.type === "hn" ? `Hacker News: "${s.query}"` : s.path;
    try {
      let got;
      if (s.type === "hn") got = await itemsFromHN(s, { fetch: f });
      else {
        const text = await readFile(resolve(baseDir, s.path), "utf8");
        const source = s.name || s.path.split("/").pop();
        if (s.type === "csv") got = itemsFromCSV(text, { ...s, source });
        else if (s.type === "json") got = itemsFromJSON(JSON.parse(text), { ...s, source });
        else got = text.split(/\n\s*\n/).map((t) => ({ source, url: null, date: null, text: t }));
      }
      log(`${label}: ${got.length} items`);
      raw = raw.concat(got);
    } catch (e) {
      sourceErrors.push({ source: label, error: e.message });
      log(`${label}: ${e.message}`);
    }
  }
  const items = prepare(raw, config.limits || {});
  if (!items.length) throw new Error("No usable feedback found." + (sourceErrors.length ? " Errors: " + sourceErrors.map((e) => `${e.source}: ${e.error}`).join("; ") : ""));

  let siteText = null, siteError = null;
  if (config.site) {
    try {
      if (config.site.path) {
        const t = await readFile(resolve(baseDir, config.site.path), "utf8");
        siteText = /\.html?$/i.test(config.site.path) ? htmlToText(t, config.site) : t.trim();
      } else {
        const r = await f(config.site.url, { headers: { "user-agent": "voc-miner/1.0 (+https://github.com/luqiu01/voc-miner)" } });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        siteText = htmlToText(await r.text(), config.site);
      }
      if (!siteText) throw new Error("page had no readable text");
    } catch (e) { siteError = `Couldn't read the site (${e.message}), so there is no gap analysis.`; siteText = null; }
  }

  const call = ask || (apiKey ? async (prompt) => (await askClaudeJSON({ prompt }, { fetch: f, apiKey })).json : null);
  let mentions = [], dropped = [], themes = [], gaps = null, mode = "plain", modelError = null;
  if (call) {
    try {
      const size = config.batchSize || 60;
      for (let i = 0; i < items.length; i += size) {
        const batch = items.slice(i, i + size);
        log(`Tagging feedback ${i + 1} to ${i + batch.length} of ${items.length}`);
        const r = checkMentions(await call(tagPrompt(batch, about), "tag"), batch);
        mentions = mentions.concat(r.kept);
        dropped = dropped.concat(r.dropped);
      }
      const labels = labelTable(mentions);
      if (labels.length) {
        log(`Grouping ${labels.length} labels into themes`);
        themes = buildThemes(await call(groupPrompt(labels, about), "group"), labels, mentions, items);
        if (siteText && themes.length) {
          log("Comparing themes with the site");
          gaps = checkGaps(await call(gapPrompt(themes, siteText, about), "gaps"), themes, siteText);
        }
      }
      mode = "ai";
    } catch (e) {
      modelError = e.message;
      log(`Model step failed: ${e.message}`);
      if (mentions.length) { themes = themesFromLabels(labelTable(mentions), mentions, items); mode = "partial"; }
    }
  }

  const result = {
    date, about, mode, model: mode === "plain" ? null : (config.model || MODEL()),
    counts: { items: items.length, mentions: mentions.length, dropped: dropped.length, themes: themes.length },
    sources: tally(items), sourceErrors, siteError, modelError,
    themes, gaps, phrases: phrases(items, { min: Math.max(2, Math.ceil(items.length / 50)) }), dropped, items,
  };
  if (outDir) {
    await mkdir(outDir, { recursive: true });
    await writeFile(join(outDir, "report.md"), renderReport(result));
    await writeFile(join(outDir, "report.json"), JSON.stringify(result, null, 2));
    await writeFile(join(outDir, "mentions.csv"), mentionsCSV(mentions, items));
  }
  return result;
}

function tally(items) {
  const t = {};
  for (const it of items) t[it.source] = (t[it.source] || 0) + 1;
  return t;
}

export async function loadConfig(path) {
  const config = JSON.parse(await readFile(path, "utf8"));
  return { config, baseDir: dirname(resolve(path)) };
}
