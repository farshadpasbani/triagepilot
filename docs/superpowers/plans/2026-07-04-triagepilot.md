# triagepilot Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A demo task-manager web app with an in-app bug reporter that files Markdown tickets on the server, plus a Claude-powered triage CLI that filters noise, dedupes against local + GitHub issues, and diagnoses real reports against the codebase.

**Architecture:** Vite + React frontend (with 3 deliberately planted bugs), a small Express server that stores each report as a Markdown-with-YAML-frontmatter ticket in `reports/` (optionally mirroring to GitHub issues), and a TypeScript triage CLI that runs heuristic noise filtering, then one Claude call per surviving report using structured outputs, writing verdicts back into the ticket files.

**Tech Stack:** TypeScript (strict, ESM), React 18, Vite, Express, gray-matter, @anthropic-ai/sdk + zod, vitest + supertest, concurrently, tsx.

## Global Constraints

- **Clean-room / IP hygiene:** No code, comments, or domain language from any other project. Domain-neutral task-manager copy only. No employer references anywhere.
- **Model:** `claude-sonnet-5` — exact string, no date suffix. No `temperature`/`top_p`/`top_k` params (rejected by this model). Key from `ANTHROPIC_API_KEY`; missing key → exit 1 with one clear line.
- **Node 20+, ESM** (`"type": "module"`), TypeScript `strict: true`.
- **Ticket format:** one `.md` file per report in `reports/`, YAML frontmatter + body (see Task 1). Seeds committed in `seed/reports/`; runtime `reports/` gitignored.
- **Planted bugs stay unfixed and untested** — they are demo features. No `// BUG` comments in source (triage must find them honestly).
- **Licence:** MIT, author Farshad Pasbani.
- Commands after full build: `npm run dev`, `npm run seed`, `npm run triage`, `npm test`.

---

### Task 1: Scaffold + ticket module

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore`, `LICENSE`, `.env.example`
- Create: `shared/ticket.ts`
- Test: `shared/ticket.test.ts`

**Interfaces:**
- Produces: `Ticket`, `TicketFrontmatter`, `TriageResult` types; `serializeTicket(t: Ticket): string`; `parseTicket(md: string): Ticket`. All later tasks import from `shared/ticket.ts` (relative paths, `.js` extension in imports per ESM TS).

- [ ] **Step 1: Write config files**

`package.json`:

```json
{
  "name": "triagepilot",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "license": "MIT",
  "author": "Farshad Pasbani",
  "scripts": {
    "dev": "concurrently -n web,api -c blue,green \"vite\" \"tsx server/index.ts\"",
    "seed": "tsx scripts/seed.ts",
    "triage": "tsx triage/index.ts",
    "test": "vitest run",
    "build": "vite build"
  }
}
```

Install deps:

```bash
npm install react react-dom express gray-matter @anthropic-ai/sdk zod
npm install -D typescript vite @vitejs/plugin-react vitest tsx concurrently supertest @types/express @types/supertest @types/react @types/react-dom @types/node
```

`tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "skipLibCheck": true,
    "noEmit": true,
    "types": ["node", "vite/client"]
  },
  "include": ["src", "server", "shared", "triage", "scripts"]
}
```

`vitest.config.ts`:

```ts
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: { include: ['**/*.test.ts'], environment: 'node' },
})
```

`.gitignore`:

```
node_modules/
dist/
reports/
triage-summary.md
.env
```

`.env.example`:

```
ANTHROPIC_API_KEY=      # required for npm run triage
GITHUB_TOKEN=           # optional: mirror reports as GitHub issues + live dedupe
GITHUB_REPO=            # optional: owner/repo for mirroring, e.g. farshadpasbani/triagepilot
```

`LICENSE`: standard MIT text, `Copyright (c) 2026 Farshad Pasbani`.

- [ ] **Step 2: Write the failing test**

`shared/ticket.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { parseTicket, serializeTicket, type Ticket } from './ticket.js'

const ticket: Ticket = {
  id: 'rpt-20260704-abc123',
  created: '2026-07-04T10:00:00.000Z',
  category: 'bug',
  route: '/',
  status: 'open',
  browser: { userAgent: 'TestAgent/1.0', viewport: '1440x900' },
  state: { tasks: [{ id: 1, text: 'buy milk', done: false }], filter: 'all' },
  title: 'Wrong task deleted',
  description: 'Deleted the second task while filtering, the wrong one vanished.',
}

describe('ticket serialization', () => {
  it('round-trips all fields', () => {
    expect(parseTicket(serializeTicket(ticket))).toEqual(ticket)
  })

  it('omits absent optional fields from frontmatter', () => {
    const min: Ticket = {
      id: 'rpt-x', created: '2026-07-04T10:00:00.000Z', category: 'other',
      route: '/', status: 'open', title: 'T', description: 'D',
    }
    const md = serializeTicket(min)
    expect(md).not.toContain('screenshot')
    expect(md).not.toContain('state')
    expect(parseTicket(md)).toEqual(min)
  })

  it('round-trips a triaged ticket', () => {
    const triaged: Ticket = {
      ...ticket,
      status: 'triaged',
      triage: {
        verdict: 'diagnosed', label: 'bug:state', confidence: 'high',
        duplicateOf: null,
        diagnosis: { file: 'src/App.tsx', location: 'removeTask', cause: 'index from filtered list', fixSketch: 'delete by id' },
      },
    }
    expect(parseTicket(serializeTicket(triaged))).toEqual(triaged)
  })
})
```

- [ ] **Step 3: Run test to verify it fails**

Run: `npx vitest run shared/ticket.test.ts`
Expected: FAIL — cannot find module `./ticket.js`

- [ ] **Step 4: Write the implementation**

`shared/ticket.ts`:

```ts
import matter from 'gray-matter'

export type Category = 'bug' | 'feature' | 'other'
export type Status = 'open' | 'triaged' | 'closed'

export interface Diagnosis {
  file: string
  location: string
  cause: string
  fixSketch: string
}

export interface TriageResult {
  verdict: 'noise' | 'duplicate' | 'diagnosed' | 'needs-info'
  label: string
  confidence: 'low' | 'medium' | 'high'
  duplicateOf: string | null
  diagnosis?: Diagnosis | null
}

export interface TicketFrontmatter {
  id: string
  created: string
  category: Category
  route: string
  status: Status
  browser?: { userAgent: string; viewport: string }
  state?: unknown
  screenshot?: string
  github?: string
  triage?: TriageResult
}

export interface Ticket extends TicketFrontmatter {
  title: string
  description: string
}

export function serializeTicket(t: Ticket): string {
  const { title, description, ...fm } = t
  // strip undefined optionals so frontmatter stays clean
  const data = Object.fromEntries(Object.entries(fm).filter(([, v]) => v !== undefined))
  const body = `# ${title}\n\n${description}\n`
  return matter.stringify(body, data)
}

