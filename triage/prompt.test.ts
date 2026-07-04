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
