import { AiError, type ChatMessage, type ProviderResult } from '../types'
import { CLAUDE_MAX_OUTPUT_TOKENS } from '../defaults'
import {
  mergeConsecutive,
  normalizeUsage,
  providerHttpError,
  toNetworkError,
  type ProviderArgs,
} from './shared'
import { getT } from '@/lib/i18n/translate'

const t = getT('LibErrors')

const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages'
const ANTHROPIC_VERSION = '2023-06-01'

interface AnthropicResponse {
  content?: { type?: string; text?: string }[]
  stop_reason?: string
  usage?: { input_tokens?: number; output_tokens?: number }
}

/**
 * Anthropic's Messages API requires strictly alternating roles that
 * begin with `user`. Merge consecutive turns, then drop any leading
 * assistant turns (an agent greeting before the customer said anything)
 * so the transcript always starts on the customer. Guarantees a valid,
 * non-empty payload.
 */
function normalizeForAnthropic(messages: ChatMessage[]): ChatMessage[] {
  const merged = mergeConsecutive(messages)
  while (merged.length > 0 && merged[0].role === 'assistant') {
    merged.shift()
  }
  if (merged.length === 0) {
    return [{ role: 'user', content: '(The customer has not sent a message yet.)' }]
  }
  return merged
}

/**
 * Claude 5-generation models think by default, and thinking tokens are
 * billed as output. Short WhatsApp replies don't need it, so ask these
 * models for low effort: they think less, or skip thinking entirely,
 * which keeps cost per reply down. Older models don't accept `effort`.
 */
export function anthropicEffortParams(model: string): Record<string, unknown> {
  return /^claude-(haiku|sonnet|opus|fable)-5/.test(model)
    ? { output_config: { effort: 'low' } }
    : {}
}

/**
 * Sonnet's safety filters can decline a harmless message by mistake. With
 * this, Anthropic retries it on another model inside the same call.
 */
const FALLBACK_BETA = 'server-side-fallback-2026-07-01'
const usesFallback = (model: string) => /^claude-sonnet-5-[56]$/.test(model)

/**
 * Call Anthropic's Messages endpoint with the caller's own key.
 * Returns the raw assistant text + token usage (handoff parsing happens
 * in `generateReply`).
 */
export async function generateAnthropic(args: ProviderArgs): Promise<ProviderResult> {
  const { apiKey, model, systemPrompt, messages, timeoutMs } = args

  let res: Response
  try {
    res = await fetch(ANTHROPIC_URL, {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': ANTHROPIC_VERSION,
        'Content-Type': 'application/json',
        ...(usesFallback(model) ? { 'anthropic-beta': FALLBACK_BETA } : {}),
      },
      body: JSON.stringify({
        model,
        system: systemPrompt,
        max_tokens: CLAUDE_MAX_OUTPUT_TOKENS,
        messages: normalizeForAnthropic(messages),
        ...anthropicEffortParams(model),
        ...(usesFallback(model) ? { fallbacks: 'default' } : {}),
      }),
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (err) {
    throw toNetworkError(err)
  }

  if (!res.ok) {
    throw await providerHttpError('Anthropic', res)
  }

  const data = (await res.json().catch(() => null)) as AnthropicResponse | null
  // A declined answer can hold the start of a reply, which must not be sent.
  const content = data?.stop_reason === 'refusal' ? [] : data?.content
  const text = content
    ?.filter((b) => b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('')
    .trim()
  if (!text) {
    throw new AiError(t('ai.emptyResponse', { provider: 'Anthropic' }), {
      code: 'empty_response',
    })
  }
  // Anthropic reports input/output but no total — normalizeUsage sums.
  const usage = normalizeUsage({
    prompt: data?.usage?.input_tokens,
    completion: data?.usage?.output_tokens,
  })
  return { text, usage }
}
