import type { Category } from '../shared/ticket.js'

export interface Screenshot {
  filename: string
  data: string // base64
}

export interface ReportInput {
  title: string
  description: string
  category: Category
  route: string
  state: unknown
  browser: { userAgent: string; viewport: string }
  screenshot?: Screenshot
  sensitive: boolean
}

export interface ReportPayload {
  title: string
  description: string
  category: Category
  route: string
  browser: { userAgent: string; viewport: string }
  state?: unknown
  screenshot?: Screenshot
  sensitive: boolean
}

// Sensitive mode strips app state and screenshots CLIENT-SIDE:
// the data never leaves the browser.
export function buildReport(input: ReportInput): ReportPayload {
  const base: ReportPayload = {
    title: input.title.trim(),
    description: input.description.trim(),
    category: input.category,
    route: input.route,
    browser: input.browser,
    sensitive: input.sensitive,
  }
  if (input.sensitive) return base
  return { ...base, state: input.state, screenshot: input.screenshot }
}
