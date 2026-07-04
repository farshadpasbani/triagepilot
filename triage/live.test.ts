import { describe, expect, it } from 'vitest'
import type { Ticket } from '../shared/ticket.js'
import { diagnoseWithClaude } from './claude.js'
import { loadSource } from './corpus.js'
import { buildPrompt } from './prompt.js'

const hasKey = Boolean(process.env.ANTHROPIC_API_KEY)

describe.skipIf(!hasKey)('live triage smoke test', () => {
  it('diagnoses the filter/delete bug against the real source', async () => {
    const report: Ticket = {
      id: 'rpt-smoke',
      created: new Date(0).toISOString(),
      category: 'bug',
      route: '/',
      status: 'open',
      title: 'Deleted the wrong task while filtering',
      description:
        'Filtered to Active, clicked delete on the first visible task, but a different task was removed.',
    }
    const result = await diagnoseWithClaude(
      buildPrompt(report, { tickets: [], issues: [], source: loadSource(process.cwd()) }),
    )
    expect(result.verdict).toBe('diagnosed')
    expect(result.diagnosis?.file).toContain('App.tsx')
  }, 120_000)
})
