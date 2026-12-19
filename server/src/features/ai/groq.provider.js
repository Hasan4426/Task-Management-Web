import { buildSummaryMessages } from './summary.prompt.js'

export const GROQ_BASE_URL = 'https://api.groq.com/openai/v1'

// Errors a summary provider may throw. The route maps them to API errors.
export class SummaryProviderError extends Error {
  constructor(kind, message = kind) {
    super(message)
    this.name = 'SummaryProviderError'
    this.kind = kind // 'failed' | 'busy'
  }
}

// Groq exposes an OpenAI-compatible chat completions API.
// The caller supplies an AbortSignal that enforces the request timeout.
export function createGroqProvider({ apiKey, model, maxOutputTokens, baseUrl = GROQ_BASE_URL, fetch = globalThis.fetch }) {
  async function complete({ messages, maxOutputTokens: tokenLimit = maxOutputTokens, temperature = 0.2, signal }) {
    let response
    try {
      response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        signal,
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model,
          messages,
          temperature,
          max_completion_tokens: tokenLimit,
          stream: false,
        }),
      })
    } catch (error) {
      if (signal?.aborted) throw error
      throw new SummaryProviderError('failed', 'network')
    }
    if (response.status === 429 || response.status === 503) {
      await response.body?.cancel().catch(() => {})
      throw new SummaryProviderError('busy', `status ${response.status}`)
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {})
      throw new SummaryProviderError('failed', `status ${response.status}`)
    }
    let data
    try { data = await response.json() } catch (error) {
      if (signal?.aborted) throw error
      throw new SummaryProviderError('failed', 'invalid json')
    }
    const text = data?.choices?.[0]?.message?.content
    if (typeof text !== 'string') throw new SummaryProviderError('failed', 'missing content')
    return text
  }

  return {
    name: 'groq',
    model,
    complete,
    summarize({ comments, truncated, signal }) {
      return complete({
        messages: buildSummaryMessages(comments, { truncated }),
        maxOutputTokens,
        temperature: 0.2,
        signal,
      })
    },
  }
}

export function createSummaryProvider(aiSummary) {
  if (!aiSummary?.apiKey) return null
  return createGroqProvider(aiSummary)
}

export function createChatProvider(aiChat) {
  if (!aiChat?.apiKey) return null
  return createGroqProvider(aiChat)
}
