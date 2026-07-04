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