export function parseTicket(md: string): Ticket {
  const { data, content } = matter(md)
  const lines = content.trim().split('\n')
  const title = lines[0]?.replace(/^#\s*/, '') ?? ''
  const description = lines.slice(1).join('\n').trim()
  return { ...(data as TicketFrontmatter), title, description }
}
```

- [ ] **Step 5: Run tests, verify pass**

Run: `npx vitest run shared/ticket.test.ts`
Expected: 3 passed

Note: if `parseTicket` drops `null` vs `undefined` distinctions or gray-matter reorders keys, fix serialization until round-trip passes — the round-trip invariant is the contract.

- [ ] **Step 6: Commit**

```bash
git add -A && git commit -m "feat: project scaffold and Markdown ticket format"
```

---

### Task 2: Client report assembly + sensitive mode

**Files:**
- Create: `src/report.ts`
- Test: `src/report.test.ts`

**Interfaces:**
- Produces: `ReportPayload` type and `buildReport(input: ReportInput): ReportPayload`. The widget (Task 5) calls `buildReport` and POSTs the result as JSON. The server (Task 3) receives exactly this shape.

- [ ] **Step 1: Write the failing test**

`src/report.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { buildReport, type ReportInput } from './report.js'

const input: ReportInput = {
  title: 'Counter is wrong',
  description: 'Shows 2 left but there are 3.',
  category: 'bug',
  route: '/',
  state: { tasks: [{ id: 1, text: 'a', done: false }], filter: 'active' },
  browser: { userAgent: 'UA', viewport: '800x600' },
  screenshot: { filename: 'shot.png', data: 'aGVsbG8=' },
  sensitive: false,
}

describe('buildReport', () => {
  it('passes everything through when not sensitive', () => {
    const r = buildReport(input)
    expect(r.state).toEqual(input.state)
    expect(r.screenshot).toEqual(input.screenshot)
    expect(r.browser).toEqual(input.browser)
  })

  it('strips state and screenshot in sensitive mode', () => {
    const r = buildReport({ ...input, sensitive: true })
    expect(r.state).toBeUndefined()
    expect(r.screenshot).toBeUndefined()
    // coarse browser info is kept; title/description/category/route are kept
    expect(r.title).toBe(input.title)
    expect(r.route).toBe(input.route)
  })

  it('never leaks state via reference in sensitive mode', () => {
    const r = buildReport({ ...input, sensitive: true })
    expect(JSON.stringify(r)).not.toContain('tasks')
    expect(JSON.stringify(r)).not.toContain('aGVsbG8=')
  })
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run src/report.test.ts` — FAIL, module not found.

- [ ] **Step 3: Write the implementation**

`src/report.ts`:

```ts
import type { Category } from '../shared/ticket.js'

export interface Screenshot {
  filename: string
  data: string // base64
}

export interface ReportInput {
  title: string
  description: string
  category: Category
  route: string
  state: unknown
  browser: { userAgent: string; viewport: string }
  screenshot?: Screenshot
  sensitive: boolean
}

export interface ReportPayload {
  title: string
  description: string
  category: Category
  route: string
  browser: { userAgent: string; viewport: string }
  state?: unknown
  screenshot?: Screenshot
  sensitive: boolean
}

// Sensitive mode strips app state and screenshots CLIENT-SIDE:
// the data never leaves the browser.
export function buildReport(input: ReportInput): ReportPayload {
  const base: ReportPayload = {
    title: input.title.trim(),
    description: input.description.trim(),
    category: input.category,
    route: input.route,
    browser: input.browser,
    sensitive: input.sensitive,
  }
  if (input.sensitive) return base
  return { ...base, state: input.state, screenshot: input.screenshot }
}
```

- [ ] **Step 4: Run tests, verify pass** — `npx vitest run src/report.test.ts` → 3 passed.

- [ ] **Step 5: Commit**

```bash
git add src/report.ts src/report.test.ts && git commit -m "feat: client report assembly with client-side sensitive mode"
```

---

### Task 3: Report server (storage + optional GitHub mirror)

**Files:**
- Create: `server/store.ts`, `server/github.ts`, `server/app.ts`, `server/index.ts`
- Test: `server/app.test.ts`

**Interfaces:**
- Consumes: `serializeTicket`, `Ticket` from `shared/ticket.js`; `ReportPayload` shape from Task 2.
- Produces: `createApp(opts: { reportsDir: string; mirror?: (t: Ticket) => Promise<string | null> })` returning an Express app; `storeReport(payload, reportsDir): Promise<Ticket>`; `mirrorToGitHub(t: Ticket, env): Promise<string | null>`. `POST /api/reports` responds `201 { id, file, github }`.

- [ ] **Step 1: Write the failing test**

`server/app.test.ts`:

```ts
import { mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import { parseTicket } from '../shared/ticket.js'
import { createApp } from './app.js'
import { mirrorToGitHub } from './github.js'

const payload = {
  title: 'Wrong task deleted',
  description: 'Filtered to Active, deleted the top task, a different one vanished.',
  category: 'bug',
  route: '/',
  browser: { userAgent: 'UA', viewport: '800x600' },
  state: { tasks: [], filter: 'active' },
  sensitive: false,
}

function freshDir() {
  return mkdtempSync(join(tmpdir(), 'reports-'))
}

describe('POST /api/reports', () => {
  it('stores a report as a Markdown ticket', async () => {
    const dir = freshDir()
    const res = await request(createApp({ reportsDir: dir })).post('/api/reports').send(payload)
    expect(res.status).toBe(201)
    const files = readdirSync(dir).filter((f) => f.endsWith('.md'))
    expect(files).toHaveLength(1)
    const t = parseTicket(readFileSync(join(dir, files[0]), 'utf8'))
    expect(t.title).toBe(payload.title)
    expect(t.status).toBe('open')
    expect(t.state).toEqual(payload.state)
  })

  it('saves a screenshot attachment and references it', async () => {
    const dir = freshDir()
    const res = await request(createApp({ reportsDir: dir }))
      .post('/api/reports')
      .send({ ...payload, screenshot: { filename: 'shot.png', data: Buffer.from('png-bytes').toString('base64') } })
    expect(res.status).toBe(201)
    const files = readdirSync(dir)
    const attachment = readdirSync(join(dir, 'attachments'))[0]
    expect(attachment).toMatch(/\.png$/)
    const t = parseTicket(readFileSync(join(dir, files.find((f) => f.endsWith('.md'))!), 'utf8'))
    expect(t.screenshot).toBe(`attachments/${attachment}`)
  })

  it('rejects empty titles', async () => {
    const res = await request(createApp({ reportsDir: freshDir() }))
      .post('/api/reports').send({ ...payload, title: '   ' })
    expect(res.status).toBe(400)
  })

  it('records the mirror URL when mirroring succeeds', async () => {
    const mirror = vi.fn().mockResolvedValue('https://github.com/x/y/issues/1')
    const dir = freshDir()
    const res = await request(createApp({ reportsDir: dir, mirror })).post('/api/reports').send(payload)
    expect(res.body.github).toBe('https://github.com/x/y/issues/1')
    const file = readdirSync(dir).find((f) => f.endsWith('.md'))!
    expect(parseTicket(readFileSync(join(dir, file), 'utf8')).github).toBe('https://github.com/x/y/issues/1')
  })
})

describe('mirrorToGitHub', () => {
  it('is a no-op without token/repo — no network call attempted', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const result = await mirrorToGitHub(
      { id: 'x', created: '', category: 'bug', route: '/', status: 'open', title: 'T', description: 'D' },
      {},
    )
    expect(result).toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })
})
```

- [ ] **Step 2: Run test to verify it fails** — `npx vitest run server/app.test.ts` → FAIL, modules not found.

- [ ] **Step 3: Write the implementation**

`server/store.ts`:

```ts
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { serializeTicket, type Category, type Ticket } from '../shared/ticket.js'

export interface IncomingReport {
  title: string
  description: string
  category: Category
  route: string
  browser?: { userAgent: string; viewport: string }
  state?: unknown
  screenshot?: { filename: string; data: string }
  sensitive?: boolean
}

export function storeReport(payload: IncomingReport, reportsDir: string): Ticket {
  const id = `rpt-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${randomBytes(3).toString('hex')}`
  mkdirSync(reportsDir, { recursive: true })

  let screenshot: string | undefined
  if (payload.screenshot) {
    const ext = payload.screenshot.filename.split('.').pop() ?? 'png'
    const name = `${id}.${ext}`
    mkdirSync(join(reportsDir, 'attachments'), { recursive: true })
    writeFileSync(join(reportsDir, 'attachments', name), Buffer.from(payload.screenshot.data, 'base64'))
    screenshot = `attachments/${name}`
  }

  const ticket: Ticket = {
    id,
    created: new Date().toISOString(),
    category: payload.category,
    route: payload.route,
    status: 'open',
    browser: payload.browser,
    state: payload.state,
    screenshot,
    title: payload.title.trim(),
    description: payload.description.trim(),
  }
  writeTicket(ticket, reportsDir)
  return ticket
}

export function writeTicket(ticket: Ticket, reportsDir: string): string {
  const file = join(reportsDir, `${ticket.id}.md`)
  writeFileSync(file, serializeTicket(ticket))
  return file
}
```

`server/github.ts`:

```ts
import type { Ticket } from '../shared/ticket.js'

export interface GitHubEnv {
  GITHUB_TOKEN?: string
  GITHUB_REPO?: string // owner/repo
}

// Mirrors a ticket as a GitHub issue. Strictly additive: without a token
// and repo this resolves to null without touching the network.
export async function mirrorToGitHub(ticket: Ticket, env: GitHubEnv): Promise<string | null> {
  const { GITHUB_TOKEN: token, GITHUB_REPO: repo } = env
  if (!token || !repo) return null
  try {
    const res = await fetch(`https://api.github.com/repos/${repo}/issues`, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        title: ticket.title,
        body: `${ticket.description}\n\n---\nFiled via in-app reporter (\`${ticket.id}\`) from \`${ticket.route}\`.`,
        labels: [ticket.category],
      }),
    })
    if (!res.ok) {
      console.warn(`GitHub mirror failed: ${res.status} ${await res.text()}`)
      return null
    }
    const issue = (await res.json()) as { html_url: string }
    return issue.html_url
  } catch (err) {
    console.warn('GitHub mirror failed:', err)
    return null
  }
}
```

`server/app.ts`:

```ts
import express from 'express'
import type { Ticket } from '../shared/ticket.js'
import { storeReport, writeTicket, type IncomingReport } from './store.js'

