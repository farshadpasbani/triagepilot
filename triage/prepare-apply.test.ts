import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseTicket, serializeTicket, type Ticket } from '../shared/ticket.js'
import { prepare } from './prepare.js'
import { apply } from './apply.js'

const mk = (id: string, title: string, description: string): Ticket => ({
  id, created: '2026-07-01T00:00:00.000Z', category: 'bug', route: '/',
  status: 'open', title, description,
})

function setup(tickets: Ticket[]) {
  const reports = mkdtempSync(join(tmpdir(), 'rep-'))
  const work = mkdtempSync(join(tmpdir(), 'work-'))
  for (const t of tickets) writeFileSync(join(reports, `${t.id}.md`), serializeTicket(t))
  return { reports, work }
}

const corpus = { tickets: [], issues: [], source: '=== src/App.tsx ===\ncode' }

describe('prepare', () => {
  it('marks noise immediately and writes prompt files for real reports', () => {
    const { reports, work } = setup([
      mk('rpt-noise', 'test', 'test test asdf'),
      mk('rpt-real', 'Wrong task deleted', 'Filtered to Active, deleted top task, wrong one vanished.'),
    ])
    const result = prepare(reports, work, corpus)
    expect(result.noise).toHaveLength(1)
    expect(result.prompts).toEqual(['rpt-real'])
    expect(parseTicket(readFileSync(join(reports, 'rpt-noise.md'), 'utf8')).status).toBe('triaged')
    expect(parseTicket(readFileSync(join(reports, 'rpt-real.md'), 'utf8')).status).toBe('open')
    const promptFile = readFileSync(join(work, 'rpt-real.md'), 'utf8')
    expect(promptFile).toContain('rpt-real.verdict.json')
    expect(promptFile).toContain('=== src/App.tsx ===')
    const manifest = JSON.parse(readFileSync(join(work, 'manifest.json'), 'utf8'))
    expect(manifest.pending.map((p: { id: string }) => p.id)).toEqual(['rpt-real'])
  })
})

describe('apply', () => {
  it('validates verdicts, writes back, and reports summary', () => {
    const { reports, work } = setup([
      mk('rpt-real', 'Wrong task deleted', 'Filtered to Active, deleted top task, wrong one vanished.'),
    ])
    prepare(reports, work, corpus)
    writeFileSync(join(work, 'rpt-real.verdict.json'), JSON.stringify({
      verdict: 'diagnosed', duplicate_of: null, label: 'bug:state', confidence: 'high',
      diagnosis: { file: 'src/App.tsx', location: 'removeTask', cause: 'filtered index', fix_sketch: 'delete by id' },
    }))
    const result = apply(reports, work)
    expect(result.invalid).toEqual([])
    expect(result.missing).toEqual([])
    const t = parseTicket(readFileSync(join(reports, 'rpt-real.md'), 'utf8'))
    expect(t.status).toBe('triaged')
    expect(t.triage?.verdict).toBe('diagnosed')
    expect(existsSync(join(work, 'manifest.json'))).toBe(false) // workdir cleaned on success
  })

  it('rejects invalid verdicts and leaves the ticket untouched', () => {
    const { reports, work } = setup([
      mk('rpt-real', 'Wrong task deleted', 'Filtered to Active, deleted top task, wrong one vanished.'),
    ])
    prepare(reports, work, corpus)
    writeFileSync(join(work, 'rpt-real.verdict.json'), JSON.stringify({ verdict: 'nonsense' }))
    const result = apply(reports, work)
    expect(result.invalid).toHaveLength(1)
    expect(parseTicket(readFileSync(join(reports, 'rpt-real.md'), 'utf8')).status).toBe('open')
    expect(existsSync(join(work, 'manifest.json'))).toBe(true) // kept for retry
  })

  it('rejects a diagnosed verdict with a null diagnosis and leaves the ticket untouched', () => {
    const { reports, work } = setup([
      mk('rpt-real', 'Wrong task deleted', 'Filtered to Active, deleted top task, wrong one vanished.'),
    ])
    prepare(reports, work, corpus)
    writeFileSync(join(work, 'rpt-real.verdict.json'), JSON.stringify({
      verdict: 'diagnosed', duplicate_of: null, label: 'x', confidence: 'high', diagnosis: null,
    }))
    const result = apply(reports, work)
    expect(result.invalid).toHaveLength(1)
    expect(parseTicket(readFileSync(join(reports, 'rpt-real.md'), 'utf8')).status).toBe('open')
  })

  it('reports missing verdicts without failing the run', () => {
    const { reports, work } = setup([
      mk('rpt-real', 'Wrong task deleted', 'Filtered to Active, deleted top task, wrong one vanished.'),
    ])
    prepare(reports, work, corpus)
    const result = apply(reports, work)
    expect(result.missing).toEqual(['rpt-real'])
  })
})
