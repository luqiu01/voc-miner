// Markdown report and CSV export.
import { KINDS } from "./mine.js";

const KIND_TITLE = { pain: "Problems", objection: "Objections", wish: "Wishes", alternative: "Alternatives and workarounds", praise: "Praise" };
const ORDER = ["pain", "objection", "wish", "alternative", "praise"];
const STATUS_TEXT = { covered: "Covered", partial: "Partly covered", missing: "Missing", unclear: "Unclear" };
const md = (s) => String(s ?? "").replace(/([\\`*_[\]<>|])/g, "\\$1");
const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

export function renderReport(r) {
  const L = [];
  const N = r.counts.items;
  L.push(`# Voice of customer${r.about.product ? `: ${md(r.about.product)}` : ""}`, "", `*${r.date}*`, "");
  L.push(`${plural(N, "piece")} of feedback from ${Object.entries(r.sources).map(([s, n]) => `${md(s)} (${n})`).join(", ")}.`, "");

  if (r.mode === "plain") {
    L.push(r.modelError ? `> The model step failed (${md(r.modelError)}), so this report only has phrase counts.` : "> No model key was set, so this report only has phrase counts. Set `ANTHROPIC_API_KEY` for themes, quotes and the site gap analysis.", "");
  } else {
    L.push(`**How to read this.** Counts are the number of distinct pieces of feedback that mention a theme, counted by code, not estimated by the model. Every quote is copied exactly from the feedback and was checked against it. Themes, summaries and copy suggestions are the model's interpretation (${md(r.model)}).`, "");
    if (r.mode === "partial") L.push(`> The model failed partway (${md(r.modelError)}). Themes below are ungrouped labels, and there is no gap analysis.`, "");
    if (N < 30) L.push(`> Small sample: ${N} pieces of feedback. Treat counts as signals to look into, not as percentages of your market.`, "");
  }

  const gapBy = new Map((r.gaps || []).map((g) => [g.theme, g]));
  if (r.themes.length) {
    L.push("## Top themes", "", `| # | Theme | Kind | Feedback |${r.gaps ? " On your site |" : ""}`, `|---|---|---|---|${r.gaps ? "---|" : ""}`);
    for (const t of r.themes.slice(0, 15)) L.push(`| ${t.id} | ${md(t.name)} | ${t.kind} | ${t.count} of ${N} |${r.gaps ? ` ${STATUS_TEXT[gapBy.get(t.id)?.status] || ""} |` : ""}`);
    L.push("");
  }

  if (r.gaps) {
    const open = r.themes.filter((t) => ["missing", "partial"].includes(gapBy.get(t.id)?.status) && t.kind !== "praise");
    L.push("## What customers say that your site doesn't", "");
    if (!open.length) L.push("Every problem, wish and objection theme is covered on the page.", "");
    for (const t of open) {
      const g = gapBy.get(t.id);
      L.push(`### ${md(t.name)} (${STATUS_TEXT[g.status].toLowerCase()}, ${t.count} of ${N})`, "");
      if (g.note) L.push(md(g.note), "");
      if (g.site_quote) L.push(`Closest line on the site: "${md(g.site_quote)}"`, "");
      if (g.suggestion) L.push(`**Copy idea:** ${md(g.suggestion)}`, "");
      if (t.quotes[0]) L.push(`> "${md(t.quotes[0].quote)}" (${ref(t.quotes[0])})`, "");
    }
    const disputed = r.themes.filter((t) => gapBy.get(t.id)?.status === "covered" && ["pain", "objection"].includes(t.kind));
    if (disputed.length) {
      L.push("## Your site makes a promise customers dispute", "", "The site speaks to these, but they still show up as problems in feedback. That can be a product issue or a promise worth softening.", "");
      for (const t of disputed) {
        const g = gapBy.get(t.id);
        L.push(`### ${md(t.name)} (${t.count} of ${N})`, "", `On the site: "${md(g.site_quote)}"`, "");
        if (g.note) L.push(md(g.note), "");
        if (t.quotes[0]) L.push(`> "${md(t.quotes[0].quote)}" (${ref(t.quotes[0])})`, "");
      }
    }
    const unclear = r.themes.filter((t) => gapBy.get(t.id)?.status === "unclear");
    if (unclear.length) L.push(`Unclear (the model's site quote didn't match the page): ${unclear.map((t) => md(t.name)).join("; ")}.`, "");
  } else if (r.siteError) {
    L.push(`> ${md(r.siteError)}`, "");
  }

  for (const kind of ORDER) {
    const group = r.themes.filter((t) => t.kind === kind);
    if (!group.length) continue;
    L.push(`## ${KIND_TITLE[kind]}`, "");
    for (const t of group) {
      L.push(`### ${t.id}. ${md(t.name)} (${t.count} of ${N})`, "");
      if (t.summary) L.push(md(t.summary), "");
      const src = Object.entries(t.sources);
      if (src.length > 1) L.push(`Sources: ${src.map(([s, n]) => `${md(s)} ${n}`).join(", ")}`, "");
      for (const q of t.quotes) L.push(`> "${md(q.quote)}" (${ref(q)})`, ">");
      if (L[L.length - 1] === ">") L.pop();
      L.push("");
    }
  }

  if (r.phrases.length) {
    L.push("## Words customers use", "", "Two- and three-word phrases used in the most pieces of feedback. Good raw material for headlines and ad copy.", "");
    L.push(r.phrases.map((p) => `\`${p.phrase}\` ${p.count}`).join(" · "), "");
  }

  const notes = [];
  if (r.counts.dropped) {
    const why = {};
    for (const d of r.dropped) why[d.reason] = (why[d.reason] || 0) + 1;
    notes.push(`${plural(r.counts.dropped, "tag")} from the model were dropped by the quote check (${Object.entries(why).map(([k, v]) => `${k}: ${v}`).join(", ")}).`);
  }
  for (const e of r.sourceErrors) notes.push(`Couldn't read ${md(e.source)}: ${md(e.error)}`);
  if (r.gaps && r.siteError) notes.push(md(r.siteError));
  if (notes.length) { L.push("## Notes", ""); for (const n of notes) L.push(`- ${n}`); L.push(""); }

  L.push("---", "", "Made with [voc-miner](https://github.com/luqiu01/voc-miner). `mentions.csv` has every checked quote; `report.json` has everything.");
  return L.join("\n").replace(/\n{3,}/g, "\n\n") + "\n";
}

function ref(q) {
  const tag = q.url ? `[${q.id}](${q.url})` : q.id;
  return [tag, md(q.source), q.date].filter(Boolean).join(", ");
}

const csvCell = (v) => { const s = String(v ?? ""); return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : "") + s.replace(/"/g, '""')}"` : s; };

export function mentionsCSV(mentions, items) {
  const byId = new Map(items.map((it) => [it.id, it]));
  const rows = [["feedback_id", "source", "url", "date", "kind", "label", "quote"]];
  for (const m of mentions) { const it = byId.get(m.id); rows.push([m.id, it.source, it.url, it.date, m.kind, m.label, m.quote]); }
  return rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}

export { KINDS };