export interface AppOptions {
  reportsDir: string
  mirror?: (t: Ticket) => Promise<string | null>
}

const CATEGORIES = new Set(['bug', 'feature', 'other'])

export function createApp({ reportsDir, mirror }: AppOptions) {
  const app = express()
  app.use(express.json({ limit: '10mb' })) // screenshots arrive base64-encoded

  app.post('/api/reports', async (req, res) => {
    const p = req.body as IncomingReport
    if (!p?.title?.trim() || !p?.description?.trim() || !CATEGORIES.has(p.category)) {
      res.status(400).json({ error: 'title, description and a valid category are required' })
      return
    }
    const ticket = storeReport(p, reportsDir)
    let github: string | null = null
    if (mirror) {
      github = await mirror(ticket)
      if (github) {
        ticket.github = github
        writeTicket(ticket, reportsDir)
      }
    }
    res.status(201).json({ id: ticket.id, file: `${ticket.id}.md`, github })
  })

  return app
}
```

`server/index.ts`:

```ts
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { mirrorToGitHub } from './github.js'
import { createApp } from './app.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const reportsDir = join(root, 'reports')

const mirroring = Boolean(process.env.GITHUB_TOKEN && process.env.GITHUB_REPO)
const app = createApp({
  reportsDir,
  mirror: (t) => mirrorToGitHub(t, process.env),
})

const port = Number(process.env.PORT ?? 3001)
app.listen(port, () => {
  console.log(`reports API on :${port} — GitHub mirroring ${mirroring ? `on (${process.env.GITHUB_REPO})` : 'off (set GITHUB_TOKEN + GITHUB_REPO to enable)'}`)
})
```

- [ ] **Step 4: Run tests, verify pass** — `npx vitest run server/app.test.ts` → 5 passed.

- [ ] **Step 5: Commit**

```bash
git add server/ && git commit -m "feat: report server with Markdown ticket store and optional GitHub mirror"
```

---

### Task 4: Task-manager app with planted bugs

**Files:**
- Create: `index.html`, `vite.config.ts`, `src/main.tsx`, `src/App.tsx`, `src/styles.css`

**Interfaces:**
- Produces: `App` renders the task manager and exposes app state to the widget via props (Task 5 wires `<ReportWidget getState={...}>`). Exports `type Task = { id: number; text: string; done: boolean }`.

**The three planted bugs (no comments in code marking them):**
1. **Filter/delete index mismatch** — `removeTask(visibleIndex)` filters the full `tasks` array by an index that came from the *filtered* list.
2. **Drifting "left" counter** — `remaining` is kept as separate state (`doneCount`) instead of derived; the delete handler updates it with an inverted condition, so deleting a completed task corrupts the count.
3. **Stale-state toggle** — `toggleTask` maps over the captured `tasks` value instead of using a functional update, so two rapid toggles lose the first.

- [ ] **Step 1: Write the files**

`vite.config.ts`:

```ts
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/api': 'http://localhost:3001' } },
})
```

`index.html`:

```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Tasklet — demo task manager</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

`src/main.tsx`:

```tsx
import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.js'
import './styles.css'

createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
)
```

`src/App.tsx`:

```tsx
import { useEffect, useState } from 'react'
import { ReportWidget } from './ReportWidget.js'

export interface Task {
  id: number
  text: string
  done: boolean
}

export type Filter = 'all' | 'active' | 'done'

const STORAGE_KEY = 'tasklet.tasks'

function loadTasks(): Task[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]') as Task[]
  } catch {
    return []
  }
}

export default function App() {
  const [tasks, setTasks] = useState<Task[]>(loadTasks)
  const [doneCount, setDoneCount] = useState(() => loadTasks().filter((t) => t.done).length)
  const [filter, setFilter] = useState<Filter>('all')
  const [draft, setDraft] = useState('')

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks))
  }, [tasks])

  const visible = tasks.filter((t) =>
    filter === 'all' ? true : filter === 'active' ? !t.done : t.done,
  )

  function addTask() {
    const text = draft.trim()
    if (!text) return
    setTasks((prev) => [...prev, { id: Date.now(), text, done: false }])
    setDraft('')
  }

  function toggleTask(id: number) {
    const next = tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t))
    setTasks(next)
    const flipped = tasks.find((t) => t.id === id)
    setDoneCount((c) => (flipped?.done ? c - 1 : c + 1))
  }

  function removeTask(index: number) {
    const removed = tasks[index]
    setTasks((prev) => prev.filter((_, i) => i !== index))
    if (removed && !removed.done) {
      setDoneCount((c) => c - 1)
    }
  }

  const remaining = tasks.length - doneCount

  return (
    <main className="app">
      <h1>Tasklet</h1>
      <div className="add-row">
        <input
          value={draft}
          placeholder="Add a task…"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && addTask()}
        />
        <button onClick={addTask}>Add</button>
      </div>
      <div className="filters">
        {(['all', 'active', 'done'] as const).map((f) => (
          <button key={f} className={filter === f ? 'active' : ''} onClick={() => setFilter(f)}>
            {f}
          </button>
        ))}
        <span className="count">{remaining} left</span>
      </div>
      <ul className="tasks">
        {visible.map((task, i) => (
          <li key={task.id} className={task.done ? 'done' : ''}>
            <label>
              <input type="checkbox" checked={task.done} onChange={() => toggleTask(task.id)} />
              {task.text}
            </label>
            <button className="delete" onClick={() => removeTask(i)} aria-label={`Delete ${task.text}`}>
              ×
            </button>
          </li>
        ))}
      </ul>
      <ReportWidget getState={() => ({ tasks, filter })} />
    </main>
  )
}
```

