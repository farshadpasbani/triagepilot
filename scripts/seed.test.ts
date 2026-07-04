import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { seed } from './seed.js'

describe('seed', () => {
  it('copies all sample reports into the target dir', () => {
    const dir = mkdtempSync(join(tmpdir(), 'seed-'))
    const copied = seed(dir)
    expect(copied).toHaveLength(6)
    expect(readdirSync(dir).filter((f) => f.endsWith('.md'))).toHaveLength(6)
  })
})
