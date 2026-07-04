import { z } from 'zod'
import type { TriageResult } from '../shared/ticket.js'

export const TriageSchema = z
  .object({
    verdict: z.enum(['duplicate', 'diagnosed', 'needs-info']),
    duplicate_of: z.string().nullable().describe('Issue html_url or local ticket id when verdict is duplicate'),
    label: z.string().describe('Short kebab-case label'),
    confidence: z.enum(['low', 'medium', 'high']),
    diagnosis: z
      .object({
        file: z.string(),
        location: z.string(),
        cause: z.string(),
        fix_sketch: z.string(),
      })
      .nullable()
      .describe('Required when verdict is diagnosed, null otherwise'),
  })
  .superRefine((val, ctx) => {
    if (val.verdict === 'diagnosed' && val.diagnosis === null) {
      ctx.addIssue({ code: 'custom', path: ['diagnosis'], message: 'diagnosis is required when verdict is diagnosed' })
    }
    if (val.verdict === 'duplicate' && val.duplicate_of === null) {
      ctx.addIssue({ code: 'custom', path: ['duplicate_of'], message: 'duplicate_of is required when verdict is duplicate' })
    }
  })

export function toTriageResult(raw: z.infer<typeof TriageSchema>): TriageResult {
  return {
    verdict: raw.verdict,
    label: raw.label,
    confidence: raw.confidence,
    duplicateOf: raw.duplicate_of,
    diagnosis: raw.diagnosis
      ? { file: raw.diagnosis.file, location: raw.diagnosis.location, cause: raw.diagnosis.cause, fixSketch: raw.diagnosis.fix_sketch }
      : null,
  }
}
