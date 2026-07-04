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
