# triagepilot

An AI-triaged in-app feedback loop: users report bugs from inside the app, and Claude
reads the reports, filters the noise, dedupes them against existing issues, and
diagnoses the real ones **against the actual source code** — pointing at the file,
the function, the root cause, and a fix sketch.

The demo app ships with three deliberately planted bugs. The triage output below is
real: each diagnosis points at a genuine defect you can verify in `src/App.tsx`.

![Reporting a bug in-app](docs/demo/report-a-bug.gif)

![Triage output over the seeded reports](docs/demo/triage-output.png)

## How it works

Two halves, joined by a folder of Markdown files.

**1. The in-app reporter.** A small widget in a demo task manager ("Tasklet")
captures a title, description, category, the current route, a snapshot of app state,
browser info, and an optional screenshot. Submitting POSTs to a tiny Express server,
which files the report as a Markdown ticket in `reports/` — YAML frontmatter for the
machine fields, plain prose for the human ones. That folder is a first-class issue
tracker: every ticket has a lifecycle (`open → triaged → closed`), and triage writes
its verdicts back into the same files.

**2. Claude-powered triage.** A pipeline that runs in three moves, cheapest first:

1. **Noise filter** — plain heuristics, no model. "test test asdf" never costs a token.
2. **Dedupe corpus** — other local tickets (open *and* closed) plus GitHub issues:
   fetched live when a token is configured, otherwise a checked-in fixture so the
   out-of-box demo still exercises dedupe.
3. **Diagnosis** — one Claude call per surviving report. The prompt carries the
   report, the dedupe corpus, and the app's entire source. The model must answer in
   a strict JSON schema: `duplicate` (with the target), `diagnosed` (file, location,
   cause, fix sketch), or `needs-info` — abstaining is a first-class verdict, so
   vague reports don't get hallucinated diagnoses.

Verdicts are validated against a zod schema before anything touches a ticket:
the model proposes, the gates decide.

## Two ways to drive the engine

The pipeline is split at the model boundary, so the "Claude" in the loop is
swappable:

**With an API key** — one shot, fully autonomous (`claude-sonnet-5` via the
official `@anthropic-ai/sdk`, structured outputs):

```sh
export ANTHROPIC_API_KEY=sk-ant-...
npm run seed && npm run triage
```

**With a Claude subscription (no API key)** — the prepare/apply split. `prepare`
writes one self-contained prompt file per real report into `triage-work/`; any
Claude agent session answers them (each file says exactly where to write its
verdict JSON); `apply` validates every verdict and writes the results back:

```sh
npm run seed
npm run triage:prepare
# have a Claude session (e.g. Claude Code) answer triage-work/*.md
npm run triage:apply
```

A watcher is one loop away: a scheduled Claude Code invocation that runs
`prepare`, answers the prompt files, and runs `apply` gives you the autonomous
version of the same pipeline on a subscription. The triage output above was
produced exactly this way — an agent session answered the prompt files; the gates
did the rest.

## Run the app

```sh
npm install
npm run dev        # Tasklet on :5173, report API on :3001
npm test           # 36 tests (one live API smoke test, skipped without a key)
```

## The planted bugs

Three genuine, unannotated bugs live in `src/App.tsx`. Three of the six seeded
reports describe their symptoms; triage finds all three:

| Seeded report | Bug | Where |
| --- | --- | --- |
| "Deleted the wrong task while filtering" | Delete uses the index from the *filtered* list against the full array — with a filter active, the wrong (often hidden) task is removed | `removeTask` |
| "'N left' counter is wrong after deleting a completed task" | The counter is derived from shadow state (`doneCount`) whose delete-time update has an inverted condition — the count drifts, eventually negative | `doneCount` + `removeTask` |
| "Ticking two tasks quickly unticks the first one" | `toggleTask` maps over the closure-captured `tasks` instead of a functional update — rapid toggles lose the first | `toggleTask` |

The other three seeds: a reworded duplicate of a (fixture) closed GitHub issue —
semantic dedupe catches it; a "test test asdf" entry — the heuristic filter eats it
for free; and a vague usability gripe — correctly labelled `needs-info` rather than
given an invented diagnosis.

## Sensitive mode

The report modal has a privacy toggle. When it's on, the app-state snapshot and the
screenshot are stripped **in the browser, before the POST is built** — the data
never leaves the device. It's enforced by construction (the sensitive payload never
references them), not scrubbed after the fact.

## GitHub mirroring (optional)

```sh
export GITHUB_TOKEN=ghp_...
export GITHUB_REPO=you/your-repo
```

With both set, the server *also* files each report as a GitHub issue and records
the URL in the ticket's frontmatter, and triage dedupes against the live issue list
(open and closed). Without them, nothing degrades — the local file is the ticket.

One caveat for public deployments: the server's token authors the issues, so anyone
who can reach the endpoint can make that account create issues. Use a bot account
and rate-limit the endpoint.

## Ticket format

```markdown
---
id: rpt-20260628-d41f2a
created: '2026-06-28T09:14:02.000Z'
category: bug
route: /
status: triaged
browser: { userAgent: '...', viewport: 1440x900 }
state: { tasks: [...], filter: active }
triage:
  verdict: diagnosed
  label: bug:delete-index
  confidence: high
---
# Deleted the wrong task while filtering

I filtered to Active, clicked × on the first task in the list...

## Triage
...Claude's diagnosis and fix sketch, appended by the pipeline...
```

Runtime `reports/` is gitignored by default; the six sample tickets live in
`seed/reports/` and `npm run seed` copies them in. Remove the `/reports/` line from
`.gitignore` and the folder becomes a persistent, in-repo issue tracker.

## Licence

MIT © Farshad Pasbani
