import { isIP } from 'node:net'

export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000
export const SESSION_COOKIE_NAME = 'sid'

function invalid(name, expectation) {
  return new Error(name + ' ' + expectation)
}

function boundedInteger(env, name, fallback, min, max) {
  const raw = (env[name] ?? '').trim()
  if (!raw) return fallback
  const value = Number(raw)
  if (!/^\d+$/.test(raw) || value < min || value > max) {
    throw invalid(name, `must be an integer from ${min} to ${max}.`)
  }
  return value
}

// AI comment summaries. Without an API key the feature is disabled and the rest of the app still runs.
function loadAiSummaryConfig(env) {
  const provider = (env.AI_SUMMARY_PROVIDER ?? '').trim().toLowerCase() || 'groq'
  if (provider !== 'groq') throw invalid('AI_SUMMARY_PROVIDER', 'must be groq.')
  const apiKey = (env.AI_SUMMARY_API_KEY ?? '').trim() || (env.GROQ_API_KEY ?? '').trim()
  const model = (env.AI_SUMMARY_MODEL ?? '').trim() || 'openai/gpt-oss-20b'
  if (!/^[\w./:-]{1,100}$/.test(model)) throw invalid('AI_SUMMARY_MODEL', 'must be a model identifier.')
  return {
    provider,
    apiKey,
    model,
    timeoutMs: boundedInteger(env, 'AI_SUMMARY_TIMEOUT_MS', 15000, 1000, 60000),
    maxOutputTokens: boundedInteger(env, 'AI_SUMMARY_MAX_OUTPUT_TOKENS', 400, 50, 2000),
    rateLimit: boundedInteger(env, 'AI_SUMMARY_RATE_LIMIT', 5, 1, 1000),
    rateWindowMs: boundedInteger(env, 'AI_SUMMARY_RATE_WINDOW_MINUTES', 15, 1, 1440) * 60 * 1000,
  }
}

// Buddy board chat assistant. Shares Groq API key and default model with summaries unless overridden.
function loadAiChatConfig(env, aiSummary) {
  const apiKey = (env.GROQ_API_KEY ?? '').trim() || (env.AI_SUMMARY_API_KEY ?? '').trim()
  const model = (env.AI_CHAT_MODEL ?? '').trim() || aiSummary.model
  if (!/^[\w./:-]{1,100}$/.test(model)) throw invalid('AI_CHAT_MODEL', 'must be a model identifier.')
  return {
    provider: 'groq',
    apiKey,
    model,
    timeoutMs: boundedInteger(env, 'AI_CHAT_TIMEOUT_MS', 60000, 1000, 120000),
    maxOutputTokens: boundedInteger(env, 'AI_CHAT_MAX_OUTPUT_TOKENS', 800, 50, 4000),
    rateLimit: boundedInteger(env, 'AI_CHAT_RATE_LIMIT', 20, 1, 1000),
    rateWindowMs: boundedInteger(env, 'AI_CHAT_RATE_WINDOW_MINUTES', 15, 1, 1440) * 60 * 1000,
  }
}

export function loadConfig(env = process.env) {
  const environment = env.NODE_ENV ?? 'development'
  if (!['development', 'test', 'production'].includes(environment)) {
    throw invalid('NODE_ENV', 'must be development, test or production.')
  }
  const production = environment === 'production'

  const sessionSecret = env.SESSION_SECRET
  if (!sessionSecret || Buffer.byteLength(sessionSecret) < 32) {
    throw invalid('SESSION_SECRET', 'must contain at least 32 bytes.')
  }
  if (production && (!/^[a-fA-F0-9]{64}$/.test(sessionSecret) || /^(.{1,8})\1+$/.test(sessionSecret))) {
    throw invalid('SESSION_SECRET', 'must be a random 32-byte value encoded as 64 hexadecimal characters.')
  }

  const allowedOrigins = (env.ALLOWED_ORIGINS ?? (production ? env.RENDER_EXTERNAL_URL ?? '' : 'http://localhost:5173'))
    .split(',')
    .map((origin) => origin.trim())
  for (const origin of allowedOrigins) {
    const parsed = URL.parse(origin)
    if (!parsed || parsed.origin !== origin || !['http:', 'https:'].includes(parsed.protocol)
        || (production && parsed.protocol !== 'https:')) {
      throw invalid('ALLOWED_ORIGINS', production
        ? 'must contain comma-separated HTTPS origins.'
        : 'must contain comma-separated HTTP or HTTPS origins.')
    }
  }

  const secure = env.SESSION_COOKIE_SECURE ?? String(production)
  if (!['true', 'false'].includes(secure) || (production && secure !== 'true')) {
    throw invalid('SESSION_COOKIE_SECURE', production ? 'must be true in production.' : 'must be true or false.')
  }
  const sameSite = (env.SESSION_COOKIE_SAME_SITE ?? 'lax').toLowerCase()
  if (!['lax', 'strict', 'none'].includes(sameSite) || (sameSite === 'none' && secure !== 'true')) {
    throw invalid('SESSION_COOKIE_SAME_SITE', 'must be lax, strict or none, and none requires a Secure cookie.')
  }

  const proxy = env.TRUST_PROXY ?? 'false'
  let trustProxy = false
  if (proxy === '1') {
    trustProxy = 1
  } else if (proxy !== 'false') {
    trustProxy = proxy.split(',').map((address) => address.trim())
    if (trustProxy.some((address) => !isIP(address) || address.includes('%'))) {
      throw invalid('TRUST_PROXY', 'must be false, 1 for one trusted proxy hop, or a comma-separated list of trusted proxy IP addresses.')
    }
  }

  const mongodbUri = env.MONGODB_URI ?? (production ? '' : 'mongodb://127.0.0.1:27017')
  if (!/^mongodb(?:\+srv)?:\/\//.test(mongodbUri)) {
    throw invalid('MONGODB_URI', 'must be a MongoDB connection URI.')
  }
  const mongodbDb = env.MONGODB_DB ?? (production ? '' : 'webdev_auth')
  if (!/^[a-zA-Z0-9_-]{1,63}$/.test(mongodbDb)) {
    throw invalid('MONGODB_DB', 'must be a database name of up to 63 letters, digits, underscores or hyphens.')
  }
  const port = Number(env.PORT ?? '3000')
  if (!/^\d+$/.test(env.PORT ?? '3000') || port < 1 || port > 65535) {
    throw invalid('PORT', 'must be an integer from 1 to 65535.')
  }
  const host = (env.HOST ?? '127.0.0.1').trim()
  if (!host) throw invalid('HOST', 'must be a bind address.')
  const googleClientId = (env.GOOGLE_CLIENT_ID ?? '').trim()
  if (googleClientId && !/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(googleClientId)) {
    throw invalid('GOOGLE_CLIENT_ID', 'must be a Google OAuth web client ID.')
  }

  const aiSummary = loadAiSummaryConfig(env)
  const aiChat = loadAiChatConfig(env, aiSummary)

  return {
    host,
    port,
    production,
    serveClient: env.SERVE_CLIENT === 'true',
    mongodbUri,
    mongodbDb,
    googleClientId,
    aiSummary,
    aiChat,
    allowedOrigins: new Set(allowedOrigins),
    sessionSecret,
    trustProxy,
    cookie: { httpOnly: true, secure: secure === 'true', sameSite, path: '/' },
  }
}