(Note: `removeTask(i)` receives the index within `visible` but removes by index from `tasks` — bug 1. `doneCount`/`removeTask`'s inverted `!removed.done` condition — bug 2. `toggleTask` reads captured `tasks` — bug 3. All intentional; do not fix, do not annotate.)

`src/styles.css` — minimal, clean, neutral (system font stack, single accent colour, ~80 lines max). Keep it simple; no framework.

- [ ] **Step 2: Temporary stub so it compiles**

`ReportWidget` doesn't exist until Task 5. Create a stub `src/ReportWidget.tsx`:

```tsx
export function ReportWidget(_: { getState: () => unknown }) {
  return null
}
```

- [ ] **Step 3: Verify it runs**

Run: `npm run dev` — open http://localhost:5173, add three tasks, complete one, filter to Active, delete the top item. Confirm the app works overall (and, quietly, that the planted bugs behave as designed: wrong task deleted under filter; counter drifts after deleting a done task).

- [ ] **Step 4: Verify tests still pass** — `npm test` → all green (no new tests; planted bugs stay untested by design).

- [ ] **Step 5: Commit**

```bash
git add index.html vite.config.ts src/ && git commit -m "feat: task-manager demo app"
```

---

### Task 5: Reporter widget

**Files:**
- Modify: `src/ReportWidget.tsx` (replace stub)

**Interfaces:**
- Consumes: `buildReport` from `src/report.js`; prop `getState: () => unknown` from `App`.
- Produces: floating button + modal; POSTs `ReportPayload` JSON to `/api/reports`.

- [ ] **Step 1: Write the widget**

`src/ReportWidget.tsx`:

```tsx
import { useState } from 'react'
import { buildReport, type Screenshot } from './report.js'
import type { Category } from '../shared/ticket.js'

export function ReportWidget({ getState }: { getState: () => unknown }) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState<Category>('bug')
  const [screenshot, setScreenshot] = useState<Screenshot | undefined>()
  const [sensitive, setSensitive] = useState(false)
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')

  async function onFile(file: File | undefined) {
    if (!file) return setScreenshot(undefined)
    const buf = await file.arrayBuffer()
    const data = btoa(String.fromCharCode(...new Uint8Array(buf)))
    setScreenshot({ filename: file.name, data })
  }

  async function submit() {
    setStatus('sending')
    const payload = buildReport({
      title,
      description,
      category,
      route: window.location.pathname,
      state: getState(),
      browser: {
        userAgent: navigator.userAgent,
        viewport: `${window.innerWidth}x${window.innerHeight}`,
      },
      screenshot,
      sensitive,
    })
    try {
      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) throw new Error(String(res.status))
      setStatus('sent')
      setTimeout(() => {
        setOpen(false)
        setStatus('idle')
        setTitle('')
        setDescription('')
        setScreenshot(undefined)
      }, 1200)
    } catch {
      setStatus('error')
    }
  }

  if (!open) {
    return (
      <button className="report-fab" onClick={() => setOpen(true)}>
        Report a bug
      </button>
    )
  }

  return (
    <div className="report-modal" role="dialog" aria-label="Report a bug">
      <h2>Report a bug</h2>
      <input placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
      <textarea
        placeholder="What happened? What did you expect?"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
      />
      <select value={category} onChange={(e) => setCategory(e.target.value as Category)}>
        <option value="bug">Bug</option>
        <option value="feature">Feature request</option>
        <option value="other">Other</option>
      </select>
      <label className="file-row">
        Screenshot (optional)
        <input type="file" accept="image/*" onChange={(e) => onFile(e.target.files?.[0])} />
      </label>
      <label className="sensitive-row">
        <input type="checkbox" checked={sensitive} onChange={(e) => setSensitive(e.target.checked)} />
        Sensitive mode — don't include my data (app state and screenshot stay on this device)
      </label>
      <div className="modal-actions">
        <button onClick={() => setOpen(false)}>Cancel</button>
        <button disabled={!title.trim() || !description.trim() || status === 'sending'} onClick={submit}>
          {status === 'sending' ? 'Sending…' : status === 'sent' ? 'Sent ✓' : 'Submit'}
        </button>
      </div>
      {status === 'error' && <p className="error">Couldn't send — is the server running?</p>}
    </div>
  )
}
```

Add modal/fab styles to `src/styles.css` (fixed bottom-right button; centred modal card).

- [ ] **Step 2: Verify end-to-end**

Run: `npm run dev`. Submit a report with state and (any) screenshot → confirm a `.md` file appears in `reports/` with `state` and `screenshot` in the frontmatter and the attachment on disk. Submit another with sensitive mode ON → confirm the new ticket has **no** `state` and **no** `screenshot` keys. Delete `reports/` contents afterwards.

- [ ] **Step 3: Run all tests** — `npm test` → green.

- [ ] **Step 4: Commit**

```bash
git add src/ && git commit -m "feat: in-app bug reporter widget with sensitive mode"
```

---

### Task 6: Seed data + seed command

**Files:**
- Create: `seed/reports/` — six `.md` tickets (below), `seed/fixtures/issues.json`, `scripts/seed.ts`
- Test: `scripts/seed.test.ts`

**Interfaces:**
- Produces: `npm run seed` copies `seed/reports/*.md` into `reports/`. Fixture shape: `Array<{ number: number; title: string; body: string; state: 'open' | 'closed'; html_url: string }>` — matches the GitHub REST issues shape so live and fixture paths share a type (Task 8).

- [ ] **Step 1: Write the six seed tickets**

Each file uses the Task 1 frontmatter format, `status: open`, realistic browser/state values, `created` dates spread across late June 2026. Files and content:

1. `seed/reports/rpt-20260628-d41f2a.md` — **targets planted bug 1**
   Title: `Deleted the wrong task while filtering`
   Description: "I filtered to Active, clicked × on the first task in the list, but a different task disappeared — one that wasn't even shown. Got my list into a mess. Steps: add 4 tasks, mark #1 and #3 done, filter Active, delete the top one."
   State: 4 tasks with two done, `filter: active`.

2. `seed/reports/rpt-20260629-9c3b1e.md` — **targets planted bug 2**
   Title: `"N left" counter is wrong after deleting a completed task`
   Description: "The counter under the filters drifts. If I complete a task and then delete it, the 'left' number goes up by one even though I have fewer tasks. It even goes negative if I do it a few times."

3. `seed/reports/rpt-20260630-77aa04.md` — **targets planted bug 3**
   Title: `Ticking two tasks quickly unticks the first one`
   Description: "If I check two checkboxes fast (double-click speed), only the second one stays checked. The first flips back. Happens every time when I'm quick."

4. `seed/reports/rpt-20260701-b2e9c7.md` — **duplicate of fixture issue #12 (reworded)**
   Title: `Lost all my tasks after closing the browser`
   Description: "Opened the app the next morning and my whole list was gone. I was using Safari in a private window if that matters. No error shown, just an empty list."

5. `seed/reports/rpt-20260702-e1d0f3.md` — **noise**
   Title: `test`
   Description: `test test asdf`

6. `seed/reports/rpt-20260703-4f8a6b.md` — **vague-but-real → needs-info**
   Title: `App feels sluggish and confusing sometimes`
   Description: "Not sure how to describe it, sometimes things just feel slow and I get lost about what's filtered. Maybe it's my laptop. Just wanted to flag it."

- [ ] **Step 2: Write the fixture issues**

`seed/fixtures/issues.json`:

```json
[
  {
    "number": 8,
    "title": "Add due dates to tasks",
    "body": "It would help to set a due date per task and sort by it.",
    "state": "open",
    "html_url": "https://github.com/farshadpasbani/triagepilot/issues/8"
  },
  {
    "number": 12,
    "title": "Tasks disappear after refresh in Safari private browsing",
    "body": "localStorage is unavailable/ephemeral in Safari private windows, so the task list does not persist across sessions. Closed as a documented limitation: the demo stores data in localStorage only.",
    "state": "closed",
    "html_url": "https://github.com/farshadpasbani/triagepilot/issues/12"
  },
  {
    "number": 15,
    "title": "Keyboard shortcut to focus the add-task input",
    "body": "Pressing / should focus the input like on other apps.",
    "state": "open",
    "html_url": "https://github.com/farshadpasbani/triagepilot/issues/15"
  }
]
```

- [ ] **Step 3: Write the failing test**

`scripts/seed.test.ts`:

```ts
import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { seed } from './seed.js'

describe('seed', () => {
  it('copies all sample reports into the target dir', () => {
    const dir = mkdtempSync(join(tmpdir(), 'seed-'))
    const copied = seed(dir)
    expect(copied).toHaveLength(6)
    expect(readdirSync(dir).filter((f) => f.endsWith('.md'))).toHaveLength(6)
  })
})
```

Run: `npx vitest run scripts/seed.test.ts` → FAIL.

- [ ] **Step 4: Write `scripts/seed.ts`**

```ts
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

export function seed(targetDir = join(root, 'reports')): string[] {
  const seedDir = join(root, 'seed', 'reports')
  mkdirSync(targetDir, { recursive: true })
  const files = readdirSync(seedDir).filter((f) => f.endsWith('.md'))
  for (const f of files) copyFileSync(join(seedDir, f), join(targetDir, f))
  return files
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = seed()
  console.log(`Seeded ${files.length} sample reports into reports/`)
}
```

- [ ] **Step 5: Run tests, verify pass; run `npm run seed` and confirm 6 files in `reports/`.**

- [ ] **Step 6: Commit**

```bash
git add seed/ scripts/ && git commit -m "feat: seed data — six sample reports and GitHub issue fixtures"
```

---

### Task 7: Noise filter

**Files:**
- Create: `triage/noise.ts`
- Test: `triage/noise.test.ts`

**Interfaces:**
- Produces: `isNoise(t: Pick<Ticket, 'title' | 'description'>): boolean`. Pipeline (Task 8) calls this before spending tokens.

- [ ] **Step 1: Write the failing test**

`triage/noise.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { isNoise } from './noise.js'

const noise = [
  { title: 'test', description: 'test test asdf' },
  { title: 'asdf', description: 'asdfasdf' },
  { title: 'a', description: 'b' },
  { title: 'hello', description: '' },
  { title: 'testing', description: 'just testing this' },
]

const real = [
  {
    title: 'Deleted the wrong task while filtering',
    description: 'I filtered to Active and clicked delete but a different task disappeared.',
  },
  { title: 'Counter is wrong', description: 'Shows 3 left but there are only 2 unfinished tasks in my list.' },
  { title: 'App feels sluggish and confusing sometimes', description: 'Not sure how to describe it, sometimes things feel slow and I get lost.' },
]

describe('isNoise', () => {
  it.each(noise)('flags noise: $title', (t) => expect(isNoise(t)).toBe(true))
  it.each(real)('passes real reports: $title', (t) => expect(isNoise(t)).toBe(false))
})
```

Run → FAIL.

- [ ] **Step 2: Write the implementation**

`triage/noise.ts`:

```ts
// Cheap heuristics run before any model call. "Obvious" noise deserves an
// obvious filter; anything borderline goes through to Claude.
export function isNoise(t: { title: string; description: string }): boolean {
  const combined = `${t.title} ${t.description}`.trim()
  if (combined.length < 25) return true
  if (/^\s*test(ing)?\b/i.test(t.title) && combined.length < 60) return true
  const words = combined.toLowerCase().split(/\s+/)
  const unique = new Set(words)
  if (words.length >= 3 && unique.size / words.length < 0.5) return true // repeated-token mash
  if (/^[asdfjkl;qwerzxcv\s]+$/i.test(combined)) return true // keyboard mash rows
  return false
}
```

- [ ] **Step 3: Run tests, verify pass.** Adjust thresholds only if a listed case fails; the test set is the contract.

- [ ] **Step 4: Commit**

```bash
git add triage/noise.ts triage/noise.test.ts && git commit -m "feat: heuristic noise filter for triage"
```

---

### Task 8: Triage corpus + prompt assembly

**Files:**
- Create: `triage/corpus.ts`, `triage/prompt.ts`
- Test: `triage/corpus.test.ts`, `triage/prompt.test.ts`

**Interfaces:**
- Consumes: `parseTicket`, `Ticket` from shared; fixture shape from Task 6.
- Produces:
  - `loadTickets(reportsDir): Ticket[]` (all `.md` files, sorted by id)
  - `loadIssues(env, fixturePath): Promise<{ issues: Issue[]; source: 'github' | 'fixture' }>` where `Issue = { number, title, body, state, html_url }`
  - `loadSource(rootDir): string` — concatenated `src/*.ts(x)` + `shared/*.ts` with `=== path ===` headers
  - `buildPrompt(report: Ticket, corpus: { tickets: Ticket[]; issues: Issue[]; source: string }): string`

- [ ] **Step 1: Write the failing tests**

`triage/corpus.test.ts`:

```ts
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { serializeTicket, type Ticket } from '../shared/ticket.js'
import { loadIssues, loadSource, loadTickets } from './corpus.js'

const t = (id: string, title: string): Ticket => ({
  id, created: '2026-07-01T00:00:00.000Z', category: 'bug', route: '/',
  status: 'open', title, description: 'desc long enough to be real',
})

describe('loadTickets', () => {
  it('reads and parses every ticket in a directory', () => {
    const dir = mkdtempSync(join(tmpdir(), 'corpus-'))
    writeFileSync(join(dir, 'rpt-b.md'), serializeTicket(t('rpt-b', 'B')))
    writeFileSync(join(dir, 'rpt-a.md'), serializeTicket(t('rpt-a', 'A')))
    const tickets = loadTickets(dir)
    expect(tickets.map((x) => x.id)).toEqual(['rpt-a', 'rpt-b'])
  })
})

describe('loadIssues', () => {
  it('falls back to the fixture without a token — no network call', async () => {
    const spy = vi.spyOn(globalThis, 'fetch')
    const { issues, source } = await loadIssues({}, join(process.cwd(), 'seed/fixtures/issues.json'))
    expect(source).toBe('fixture')
    expect(issues.length).toBeGreaterThan(0)
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })
})

describe('loadSource', () => {
  it('inlines app source with path headers', () => {
    const src = loadSource(process.cwd())
    expect(src).toContain('=== src/App.tsx ===')
    expect(src).toContain('function removeTask')
  })
})
```

`triage/prompt.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import type { Ticket } from '../shared/ticket.js'
import { buildPrompt } from './prompt.js'

const report: Ticket = {
  id: 'rpt-x', created: '2026-07-01T00:00:00.000Z', category: 'bug', route: '/',
  status: 'open', title: 'Wrong task deleted', description: 'Filtered then deleted, wrong one vanished.',
}

describe('buildPrompt', () => {
  it('includes the report, issues, other tickets, and source', () => {
    const p = buildPrompt(report, {
      tickets: [{ ...report, id: 'rpt-other', title: 'Other ticket', status: 'triaged' }],
      issues: [{ number: 12, title: 'Safari issue', body: 'b', state: 'closed', html_url: 'https://x/12' }],
      source: '=== src/App.tsx ===\ncode here',
    })
    expect(p).toContain('Wrong task deleted')
    expect(p).toContain('Safari issue')
    expect(p).toContain('rpt-other')
    expect(p).toContain('=== src/App.tsx ===')
    expect(p).not.toContain('rpt-x is a duplicate of itself') // sanity: report itself not in corpus list
  })

  it('excludes the report under triage from the ticket corpus', () => {
    const p = buildPrompt(report, { tickets: [report], issues: [], source: '' })
    expect(p.split('rpt-x').length - 1).toBe(1) // appears once (as the report), not again in corpus
  })
})
```

Run both → FAIL.

- [ ] **Step 2: Write the implementations**

`triage/corpus.ts`:

```ts
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parseTicket, type Ticket } from '../shared/ticket.js'

export interface Issue {
  number: number
  title: string
  body: string
  state: 'open' | 'closed'
  html_url: string
}

export function loadTickets(reportsDir: string): Ticket[] {
  let files: string[]
  try {
    files = readdirSync(reportsDir).filter((f) => f.endsWith('.md'))
  } catch {
    return []
  }
  return files
    .sort()
    .map((f) => parseTicket(readFileSync(join(reportsDir, f), 'utf8')))
}

export async function loadIssues(
  env: { GITHUB_TOKEN?: string; GITHUB_REPO?: string },
  fixturePath: string,
): Promise<{ issues: Issue[]; source: 'github' | 'fixture' }> {
  if (env.GITHUB_TOKEN && env.GITHUB_REPO) {
    try {
      const res = await fetch(
        `https://api.github.com/repos/${env.GITHUB_REPO}/issues?state=all&per_page=100`,
        { headers: { authorization: `Bearer ${env.GITHUB_TOKEN}`, accept: 'application/vnd.github+json' } },
      )
      if (res.ok) {
        const raw = (await res.json()) as (Issue & { pull_request?: unknown })[]
        return { issues: raw.filter((i) => !i.pull_request), source: 'github' }
      }
      console.warn(`GitHub issues fetch failed (${res.status}); using fixture`)
    } catch (err) {
      console.warn('GitHub issues fetch failed; using fixture:', err)
    }
  }
  const issues = JSON.parse(readFileSync(fixturePath, 'utf8')) as Issue[]
  return { issues, source: 'fixture' }
}

