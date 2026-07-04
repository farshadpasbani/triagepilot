import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { diagnoseWithClaude, MODEL, requireApiKey } from './claude.js'
import { loadIssues, loadSource, loadTickets } from './corpus.js'
import { isNoise } from './noise.js'
import { runTriage } from './pipeline.js'
import { renderSummary } from './summary.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const reportsDir = join(root, 'reports')

async function main() {
  const open = loadTickets(reportsDir).filter((t) => t.status === 'open')
  if (open.length === 0) {
    console.log('No open reports to triage. Run `npm run seed` to load sample data.')
    return
  }
  // Only demand a key if something will actually reach the model
  if (open.some((t) => !isNoise(t))) requireApiKey()

  const { issues, source: issueSource } = await loadIssues(process.env, join(root, 'seed/fixtures/issues.json'))
  console.log(`Triaging ${open.length} report(s) with ${MODEL} — dedupe against ${issues.length} ${issueSource} issue(s)…\n`)

  const outcomes = await runTriage({
    reportsDir,
    corpus: { tickets: loadTickets(reportsDir), issues, source: loadSource(root) },
    diagnose: diagnoseWithClaude,
  })

  const summary = renderSummary(outcomes, { issueSource })
  console.log(summary)
  writeFileSync(join(root, 'triage-summary.md'), summary)
  console.log('Written to triage-summary.md — ticket files updated in reports/.')
}

main().catch((err) => {
  console.error('Triage failed:', err instanceof Error ? err.message : err)
  process.exit(1)
})
