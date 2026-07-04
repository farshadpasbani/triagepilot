import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { z } from 'zod'
import type { TriageResult } from '../shared/ticket.js'

export const MODEL = 'claude-sonnet-5'

const TriageSchema = z.object({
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

export function requireApiKey(): void {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('ANTHROPIC_API_KEY is not set — triage needs it to diagnose reports. Export it and re-run.')
    process.exit(1)
  }
}

export async function diagnoseWithClaude(prompt: string): Promise<TriageResult> {
  const client = new Anthropic()
  const response = await client.messages.parse({
    model: MODEL,
    max_tokens: 4096,
    messages: [{ role: 'user', content: prompt }],
    output_config: { format: zodOutputFormat(TriageSchema) },
  })
  const out = response.parsed_output
  if (!out) throw new Error('Model returned no parseable triage result')
  return {
    verdict: out.verdict,
    label: out.label,
    confidence: out.confidence,
    duplicateOf: out.duplicate_of,
    diagnosis: out.diagnosis
      ? { file: out.diagnosis.file, location: out.diagnosis.location, cause: out.diagnosis.cause, fixSketch: out.diagnosis.fix_sketch }
      : null,
  }
}
