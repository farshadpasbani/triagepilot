import { mkdtempSync, readFileSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import request from 'supertest'
import { describe, expect, it, vi } from 'vitest'
import { parseTicket } from '../shared/ticket.js'
import { createApp } from './app.js'
import { mirrorToGitHub } from './github.js'

const payload = {
  title: 'Wrong task deleted',
  description: 'Filtered to Active, deleted the top task, a different one vanished.',
  category: 'bug',
  route: '/',
  browser: { userAgent: 'UA', viewport: '800x600' },
  state: { tasks: [], filter: 'active' },
  sensitive: false,
}

function freshDir() {
  return mkdtempSync(join(tmpdir(), 'reports-'))
}

describe('POST /api/reports', () => {
  it('stores a report as a Markdown ticket', async () => {
    const dir = freshDir()
    const res = await request(createApp({ reportsDir: dir })).post('/api/reports').send(payload)
    expect(res.status).toBe(201)
    const files = readdirSync(dir).filter((f) => f.endsWith('.md'))
    expect(files).toHaveLength(1)
    const t = parseTicket(readFileSync(join(dir, files[0]), 'utf8'))
    expect(t.title).toBe(payload.title)
    expect(t.status).toBe('open')
    expect(t.state).toEqual(payload.state)
  })

  it('saves a screenshot attachment and references it', async () => {
    const dir = freshDir()
    const res = await request(createApp({ reportsDir: dir }))
      .post('/api/reports')
      .send({ ...payload, screenshot: { filename: 'shot.png', data: Buffer.from('png-bytes').toString('base64') } })
    expect(res.status).toBe(201)
    const files = readdirSync(dir)
    const attachment = readdirSync(join(dir, 'attachments'))[0]
    expect(attachment).toMatch(/\.png$/)
    const t = parseTicket(readFileSync(join(dir, files.find((f) => f.endsWith('.md'))!), 'utf8'))
    expect(t.screenshot).toBe(`attachments/${attachment}`)
  })

  it('rejects empty titles', async () => {
    const res = await request(createApp({ reportsDir: freshDir() }))
      .post('/api/reports').send({ ...payload, title: '   ' })
    expect(res.status).toBe(400)
  })

  it('records the mirror URL when mirroring succeeds', async () => {
    const mirror = vi.fn().mockResolvedValue('https://github.com/x/y/issues/1')
    const dir = freshDir()
    const res = await request(createApp({ reportsDir: dir, mirror })).post('/api/reports').send(payload)
    expect(res.body.github).toBe('https://github.com/x/y/issues/1')
    const file = readdirSync(dir).find((f) => f.endsWith('.md'))!
    expect(parseTicket(readFileSync(join(dir, file), 'utf8')).github).toBe('https://github.com/x/y/issues/1')
  })
})

describe('mirrorToGitHub', () => {
  it('is a no-op without token/repo — no network call attempted', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    const result = await mirrorToGitHub(
      { id: 'x', created: '', category: 'bug', route: '/', status: 'open', title: 'T', description: 'D' },
      {},
    )
    expect(result).toBeNull()
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })
})
