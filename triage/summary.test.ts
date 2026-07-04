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