export function loadSource(rootDir: string): string {
  const parts: string[] = []
  for (const dir of ['src', 'shared']) {
    for (const f of readdirSync(join(rootDir, dir)).sort()) {
      if (!/\.(ts|tsx)$/.test(f) || f.endsWith('.test.ts')) continue
      parts.push(`=== ${dir}/${f} ===\n${readFileSync(join(rootDir, dir, f), 'utf8')}`)
    }
  }
  return parts.join('\n\n')
}
```

`triage/prompt.ts`:

```ts
import type { Ticket } from '../shared/ticket.js'
import type { Issue } from './corpus.js'

export interface Corpus {
  tickets: Ticket[]
  issues: Issue[]
  source: string
}

export function buildPrompt(report: Ticket, corpus: Corpus): string {
  const otherTickets = corpus.tickets.filter((t) => t.id !== report.id)
  const issueList = corpus.issues
    .map((i) => `- [${i.state}] #${i.number} ${i.title} (${i.html_url})\n  ${i.body.replaceAll('\n', ' ').slice(0, 300)}`)
    .join('\n')
  const ticketList = otherTickets
    .map((t) => `- [${t.status}] ${t.id}: ${t.title}\n  ${t.description.replaceAll('\n', ' ').slice(0, 300)}`)
    .join('\n')

  return `You are triaging a user-submitted report for a small task-manager web app.

## The report
Title: ${report.title}
Category: ${report.category}
Route: ${report.route}
Description:
${report.description}
${report.state !== undefined ? `App state snapshot at submit time:\n${JSON.stringify(report.state, null, 2)}` : 'No app state was captured (sensitive mode).'}

## Existing GitHub issues (open and closed)
${issueList || '(none)'}

## Other local tickets
${ticketList || '(none)'}

## Application source code
${corpus.source}

## Your task
Decide exactly one verdict:
- "duplicate" — the report describes the same underlying problem as an existing GitHub issue (open OR closed) or another local ticket. Set duplicate_of to that issue's html_url or the ticket id.
- "diagnosed" — a real, distinct bug you can locate in the source above. Fill diagnosis with the file, the function or region, the root cause, and a short fix sketch.
- "needs-info" — plausibly real, but too vague to locate in the code. Do NOT invent a diagnosis; abstain.

Also pick one short kebab-case label (e.g. "bug:state", "bug:ui", "feature-request", "needs-info") and a confidence.`
}
```

- [ ] **Step 3: Run tests, verify pass** — `npx vitest run triage/` → green.

- [ ] **Step 4: Commit**

```bash
git add triage/corpus.ts triage/prompt.ts triage/corpus.test.ts triage/prompt.test.ts \
  && git commit -m "feat: triage corpus loading and prompt assembly"
