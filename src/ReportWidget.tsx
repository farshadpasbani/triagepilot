import { useState } from 'react'
import { buildReport, type Screenshot } from './report.js'
import type { Category } from '../shared/ticket.js'

export function ReportWidget({ getState }: { getState: () => unknown }) {
  const [open, setOpen] = useState(false)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [category, setCategory] = useState<Category>('bug')
  const [screenshot, setScreenshot] = useState<Screenshot | undefined>()
  const [sensitive, setSensitive] = useState(false)
  const [status, setStatus] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')

  async function onFile(file: File | undefined) {
    if (!file) return setScreenshot(undefined)
    const bytes = new Uint8Array(await file.arrayBuffer())
    let binary = ''
    for (let i = 0; i < bytes.length; i += 0x8000) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
    }
    setScreenshot({ filename: file.name, data: btoa(binary) })
  }

  async function submit() {
    setStatus('sending')
    const payload = buildReport({
      title,
      description,
      category,
      route: window.location.pathname,
      state: getState(),
      browser: {
        userAgent: navigator.userAgent,
        viewport: `${window.innerWidth}x${window.innerHeight}`,
      },
      screenshot,
      sensitive,
    })
    try {
      const res = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      if (!res.ok) throw new Error(String(res.status))
      setStatus('sent')
      setTimeout(() => {
        setOpen(false)
        setStatus('idle')
        setTitle('')
        setDescription('')
        setScreenshot(undefined)
      }, 1200)
    } catch {
      setStatus('error')
    }
  }

  if (!open) {
    return (
      <button className="report-fab" onClick={() => setOpen(true)}>
        Report a bug
      </button>
    )
  }

  return (
    <div className="report-modal" role="dialog" aria-label="Report a bug">
      <h2>Report a bug</h2>
      <input placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
      <textarea
        placeholder="What happened? What did you expect?"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
      />
      <select value={category} onChange={(e) => setCategory(e.target.value as Category)}>
        <option value="bug">Bug</option>
        <option value="feature">Feature request</option>
        <option value="other">Other</option>
      </select>
      <label className="file-row">
        Screenshot (optional)
        <input type="file" accept="image/*" onChange={(e) => onFile(e.target.files?.[0])} />
      </label>
      <label className="sensitive-row">
        <input type="checkbox" checked={sensitive} onChange={(e) => setSensitive(e.target.checked)} />
        Sensitive mode — don't include my data (app state and screenshot stay on this device)
      </label>
      <div className="modal-actions">
        <button onClick={() => setOpen(false)}>Cancel</button>
        <button disabled={!title.trim() || !description.trim() || status === 'sending'} onClick={submit}>
          {status === 'sending' ? 'Sending…' : status === 'sent' ? 'Sent ✓' : 'Submit'}
        </button>
      </div>
      {status === 'error' && <p className="error">Couldn't send — is the server running?</p>}
    </div>
  )
}
