/**
 * Web-standard request handler for POST /api/parse-raffle.
 * The Vercel function and the standalone Node server both call it.
 */
import { DEFAULT_MODEL, ParseError, parseWithGrok, validTimeZone, type GrokOptions, type Usage } from "./grokParser.ts"
import { LIMITS, type WireDraft } from "./sanitize.ts"

export interface HandlerOptions extends GrokOptions {
  /** Client address as seen by the adapter. Used only for the rate limit. */
  ip?: string
  limiter?: RateLimiter
}

const MAX_BODY_BYTES = 4096

export class RateLimiter {
  private perIp = new Map<string, { count: number; reset: number }>()
  private global = { count: 0, reset: 0 }
  private perIpLimit: number
  private globalLimit: number
  private windowMs: number
  constructor(perIpLimit: number, globalLimit: number, windowMs = 60_000) {
    this.perIpLimit = perIpLimit
    this.globalLimit = globalLimit
    this.windowMs = windowMs
  }

  /** Returns true when the call is allowed. Memory only: each serverless instance counts separately. */
  take(ip: string, now = Date.now()): boolean {
    if (now >= this.global.reset) this.global = { count: 0, reset: now + this.windowMs }
    if (this.perIp.size > 5000) {
      for (const [key, value] of this.perIp) if (now >= value.reset) this.perIp.delete(key)
    }
    let entry = this.perIp.get(ip)
    if (!entry || now >= entry.reset) {
      entry = { count: 0, reset: now + this.windowMs }
      this.perIp.set(ip, entry)
    }
    if (entry.count >= this.perIpLimit || this.global.count >= this.globalLimit) return false
    entry.count += 1
    this.global.count += 1
    return true
  }
}

const sharedLimiters = new Map<string, RateLimiter>()

function limiterFor(env: Record<string, string | undefined>): RateLimiter {
  const perIp = Number(env.PARSE_RATE_LIMIT_PER_MIN) > 0 ? Number(env.PARSE_RATE_LIMIT_PER_MIN) : 10
  const global = Number(env.PARSE_GLOBAL_LIMIT_PER_MIN) > 0 ? Number(env.PARSE_GLOBAL_LIMIT_PER_MIN) : 120
  const id = `${perIp}:${global}`
  let limiter = sharedLimiters.get(id)
  if (!limiter) {
    limiter = new RateLimiter(perIp, global)
    sharedLimiters.set(id, limiter)
  }
  return limiter
}

export interface ParseResponseBody {
  ok: true
  parser: "grok"
  draft: WireDraft
  model: string
  usage: Usage
}

function corsHeaders(request: Request, env: Record<string, string | undefined>): Record<string, string> {
  const origin = request.headers.get("origin")
  const allowed = (env.PARSER_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean)
  if (!origin || !allowed.includes(origin)) return {}
  return { "access-control-allow-origin": origin, vary: "origin", "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type" }
}

function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra },
  })
}

export async function handleParseRaffle(request: Request, options: HandlerOptions = {}): Promise<Response> {
  const env = options.env ?? process.env
  const cors = corsHeaders(request, env)
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors })
  if (request.method !== "POST") return json(405, { ok: false, error: "method_not_allowed" }, { ...cors, allow: "POST, OPTIONS" })

  if (!env.XAI_API_KEY) return json(503, { ok: false, error: "not_configured" }, cors)

  const limiter = options.limiter ?? limiterFor(env)
  if (!limiter.take(options.ip || "unknown")) return json(429, { ok: false, error: "rate_limited" }, { ...cors, "retry-after": "60" })

  const declared = Number(request.headers.get("content-length") ?? 0)
  if (declared > MAX_BODY_BYTES) return json(413, { ok: false, error: "too_large" }, cors)
  const text = await request.text()
  if (new TextEncoder().encode(text).length > MAX_BODY_BYTES) return json(413, { ok: false, error: "too_large" }, cors)

  let input: unknown
  try {
    input = JSON.parse(text)
  } catch {
    return json(400, { ok: false, error: "bad_json" }, cors)
  }
  const body = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>
  if (typeof body.sentence !== "string") return json(400, { ok: false, error: "bad_sentence" }, cors)
  const sentence = body.sentence.trim()
  if (!sentence) return json(400, { ok: false, error: "bad_sentence" }, cors)
  if (sentence.length > LIMITS.maxSentence) return json(413, { ok: false, error: "too_long" }, cors)
  const lang = body.lang === "zh" || body.lang === "en" ? body.lang : undefined
  const timeZone = body.timeZone === undefined ? "UTC" : body.timeZone
  if (!validTimeZone(timeZone)) return json(400, { ok: false, error: "bad_time_zone" }, cors)

  try {
    const result = await parseWithGrok(sentence, timeZone, lang, { env, fetchImpl: options.fetchImpl, now: options.now })
    const payload: ParseResponseBody = { ok: true, parser: "grok", draft: result.draft, model: result.model, usage: result.usage }
    return json(200, payload, cors)
  } catch (error) {
    const code = error instanceof ParseError ? error.code : "upstream"
    // Log the code only: never the sentence, the headers, or the upstream body.
    console.warn(`parse-raffle failed: ${code}`)
    const status = code === "timeout" ? 504 : code === "not_configured" ? 503 : 502
    return json(status, { ok: false, error: code }, cors)
  }
}

export { DEFAULT_MODEL }