```

---

### Task 9: Claude client + pipeline with write-back

**Files:**
- Create: `triage/claude.ts`, `triage/pipeline.ts`
- Test: `triage/pipeline.test.ts`

**Interfaces:**
- Consumes: `isNoise`, `buildPrompt`, `loadTickets`, `Ticket`, `TriageResult`, `writeTicket` (from `server/store.js`).
- Produces:
  - `diagnoseWithClaude(prompt: string): Promise<TriageResult>` — real API call, `claude-sonnet-5`, structured output via zod.
  - `runTriage(opts: { reportsDir: string; corpus: Corpus; diagnose: (prompt: string) => Promise<TriageResult> }): Promise<TriageOutcome[]>` where `TriageOutcome = { ticket: Ticket; result: TriageResult }`. Pipeline mutates ticket files: `status → 'triaged'`, `triage` frontmatter set, `## Triage` body section appended.

- [ ] **Step 1: Write the failing test**

`triage/pipeline.test.ts`:

```ts
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { parseTicket, serializeTicket, type Ticket, type TriageResult } from '../shared/ticket.js'
import { runTriage } from './pipeline.js'

const mk = (id: string, title: string, description: string): Ticket => ({
  id, created: '2026-07-01T00:00:00.000Z', category: 'bug', route: '/',
  status: 'open', title, description,
})

const diagnosed: TriageResult = {
  verdict: 'diagnosed', label: 'bug:state', confidence: 'high', duplicateOf: null,
  diagnosis: { file: 'src/App.tsx', location: 'removeTask', cause: 'filtered index vs full array', fixSketch: 'delete by task id' },
}

function setup(tickets: Ticket[]) {
  const dir = mkdtempSync(join(tmpdir(), 'pipe-'))
  for (const t of tickets) writeFileSync(join(dir, `${t.id}.md`), serializeTicket(t))
  return dir
}

describe('runTriage', () => {
  it('marks noise without calling the model', async () => {
    const dir = setup([mk('rpt-noise', 'test', 'test test asdf')])
    const diagnose = vi.fn()
    const outcomes = await runTriage({ reportsDir: dir, corpus: { tickets: [], issues: [], source: '' }, diagnose })
    expect(diagnose).not.toHaveBeenCalled()
    expect(outcomes[0].result.verdict).toBe('noise')
    const written = parseTicket(readFileSync(join(dir, 'rpt-noise.md'), 'utf8'))
    expect(written.status).toBe('triaged')
    expect(written.triage?.verdict).toBe('noise')
  })

  it('diagnoses real reports and writes results back', async () => {
    const t = mk('rpt-real', 'Wrong task deleted', 'Filtered to Active, deleted top task, wrong one vanished.')
    const dir = setup([t])
    const diagnose = vi.fn().mockResolvedValue(diagnosed)
    const outcomes = await runTriage({
      reportsDir: dir,
      corpus: { tickets: [t], issues: [], source: 'code' },
      diagnose,
    })
    expect(diagnose).toHaveBeenCalledOnce()
    expect(outcomes[0].result).toEqual(diagnosed)
    const written = readFileSync(join(dir, 'rpt-real.md'), 'utf8')
    const parsed = parseTicket(written)
    expect(parsed.status).toBe('triaged')
    expect(parsed.triage).toEqual(diagnosed)
    expect(written).toContain('## Triage')
    expect(written).toContain('removeTask')
  })

  it('skips tickets that are already triaged', async () => {
    const t: Ticket = { ...mk('rpt-done', 'Old', 'Already handled report with enough text.'), status: 'triaged' }
    const dir = setup([t])
    const diagnose = vi.fn()
    const outcomes = await runTriage({ reportsDir: dir, corpus: { tickets: [t], issues: [], source: '' }, diagnose })
    expect(outcomes).toHaveLength(0)
    expect(diagnose).not.toHaveBeenCalled()
  })
})
```

Run → FAIL.

- [ ] **Step 2: Write the implementations**

`triage/claude.ts`:

