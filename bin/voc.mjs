#!/usr/bin/env node
// Usage: node bin/voc.mjs <config.json> [--out reports/name] [--check]
import { join } from "node:path";
import { analyze, loadConfig, validateConfig } from "../src/run.js";

const args = process.argv.slice(2);
const path = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--out");
if (!path) { console.error("Usage: node bin/voc.mjs <config.json> [--out reports/name] [--check]"); process.exit(1); }
let loaded;
try { loaded = await loadConfig(path); } catch (e) { console.error(`Could not read ${path}: ${e.message}`); process.exit(1); }
const { config, baseDir } = loaded;

if (args.includes("--check")) {
  try { validateConfig(config); } catch (e) { console.error(e.message); process.exit(1); }
  console.log(`Config OK: ${config.sources.length} sources${config.site ? ", site gap analysis on" : ""}.`);
  console.log(process.env.ANTHROPIC_API_KEY ? "ANTHROPIC_API_KEY is set." : "ANTHROPIC_API_KEY is not set: the report will only have phrase counts.");
  process.exit(0);
}

const i = args.indexOf("--out");
const date = new Date().toISOString().slice(0, 10);
const slug = String(config.about?.product || "report").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const outDir = i >= 0 ? args[i + 1] : join("reports", `${date}-${slug}`);
try {
  const r = await analyze({ config, baseDir, outDir, date, log: (m) => console.log("·", m) });
  console.log(`\n${r.counts.items} pieces of feedback, ${r.counts.themes} themes, ${r.counts.dropped} tags dropped by the quote check.`);
  console.log(`Wrote ${outDir}/report.md, report.json, mentions.csv`);
} catch (e) { console.error(e.message); process.exit(1); }
