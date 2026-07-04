import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { mirrorToGitHub } from './github.js'
import { createApp } from './app.js'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const reportsDir = join(root, 'reports')

const mirroring = Boolean(process.env.GITHUB_TOKEN && process.env.GITHUB_REPO)
const app = createApp({
  reportsDir,
  mirror: (t) => mirrorToGitHub(t, process.env),
})

const port = Number(process.env.PORT ?? 3001)
app.listen(port, () => {
  console.log(`reports API on :${port} — GitHub mirroring ${mirroring ? `on (${process.env.GITHUB_REPO})` : 'off (set GITHUB_TOKEN + GITHUB_REPO to enable)'}`)
})
