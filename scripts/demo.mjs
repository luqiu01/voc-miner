// Runs the fictional Ledgerly example in examples/.
//   npm run demo              real analysis if ANTHROPIC_API_KEY is set, phrase counts otherwise
//   npm run demo -- --sample  uses the hand-written replies in examples/sample-replies.json
import { readFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { analyze, loadConfig } from "../src/run.js";
import { renderReport } from "../src/report.js";

const ex = join(dirname(fileURLToPath(import.meta.url)), "..", "examples");
const { config, baseDir } = await loadConfig(join(ex, "config.json"));
const out = process.argv.includes("--out") ? process.argv[process.argv.indexOf("--out") + 1] : undefined;
let ask, apiKey;
if (process.argv.includes("--sample")) {
  const sample = JSON.parse(await readFile(join(ex, "sample-replies.json"), "utf8"));
  // The real model gets refs (L1, T1...). Map the sample's names to the refs in this run's prompt.
  const refs = (prompt, re) => new Map([...prompt.matchAll(re)].map((m) => [m[2].trim(), m[1]]));
  ask = async (prompt, step) => {
    if (step === "tag") return sample.tag;
    if (step === "group") {
      const map = refs(prompt, /^(L\d+) \[\w+\] (.+) \(\d+\)$/gm);
      return { themes: sample.group.themes.map((t) => ({ ...t, labels: t.labels.map((l) => map.get(l)) })) };
    }
    const map = refs(prompt, /^(T\d+) \[[^\]]+\] ([^:\n]+)/gm);
    return { gaps: sample.gaps.gaps.map((g) => ({ ...g, theme: map.get(g.theme) })) };
  };
  config.model = "sample replies (examples/sample-replies.json)";
} else apiKey = process.env.ANTHROPIC_API_KEY;
const result = await analyze({ config, baseDir, outDir: out, ask, apiKey, date: "2026-12-04" });
if (!out) process.stdout.write(renderReport(result));
