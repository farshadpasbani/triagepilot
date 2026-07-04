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
