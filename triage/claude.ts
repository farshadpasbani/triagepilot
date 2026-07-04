import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import type { TriageResult } from '../shared/ticket.js'
import { TriageSchema, toTriageResult } from './schema.js'

export const MODEL = 'claude-sonnet-5'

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
  return toTriageResult(out)
}