```ts
import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { z } from 'zod'
import type { TriageResult } from '../shared/ticket.js'

export const MODEL = 'claude-sonnet-5'

const TriageSchema = z.object({
  verdict: z.enum(['duplicate', 'diagnosed', 'needs-info']),
  duplicate_of: z.string().nullable().describe('Issue html_url or local ticket id when verdict is duplicate'),
  label: z.string().describe('Short kebab-case label'),
  confidence: z.enum(['low', 'medium', 'high']),
  diagnosis: z
    .object({
      file: z.string(),
      location: z.string(),
      cause: z.string(),
      fix_sketch: z.string(),
    })
    .nullable()
    .describe('Required when verdict is diagnosed, null otherwise'),
})

export function requireApiKey(): void {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('ANTHROPIC_API_KEY is not set — triage needs it to diagnose reports. Export it and re-run.')
    process.exit(1)
  }
}

export async function diagnoseWithClaude(prompt: string): Promise<TriageResult> {
  const client = new Anthropic()
  const response = await client.messages.parse({
    model: MODEL,
    max_tokens: 4096,
    messages: [{ role: 'user', content: prompt }],
    output_config: { format: zodOutputFormat(TriageSchema) },
  })
  const out = response.parsed_output
  if (!out) throw new Error('Model returned no parseable triage result')
  return {
    verdict: out.verdict,
    label: out.label,
    confidence: out.confidence,
    duplicateOf: out.duplicate_of,
    diagnosis: out.diagnosis
      ? { file: out.diagnosis.file, location: out.diagnosis.location, cause: out.diagnosis.cause, fixSketch: out.diagnosis.fix_sketch }
      : null,
  }
}
```

`triage/pipeline.ts`:

```ts
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseTicket, serializeTicket, type Ticket, type TriageResult } from '../shared/ticket.js'
import { loadTickets, type Issue } from './corpus.js'
import { isNoise } from './noise.js'
import { buildPrompt, type Corpus } from './prompt.js'

export interface TriageOutcome {
  ticket: Ticket
  result: TriageResult
}

const NOISE: TriageResult = {
  verdict: 'noise', label: 'noise', confidence: 'high', duplicateOf: null, diagnosis: null,
}

export async function runTriage(opts: {
  reportsDir: string
  corpus: Corpus
  diagnose: (prompt: string) => Promise<TriageResult>
}): Promise<TriageOutcome[]> {
  const open = loadTickets(opts.reportsDir).filter((t) => t.status === 'open')
  const outcomes: TriageOutcome[] = []

  for (const ticket of open) {
    const result = isNoise(ticket) ? { ...NOISE } : await opts.diagnose(buildPrompt(ticket, opts.corpus))
    writeBack(ticket, result, opts.reportsDir)
    outcomes.push({ ticket, result })
  }
  return outcomes
}

function writeBack(ticket: Ticket, result: TriageResult, reportsDir: string): void {
  const file = join(reportsDir, `${ticket.id}.md`)
  const current = parseTicket(readFileSync(file, 'utf8'))
  const updated: Ticket = { ...current, status: 'triaged', triage: result }
  let md = serializeTicket(updated)
  md += `\n## Triage\n\n- **Verdict:** ${result.verdict}\n- **Label:** ${result.label}\n- **Confidence:** ${result.confidence}\n`
  if (result.duplicateOf) md += `- **Duplicate of:** ${result.duplicateOf}\n`
  if (result.diagnosis) {
    md += `\n**Diagnosis** — \`${result.diagnosis.file}\` (${result.diagnosis.location})\n\n${result.diagnosis.cause}\n\n**Fix sketch:** ${result.diagnosis.fixSketch}\n`
  }
  writeFileSync(file, md)
}
```

Note: `parseTicket` takes the body's first `#` line as title and the rest as description — appending `## Triage` to the body means a re-parse would fold it into `description`. That is acceptable for `triaged` tickets (they're never re-triaged), but the pipeline must keep skipping non-`open` tickets, which it does.

- [ ] **Step 3: Run tests, verify pass** — `npx vitest run triage/pipeline.test.ts` → 3 passed. Then `npm test` → all green.

- [ ] **Step 4: Commit**

```bash
git add triage/claude.ts triage/pipeline.ts triage/pipeline.test.ts \
  && git commit -m "feat: triage pipeline with Claude diagnosis and ticket write-back"
```

---

### Task 10: Triage CLI + summary output

**Files:**
- Create: `triage/summary.ts`, `triage/index.ts`
- Test: `triage/summary.test.ts`

**Interfaces:**
- Consumes: `TriageOutcome[]` from Task 9; `loadIssues`, `loadSource`, `loadTickets` from Task 8; `requireApiKey`, `diagnoseWithClaude` from Task 9.
- Produces: `renderSummary(outcomes: TriageOutcome[], meta: { issueSource: string }): string` (used for both stdout and `triage-summary.md`); `npm run triage` end-to-end.

- [ ] **Step 1: Write the failing test**

`triage/summary.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import type { TriageOutcome } from './pipeline.js'
import { renderSummary } from './summary.js'

const mk = (id: string, title: string, verdict: 'noise' | 'duplicate' | 'diagnosed' | 'needs-info'): TriageOutcome => ({
  ticket: {
    id, created: '', category: 'bug', route: '/', status: 'open', title, description: 'd',
  },
  result: {
    verdict,
    label: verdict === 'diagnosed' ? 'bug:state' : verdict,
    confidence: 'high',
    duplicateOf: verdict === 'duplicate' ? 'https://github.com/x/y/issues/12' : null,
    diagnosis:
      verdict === 'diagnosed'
        ? { file: 'src/App.tsx', location: 'removeTask', cause: 'index mismatch', fixSketch: 'delete by id' }
        : null,
  },
})

describe('renderSummary', () => {
  it('groups outcomes by verdict with counts and details', () => {
    const s = renderSummary(
      [mk('rpt-1', 'Wrong delete', 'diagnosed'), mk('rpt-2', 'test', 'noise'), mk('rpt-3', 'Lost tasks', 'duplicate'), mk('rpt-4', 'Sluggish', 'needs-info')],
      { issueSource: 'fixture' },
    )
    expect(s).toContain('Diagnosed (1)')
    expect(s).toContain('Duplicates (1)')
    expect(s).toContain('Noise (1)')
    expect(s).toContain('Needs info (1)')
    expect(s).toContain('src/App.tsx')
    expect(s).toContain('issues/12')
    expect(s).toContain('fixture')
  })

  it('handles an empty run', () => {
    expect(renderSummary([], { issueSource: 'github' })).toContain('No open reports')
  })
})
```

Run → FAIL.

- [ ] **Step 2: Write the implementations**

`triage/summary.ts`:

```ts
import type { TriageOutcome } from './pipeline.js'

export function renderSummary(outcomes: TriageOutcome[], meta: { issueSource: string }): string {
  if (outcomes.length === 0) return 'No open reports to triage. Run `npm run seed` to load sample data.\n'

  const by = (v: string) => outcomes.filter((o) => o.result.verdict === v)
  const lines: string[] = [
    `# Triage summary`,
    ``,
    `${outcomes.length} report(s) triaged — dedupe corpus: local tickets + ${meta.issueSource} issues`,
    ``,
  ]

  const diagnosed = by('diagnosed')
  lines.push(`## 🔬 Diagnosed (${diagnosed.length})`, ``)
  for (const { ticket, result } of diagnosed) {
    lines.push(
      `### ${ticket.id} — ${ticket.title}`,
      `- label: \`${result.label}\` · confidence: ${result.confidence}`,
      `- ${result.diagnosis!.file} (${result.diagnosis!.location}): ${result.diagnosis!.cause}`,
      `- fix sketch: ${result.diagnosis!.fixSketch}`,
      ``,
    )
  }

  const dupes = by('duplicate')
  lines.push(`## ↔ Duplicates (${dupes.length})`, ``)
  for (const { ticket, result } of dupes) lines.push(`- ${ticket.id} — "${ticket.title}" → ${result.duplicateOf}`)

  const needsInfo = by('needs-info')
  lines.push(``, `## ❓ Needs info (${needsInfo.length})`, ``)
  for (const { ticket } of needsInfo) lines.push(`- ${ticket.id} — "${ticket.title}"`)

  const noise = by('noise')
  lines.push(``, `## ✂ Noise (${noise.length})`, ``)
  for (const { ticket } of noise) lines.push(`- ${ticket.id} — "${ticket.title}" (filtered heuristically, no tokens spent)`)

  lines.push(``)
  return lines.join('\n')
}
```

`triage/index.ts`:

```ts
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { diagnoseWithClaude, MODEL, requireApiKey } from './claude.js'
import { loadIssues, loadSource, loadTickets } from './corpus.js'
import { isNoise } from './noise.js'
import { runTriage } from './pipeline.js'
import { renderSummary } from './summary.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const reportsDir = join(root, 'reports')

