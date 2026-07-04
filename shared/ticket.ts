import matter from 'gray-matter'

export type Category = 'bug' | 'feature' | 'other'
export type Status = 'open' | 'triaged' | 'closed'

export interface Diagnosis {
  file: string
  location: string
  cause: string
  fixSketch: string
}

export interface TriageResult {
  verdict: 'noise' | 'duplicate' | 'diagnosed' | 'needs-info'
  label: string
  confidence: 'low' | 'medium' | 'high'
  duplicateOf: string | null
  diagnosis?: Diagnosis | null
}

export interface TicketFrontmatter {
  id: string
  created: string
  category: Category
  route: string
  status: Status
  browser?: { userAgent: string; viewport: string }
  state?: unknown
  screenshot?: string
  github?: string
  triage?: TriageResult
}

export interface Ticket extends TicketFrontmatter {
  title: string
  description: string
}

export function serializeTicket(t: Ticket): string {
  const { title, description, ...fm } = t
  // strip undefined optionals so frontmatter stays clean
  const data = Object.fromEntries(Object.entries(fm).filter(([, v]) => v !== undefined))
  const body = `# ${title}\n\n${description}\n`
  return matter.stringify(body, data)
}

export function parseTicket(md: string): Ticket {
  const { data, content } = matter(md)
  const lines = content.trim().split('\n')
  const title = lines[0]?.replace(/^#\s*/, '') ?? ''
  const description = lines.slice(1).join('\n').trim()
  return { ...(data as TicketFrontmatter), title, description }
}
