import { copyFileSync, mkdirSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

export function seed(targetDir = join(root, 'reports')): string[] {
  const seedDir = join(root, 'seed', 'reports')
  mkdirSync(targetDir, { recursive: true })
  const files = readdirSync(seedDir).filter((f) => f.endsWith('.md'))
  for (const f of files) copyFileSync(join(seedDir, f), join(targetDir, f))
  return files
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const files = seed()
  console.log(`Seeded ${files.length} sample reports into reports/`)
}
