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

  it('parses every committed seed report', () => {
    const tickets = loadTickets(join(process.cwd(), 'seed/reports'))
    expect(tickets).toHaveLength(6)
    for (const ticket of tickets) {
      expect(ticket.status).toBe('open')
      expect(ticket.title.length).toBeGreaterThan(0)
      expect(ticket.description.length).toBeGreaterThan(0)
    }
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
