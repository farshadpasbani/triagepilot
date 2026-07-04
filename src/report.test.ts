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
