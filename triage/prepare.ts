import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { TriageResult } from '../shared/ticket.js'
import { loadIssues, loadSource, loadTickets } from './corpus.js'
import { isNoise } from './noise.js'
import { writeBack, type TriageOutcome } from './pipeline.js'
import { buildPrompt, type Corpus } from './prompt.js'

export interface PrepareResult {
  noise: TriageOutcome[]
  prompts: string[]
}

const NOISE: TriageResult = {
  verdict: 'noise', label: 'noise', confidence: 'high', duplicateOf: null, diagnosis: null,
}

export function prepare(reportsDir: string, workDir: string, corpus: Corpus, issueSource = 'fixture'): PrepareResult {
  mkdirSync(workDir, { recursive: true })
  const open = loadTickets(reportsDir).filter((t) => t.status === 'open')

  const noise: TriageOutcome[] = []
  const prompts: string[] = []

  for (const ticket of open) {
    if (isNoise(ticket)) {
      writeBack(ticket, NOISE, reportsDir)
      noise.push({ ticket, result: NOISE })
      continue
    }
    const prompt = buildPrompt(ticket, corpus)
    const header = [
      `<!-- triagepilot work item: ${ticket.id} -->`,
      `<!-- Write your verdict as JSON to: triage-work/${ticket.id}.verdict.json -->`,
      `<!-- JSON shape: {"verdict":"duplicate|diagnosed|needs-info","duplicate_of":string|null,"label":string,"confidence":"low|medium|high","diagnosis":{"file":string,"location":string,"cause":string,"fix_sketch":string}|null} -->`,
      ``,
      prompt,
    ].join('\n')
    writeFileSync(join(workDir, `${ticket.id}.md`), header)
    prompts.push(ticket.id)
  }

  const manifest = {
    issueSource,
    noise: noise.map((o) => ({ id: o.ticket.id, title: o.ticket.title })),
    pending: prompts.map((id) => ({ id, title: open.find((t) => t.id === id)!.title })),
  }
  writeFileSync(join(workDir, 'manifest.json'), JSON.stringify(manifest, null, 2))

  return { noise, prompts }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..')
  const reportsDir = join(root, 'reports')
  const workDir = join(root, 'triage-work')
  ;(async () => {
    const { issues, source: issueSource } = await loadIssues(process.env, join(root, 'seed/fixtures/issues.json'))
    const corpus: Corpus = { tickets: loadTickets(reportsDir), issues, source: loadSource(root) }
    const result = prepare(reportsDir, workDir, corpus, issueSource)
    console.log(`Marked ${result.noise.length} noise report(s), wrote ${result.prompts.length} prompt file(s) into triage-work/ (dedupe against ${issues.length} ${issueSource} issue(s)).`)
    if (result.prompts.length > 0) {
      console.log('Answer each prompt file, writing the verdict JSON alongside it, then run `npm run triage:apply`.')
    }
  })().catch((err) => {
    console.error('Prepare failed:', err instanceof Error ? err.message : err)
    process.exit(1)
  })
}
