# VoC Miner

**Turn reviews, survey answers and Hacker News comments into customer themes, each with a real count and verbatim quotes. Then see what customers say that your website doesn't.**

Built by [Lu Qiu](https://luciamakes.com) with Claude and Claude Code. No dependencies. Node 18+.

**See it:** [sample report](examples/sample-report.md) on a fictional invoicing app, made from [27 reviews](examples/reviews.csv), [8 survey answers](examples/survey.json) and [its homepage](examples/site.html).

## Why

Voice-of-customer research usually ends as a slide that says "customers want it to be easier", with no way to check it. Asking a model to summarize 300 reviews is fast, but its "most customers say..." is a guess, and its quotes are often tidied up.

This tool splits the work so the parts that must be exact are done in code:

| Step | Who does it | What's checked |
|---|---|---|
| Tag each piece of feedback with a short label and a quote | Model | **Every quote must appear word for word in that feedback**, or the tag is dropped and counted in the report |
| Group labels into themes | Model | It only sees labels, and each label can belong to one theme. Labels it leaves out become their own themes, so nothing disappears |
| **Count** how many pieces of feedback mention each theme | **Code** | Counts are distinct feedback items, never the model's estimate |
| Compare themes with your site copy | Model | "Covered" needs a quote that is really on your page; otherwise it's marked *unclear* |
| Words customers use | Code | Plain phrase counts |

## What you get

From the sample report:

> ## Your site makes a promise customers dispute
> ### Bank sync disconnects and needs re-login (5 of 35)
> On the site: "Bank sync that just works"
>
> > "Bank sync disconnects every couple of weeks and I have to log in again." (F2, reviews, 2026-09-04)

> ### Came from spreadsheets and Word templates (missing, 6 of 35)
> The site never names the before-state, even though most switchers describe it the same way.
>
> **Copy idea:** Still invoicing from a Word template and a spreadsheet? Send your next one in under a minute.

Each run writes three files:

- `report.md`: top themes, site gaps, themes by kind (problems, objections, wishes, alternatives, praise) with quotes and links, and customers' own phrases.
- `mentions.csv`: every checked quote with its label, for your own pivot tables.
- `report.json`: everything, for other tools.

## Run it

```
npm run demo -- --sample                    # the fictional example, with hand-written model replies
npm run demo                                # same, analyzed by Claude (needs ANTHROPIC_API_KEY)
node bin/voc.mjs my-config.json             # your data, writes reports/<date>-<product>/
node bin/voc.mjs my-config.json --check     # validate a config
npm test                                    # 20 tests, no network
```

Without `ANTHROPIC_API_KEY` you still get phrase counts. You can also run a config from the *Actions* tab (*Run an analysis*); the report is attached to the run.

## Config

```json
{
  "about": { "product": "Ledgerly", "category": "invoicing for freelancers", "focus": "optional: only tag feedback about this" },
  "sources": [
    { "type": "csv",  "path": "reviews.csv", "column": "review", "urlColumn": "url", "dateColumn": "date", "name": "reviews" },
    { "type": "json", "path": "survey.json", "name": "survey" },
    { "type": "text", "path": "interview-notes.txt" },
    { "type": "hn",   "query": "invoicing app", "limit": 200, "since": "2025-01-01" }
  ],
  "site": { "url": "https://example.com", "selector": "main" }
}
```

- **csv**: any export (G2, App Store, Typeform, Zendesk). `column` is the text column; it's guessed if you leave it out.
- **json**: an array of strings or objects with a `text`, `review`, `comment` or `body` field (or set `field`).
- **text**: one piece of feedback per paragraph.
- **hn**: Hacker News comments through the public Algolia search API. No key needed.
- **site**: a URL or a local file (`"path": "site.html"`). Leave it out to skip the gap analysis.
- Optional: `"limits": { "max": 400, "minChars": 20 }` and `"batchSize": 60`.

A real starter config is in [`configs/sales-research-hn.json`](configs/sales-research-hn.json): Hacker News talk about sales research and enrichment tools.

## Privacy and safety

- Author names are never stored. Emails and phone numbers are removed from feedback before anything else happens.
- Feedback and site text go to the model inside fenced, randomly tagged "untrusted" blocks, with an instruction not to follow anything inside them. The sample data includes a review that tries this.
- The CSV export guards against spreadsheet formula injection.
- Spam and very short feedback are skipped, and duplicates are removed.
- Reddit isn't a built-in source because its API terms restrict this kind of use. Export what you're allowed to, and load it as CSV.

## Limits

- Small samples are flagged in the report. Under 30 items, counts are signals, not percentages.
- Grouping is the model's judgment. Labels are kept in `report.json` for each theme, so you can see what was merged.
- Very large inputs are tagged in batches of 60; the grouping step sees all labels at once.

## License

MIT
