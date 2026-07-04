import type { Ticket } from '../shared/ticket.js'
import type { Issue } from './corpus.js'

export interface Corpus {
  tickets: Ticket[]
  issues: Issue[]
  source: string
}

export function buildPrompt(report: Ticket, corpus: Corpus): string {
  const otherTickets = corpus.tickets.filter((t) => t.id !== report.id)
  const issueList = corpus.issues
    .map((i) => `- [${i.state}] #${i.number} ${i.title} (${i.html_url})\n  ${i.body.replaceAll('\n', ' ').slice(0, 300)}`)
    .join('\n')
  const ticketList = otherTickets
    .map((t) => `- [${t.status}] ${t.id}: ${t.title}\n  ${t.description.replaceAll('\n', ' ').slice(0, 300)}`)
    .join('\n')

  return `You are triaging a user-submitted report for a small task-manager web app.

## The report
ID: ${report.id}
Title: ${report.title}
Category: ${report.category}
Route: ${report.route}
Description:
${report.description}
${report.state !== undefined ? `App state snapshot at submit time:\n${JSON.stringify(report.state, null, 2)}` : 'No app state was captured (sensitive mode).'}

## Existing GitHub issues (open and closed)
${issueList || '(none)'}

## Other local tickets
${ticketList || '(none)'}

## Application source code
${corpus.source}

## Your task
Decide exactly one verdict:
- "duplicate" — the report describes the same underlying problem as an existing GitHub issue (open OR closed) or another local ticket. Set duplicate_of to that issue's html_url or the ticket id.
- "diagnosed" — a real, distinct bug you can locate in the source above. Fill diagnosis with the file, the function or region, the root cause, and a short fix sketch.
- "needs-info" — plausibly real, but too vague to locate in the code. Do NOT invent a diagnosis; abstain.

Also pick one short kebab-case label (e.g. "bug:state", "bug:ui", "feature-request", "needs-info") and a confidence.`
}
