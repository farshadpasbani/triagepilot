import express from 'express'
import type { Ticket } from '../shared/ticket.js'
import { storeReport, writeTicket, type IncomingReport } from './store.js'

export interface AppOptions {
  reportsDir: string
  mirror?: (t: Ticket) => Promise<string | null>
}

const CATEGORIES = new Set(['bug', 'feature', 'other'])

export function createApp({ reportsDir, mirror }: AppOptions) {
  const app = express()
  app.use(express.json({ limit: '10mb' })) // screenshots arrive base64-encoded

  app.post('/api/reports', async (req, res) => {
    const p = req.body as IncomingReport
    if (!p?.title?.trim() || !p?.description?.trim() || !CATEGORIES.has(p.category)) {
      res.status(400).json({ error: 'title, description and a valid category are required' })
      return
    }
    const ticket = storeReport(p, reportsDir)
    let github: string | null = null
    if (mirror) {
      github = await mirror(ticket)
      if (github) {
        ticket.github = github
        writeTicket(ticket, reportsDir)
      }
    }
    res.status(201).json({ id: ticket.id, file: `${ticket.id}.md`, github })
  })

  return app
}