async function main() {
  const open = loadTickets(reportsDir).filter((t) => t.status === 'open')
  if (open.length === 0) {
    console.log('No open reports to triage. Run `npm run seed` to load sample data.')
    return
  }
  // Only demand a key if something will actually reach the model
  if (open.some((t) => !isNoise(t))) requireApiKey()

  const { issues, source: issueSource } = await loadIssues(process.env, join(root, 'seed/fixtures/issues.json'))
  console.log(`Triaging ${open.length} report(s) with ${MODEL} — dedupe against ${issues.length} ${issueSource} issue(s)…\n`)

  const outcomes = await runTriage({
    reportsDir,
    corpus: { tickets: loadTickets(reportsDir), issues, source: loadSource(root) },
    diagnose: diagnoseWithClaude,
  })

  const summary = renderSummary(outcomes, { issueSource })
  console.log(summary)
  writeFileSync(join(root, 'triage-summary.md'), summary)
  console.log('Written to triage-summary.md — ticket files updated in reports/.')
}

main().catch((err) => {
  console.error('Triage failed:', err instanceof Error ? err.message : err)
  process.exit(1)
})
```

- [ ] **Step 3: Run tests, verify pass** — `npm test` → all green.

- [ ] **Step 4: Verify the no-key failure mode**

Run: `env -u ANTHROPIC_API_KEY npm run triage` (after `npm run seed`)
Expected: exits 1 with the single clear `ANTHROPIC_API_KEY is not set…` line.

- [ ] **Step 5: Commit**

```bash
git add triage/ && git commit -m "feat: triage CLI with grouped summary output"
```

---

### Task 11: Live smoke test + full demo run

**Files:**
- Create: `triage/live.test.ts`

- [ ] **Step 1: Write the live smoke test (skipped without key)**

`triage/live.test.ts`:

```ts
import { describe, expect, it } from 'vitest'
import { buildPrompt } from './prompt.js'
import { diagnoseWithClaude } from './claude.js'
import { loadSource } from './corpus.js'
import type { Ticket } from '../shared/ticket.js'

const hasKey = Boolean(process.env.ANTHROPIC_API_KEY)

describe.skipIf(!hasKey)('live triage smoke test', () => {
  it('diagnoses the filter/delete bug against the real source', async () => {
    const report: Ticket = {
      id: 'rpt-smoke', created: new Date(0).toISOString(), category: 'bug', route: '/', status: 'open',
      title: 'Deleted the wrong task while filtering',
      description: 'Filtered to Active, clicked delete on the first visible task, but a different task was removed.',
    }
    const result = await diagnoseWithClaude(
      buildPrompt(report, { tickets: [], issues: [], source: loadSource(process.cwd()) }),
    )
    expect(result.verdict).toBe('diagnosed')
    expect(result.diagnosis?.file).toContain('App.tsx')
  }, 120_000)
})
```

- [ ] **Step 2: Run it live** — `npx vitest run triage/live.test.ts` with the key set. Expected: 1 passed (Claude finds `removeTask` in `src/App.tsx`). If the model returns `needs-info` or the wrong file, improve the prompt (Task 8) — not the test.

- [ ] **Step 3: Full demo run**

```bash
rm -rf reports && npm run seed && npm run triage
```

Expected outcome against the six seeds: 3 diagnosed (each pointing at the real planted bug), 1 duplicate (→ fixture issue #12), 1 noise, 1 needs-info. If any seed lands in the wrong bucket, tune prompt wording or seed phrasing until the out-of-box demo is honest AND correct. `triage-summary.md` exists; all six ticket files now `status: triaged` with `## Triage` sections.

- [ ] **Step 4: Commit**

```bash
git add triage/live.test.ts && git commit -m "test: live triage smoke test (skipped without API key)"
```

---

### Task 12: README + demo capture

**Files:**
- Create: `README.md`, `docs/demo/report-a-bug.gif`, `docs/demo/triage-output.png`

- [ ] **Step 1: Capture the demo assets**

1. `npm run dev`; use Chrome automation (gif_creator) to record: open app → add tasks → open "Report a bug" → fill in → toggle sensitive mode off → submit → "Sent ✓". Save as `docs/demo/report-a-bug.gif`.
2. Run `rm -rf reports && npm run seed && npm run triage`; capture the terminal summary as a high-DPI (≥2×) image → `docs/demo/triage-output.png`. (Render the summary in a styled HTML view and screenshot at 2× if terminal capture looks poor — quality gate: crisp text at README width.)

- [ ] **Step 2: Write `README.md`**

Structure (lead with the demo):

```markdown
# triagepilot

An AI-triaged in-app feedback loop: users report bugs from inside the app; Claude
reads the reports, filters noise, dedupes against existing issues, and diagnoses
the real ones against the actual source code.

![Reporting a bug in-app](docs/demo/report-a-bug.gif)
![Triage output](docs/demo/triage-output.png)

## How it works
[two halves: reporter widget → Markdown tickets in reports/ (a first-class local
issue tracker with a status lifecycle); triage CLI → heuristic noise filter →
dedupe corpus (local tickets + GitHub issues or checked-in fixture) → one
claude-sonnet-5 call per report with the app source inlined → verdicts written
back into the ticket files + triage-summary.md]

## Run it
    npm install
    npm run dev            # app on :5173, report API on :3001
    npm run seed           # load 6 sample reports (3 real bugs, 1 duplicate, 1 noise, 1 vague)
    ANTHROPIC_API_KEY=... npm run triage

## The planted bugs
[table: 3 deliberate bugs in src/App.tsx, what each seed report describes,
what triage finds — the diagnoses are verifiable against the source]

## Sensitive mode
[one paragraph: stripping happens client-side before the POST]

## GitHub mirroring (optional)
[GITHUB_TOKEN + GITHUB_REPO envs; strictly additive; note that the server's
token authors the issues, so a public deployment should use a bot account and
rate-limit the endpoint]

## Ticket format
[frontmatter example; note that reports/ is gitignored by default and removing
one line makes it a persistent in-repo tracker]

MIT © Farshad Pasbani
```

Write it out fully (no placeholders), with the real triage results from Task 11 in the planted-bugs table.

- [ ] **Step 3: Commit**

```bash
git add README.md docs/demo/ && git commit -m "docs: README with demo capture"
```

---

### Task 13: Publish

- [ ] **Step 1: Final verification** — `npm test` green; `npm run build` succeeds; `rm -rf reports && npm run seed && npm run triage` produces the honest 3/1/1/1 split; `git status` clean.
- [ ] **Step 2: Create the public repo and push** (confirm with user before pushing):

```bash
env -u GITHUB_TOKEN gh repo create farshadpasbani/triagepilot --public --source . --push
```

- [ ] **Step 3: Optionally file the three fixture issues for real** (numbers will differ from the fixture; the fixture remains the offline dedupe corpus regardless).
