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

export function writeBack(ticket: Ticket, result: TriageResult, reportsDir: string): void {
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
