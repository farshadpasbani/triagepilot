# triagepilot — design spec

Date: 2026-07-04
Status: approved for planning

## What it is

A small, public, portfolio-ready web app demonstrating an AI-triaged in-app feedback
loop. Two halves:

1. **In-app bug reporter** — a widget in a demo task-manager app that captures a bug
   report (plus context) and files it as a Markdown ticket on the server.
2. **Claude-powered triage** — a CLI that reads the tickets, filters noise, dedupes
   against existing issues, diagnoses each real report against the actual codebase
   using the Anthropic API, and writes its findings back into the ticket files.

The local `reports/` folder is a first-class issue tracker (files with lifecycle
status). GitHub issues are strictly additive: when a token is configured the server
mirrors each report as a GitHub issue; without one, nothing degrades.

## Constraints (IP hygiene)

- Clean-room build: no code, comments, or domain language from any other project.
- Domain-neutral host app (task manager). No structural engineering, no employer
  references anywhere.
- Fresh git repo, MIT licence, Farshad Pasbani authorship, history starts at genesis.
- Public at `github.com/farshadpasbani/triagepilot`.

## Stack

- **App:** Vite + React + TypeScript.
- **Server:** small Express server (report storage + optional GitHub mirroring).
  Dev runs both via `concurrently` with a Vite proxy for `/api`.
- **Triage CLI:** TypeScript script run via `npm run triage`, using
  `@anthropic-ai/sdk`. Model: current Sonnet-class model — exact ID to be confirmed
  via the `claude-api` skill at build time. `ANTHROPIC_API_KEY` from env; missing
  key fails with a clear one-line message.
- **Tests:** vitest.

## Repository layout

```
triagepilot/
├── src/                  # React task-manager app + reporter widget
├── server/               # Express: report storage, optional GitHub mirror
├── triage/               # triage CLI
├── seed/
│   ├── reports/          # 6 sample report .md files (committed)
│   └── fixtures/issues.json  # snapshot of GitHub issues for offline dedupe
├── reports/              # runtime ticket store (gitignored by default)
├── docs/
│   ├── demo/             # GIFs / screenshots used by the README
│   └── superpowers/specs/
├── LICENSE               # MIT
└── README.md
```

Commands: `npm run dev` (app + server), `npm run seed` (copy seed reports into
`reports/`), `npm run triage`, `npm test`.

## Demo app + planted bugs

A minimal task manager: add / complete / delete / filter tasks, persisted to
localStorage. Three genuine, subtle, deliberately planted bugs, each targeted by a
seed report, living in otherwise clean readable code so Claude's diagnosis can point
at real lines:

1. **Filter/delete index mismatch** — deleting while a filter is active removes the
   wrong task (index into the filtered array applied to the full array).
2. **Off-by-one in the "remaining" counter** — wrong count at an edge (e.g. empty
   list vs non-empty).
3. **Stale-state bug** — a non-functional `setState` update that loses a rapid
   keystroke or double-toggles completion.

The planted bugs are intentionally untested (they are demo features).

## Reporter widget

Floating "Report a bug" button → modal with:

- title, description, category (dropdown: bug / feature request / other)
- auto-captured: current route, app-state snapshot (task list + active filter),
  browser info (userAgent, viewport)
- optional screenshot via plain `<input type="file">` (no capture library)
- **sensitive mode** toggle: when on, the screenshot and state snapshot are stripped
  client-side, before the POST leaves the browser

Submit → `POST /api/reports`.

## Ticket format & lifecycle

One Markdown file per report in `reports/`, YAML frontmatter + body:

- frontmatter: `id`, `created`, `category`, `route`, `status`, `browser`,
  `state` (omitted in sensitive mode), `screenshot` (path, omitted in sensitive
  mode), `github` (issue URL if mirrored), `triage` (filled by the CLI: verdict,
  label, confidence, duplicate-of)
- body: the human-written title (H1) and description; triage appends a
  `## Triage` section with Claude's diagnosis and fix sketch

`status: open | triaged | closed`. Screenshots saved alongside under
`reports/attachments/`.

Seeds are committed; runtime reports are gitignored. README notes that removing one
gitignore line turns `reports/` into a persistent in-repo tracker.

## GitHub mirroring (additive only)

If `GITHUB_TOKEN` and `GITHUB_REPO` are set, the server also creates a GitHub issue
for each submitted report and records its URL in the frontmatter. Without them the
local file is the ticket; a one-line server log notes mirroring is off. No other
behaviour changes. (Consequence to document in README: the server's token authors
the issues, so a public deployment should use a bot account and rate-limit the
endpoint.)

## Triage pipeline (`npm run triage`)

Per report with `status: open`, in order of cheapness:

1. **Noise filter — heuristics, no LLM.** Too-short title/description, test/keyboard-
   mash patterns → verdict `noise`, no tokens spent.
2. **Issue corpus for dedupe** — always the local `reports/` folder (open + closed,
   via status); plus GitHub open+closed issues when a token is configured, else the
   checked-in `seed/fixtures/issues.json`.
3. **One Claude call per surviving report.** Prompt = the report, the issue corpus,
   and the app's source (small enough to inline). Structured output:
   `duplicate_of | diagnosis {file, location, cause, fix sketch} | label |
   confidence`. Reports too vague to diagnose get label `needs-info` (abstain, not
   hallucinate).
4. **Write-back + summary.** Each ticket file is updated (status → `triaged`,
   triage frontmatter + `## Triage` body section). CLI prints a clean grouped
   terminal summary (noise / duplicates / diagnosed) and writes
   `triage-summary.md`.

## Seed data (6 reports)

- 3 describing the planted bugs (real, diagnosable)
- 1 reworded duplicate of a fixture issue (semantic dedupe demo)
- 1 noise entry ("test test")
- 1 vague-but-real usability gripe (the `needs-info` abstain case)

## Testing (TDD)

- sensitive-mode stripping — invariant: no screenshot/state in a sensitive report
- report schema validation and md/frontmatter round-trip (write → parse → same data)
- noise heuristics
- storage endpoint (report lands as a file; attachment saved)
- GitHub mirroring gated off without token (no network call attempted)
- triage pipeline with a mocked Anthropic client: prompt assembly, output parsing,
  write-back, summary grouping
- one live smoke test, skipped without `ANTHROPIC_API_KEY`

## Demo & README

- Record (a) a GIF of submitting a bug in-app (Chrome automation), (b) a high-DPI
  capture of the triage output over the seeded reports. Both in `docs/demo/`,
  embedded at the top of the README.
- README order: demo visuals → what it is → the two halves → model used → run it
  (`npm run dev`; `npm run seed && npm run triage`) → ticket format → GitHub
  mirroring note → licence.

## Out of scope (deliberately)

- Auth, multi-user, database, deployment config
- In-browser screenshot capture libraries
- A fix-agent that acts on triaged tickets (the ticket format enables it later;
  not built now)
- Rate limiting (one-line README note only)
