import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { serializeTicket, type Category, type Ticket } from '../shared/ticket.js'

export interface IncomingReport {
  title: string
  description: string
  category: Category
  route: string
  browser?: { userAgent: string; viewport: string }
  state?: unknown
  screenshot?: { filename: string; data: string }
  sensitive?: boolean
}

export function storeReport(payload: IncomingReport, reportsDir: string): Ticket {
  const id = `rpt-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${randomBytes(3).toString('hex')}`
  mkdirSync(reportsDir, { recursive: true })

  let screenshot: string | undefined
  if (payload.screenshot) {
    const ext = payload.screenshot.filename.split('.').pop() ?? 'png'
    const name = `${id}.${ext}`
    mkdirSync(join(reportsDir, 'attachments'), { recursive: true })
    writeFileSync(join(reportsDir, 'attachments', name), Buffer.from(payload.screenshot.data, 'base64'))
    screenshot = `attachments/${name}`
  }

  const ticket: Ticket = {
    id,
    created: new Date().toISOString(),
    category: payload.category,
    route: payload.route,
    status: 'open',
    browser: payload.browser,
    state: payload.state,
    screenshot,
    title: payload.title.trim(),
    description: payload.description.trim(),
  }
  writeTicket(ticket, reportsDir)
  return ticket
}

export function writeTicket(ticket: Ticket, reportsDir: string): string {
  const file = join(reportsDir, `${ticket.id}.md`)
  writeFileSync(file, serializeTicket(ticket))
  return file
}
