import type { TriageOutcome } from './pipeline.js'

export function renderSummary(outcomes: TriageOutcome[], meta: { issueSource: string }): string {
  if (outcomes.length === 0) return 'No open reports to triage. Run `npm run seed` to load sample data.\n'

  const by = (v: string) => outcomes.filter((o) => o.result.verdict === v)
  const lines: string[] = [
    `# Triage summary`,
    ``,
    `${outcomes.length} report(s) triaged — dedupe corpus: local tickets + ${meta.issueSource} issues`,
    ``,
  ]

  const diagnosed = by('diagnosed')
  lines.push(`## 🔬 Diagnosed (${diagnosed.length})`, ``)
  for (const { ticket, result } of diagnosed) {
    lines.push(
      `### ${ticket.id} — ${ticket.title}`,
      `- label: \`${result.label}\` · confidence: ${result.confidence}`,
      `- ${result.diagnosis!.file} (${result.diagnosis!.location}): ${result.diagnosis!.cause}`,
      `- fix sketch: ${result.diagnosis!.fixSketch}`,
      ``,
    )
  }

  const dupes = by('duplicate')
  lines.push(`## ↔ Duplicates (${dupes.length})`, ``)
  for (const { ticket, result } of dupes) lines.push(`- ${ticket.id} — "${ticket.title}" → ${result.duplicateOf}`)

  const needsInfo = by('needs-info')
  lines.push(``, `## ❓ Needs info (${needsInfo.length})`, ``)
  for (const { ticket } of needsInfo) lines.push(`- ${ticket.id} — "${ticket.title}"`)

  const noise = by('noise')
  lines.push(``, `## ✂ Noise (${noise.length})`, ``)
  for (const { ticket } of noise) lines.push(`- ${ticket.id} — "${ticket.title}" (filtered heuristically, no tokens spent)`)

  lines.push(``)
  return lines.join('\n')
}
