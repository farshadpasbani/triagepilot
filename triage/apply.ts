import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseTicket, type Ticket } from '../shared/ticket.js'
import { writeBack, type TriageOutcome } from './pipeline.js'
import { toTriageResult, TriageSchema } from './schema.js'
import { renderSummary } from './summary.js'

export interface ApplyResult {
  outcomes: TriageOutcome[]
  missing: string[]
  invalid: { id: string; error: string }[]
}

interface Manifest {
  issueSource?: string
  noise: { id: string; title: string }[]
  pending: { id: string; title: string }[]
}

export function apply(reportsDir: string, workDir: string): ApplyResult {
  const manifest = JSON.parse(readFileSync(join(workDir, 'manifest.json'), 'utf8')) as Manifest

  const outcomes: TriageOutcome[] = []
  const missing: string[] = []
  const invalid: { id: string; error: string }[] = []

  for (const { id } of manifest.pending) {
    let raw: string
    try {
      raw = readFileSync(join(workDir, `${id}.verdict.json`), 'utf8')
    } catch {
      missing.push(id)
      continue
    }

    let json: unknown
    try {
      json = JSON.parse(raw)
    } catch (err) {
      invalid.push({ id, error: err instanceof Error ? err.message : String(err) })
      continue
    }

    const parsed = TriageSchema.safeParse(json)
    if (!parsed.success) {
      invalid.push({ id, error: parsed.error.message })
      continue
    }

    const ticket: Ticket = parseTicket(readFileSync(join(reportsDir, `${id}.md`), 'utf8'))
    const result = toTriageResult(parsed.data)
    writeBack(ticket, result, reportsDir)
    outcomes.push({ ticket, result })
  }

  for (const { id } of manifest.noise) {
    const ticket = parseTicket(readFileSync(join(reportsDir, `${id}.md`), 'utf8'))
    if (ticket.triage) outcomes.push({ ticket, result: ticket.triage })
  }

  const summary = renderSummary(outcomes, { issueSource: manifest.issueSource ?? 'fixture' })
  console.log(summary)
  writeFileSync(join(dirname(reportsDir), 'triage-summary.md'), summary)

  if (missing.length === 0 && invalid.length === 0) {
    rmSync(workDir, { recursive: true, force: true })
  } else {
    console.log(`${missing.length} verdict(s) missing, ${invalid.length} invalid — kept triage-work/ for retry.`)
  }

  return { outcomes, missing, invalid }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..')
  const reportsDir = join(root, 'reports')
  const workDir = join(root, 'triage-work')
  try {
    apply(reportsDir, workDir)
  } catch (err) {
    console.error('Apply failed:', err instanceof Error ? err.message : err)
    process.exit(1)
  }
}
