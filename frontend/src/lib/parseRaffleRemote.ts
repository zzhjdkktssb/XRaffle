/**
 * Optional Grok-backed parser. It calls our own server endpoint (the xAI key
 * lives only on that server) and falls back to the local rules on any problem:
 * not configured, network error, timeout, bad status, or a response that fails
 * the checks below. The page uses `parseRaffleSentenceAuto` and gets a
 * RaffleSentenceDraft either way.
 */
import { parseRaffleSentence, type DraftField, type RaffleSentenceDraft, type SentenceSpan, type StablecoinWord } from "./parseRaffleSentence.ts"

export const CLIENT_TIMEOUT_MS = 10_000
const FIELDS: readonly DraftField[] = ["prize", "winners", "draw", "stake", "per"]
const COINS: readonly StablecoinWord[] = ["USDT", "USDC", "mUSDC", "USD"]
const DRAW_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/

/** Endpoint from VITE_PARSER_API_URL (a path like /api/parse-raffle or a full URL). Empty means local only. */
export function parserApiUrl(): string {
  const value = (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_PARSER_API_URL
  return (value || "").trim()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function amount(value: unknown, max: number): number | null | undefined {
  if (value === null) return null
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > max) return undefined
  return value
}

/** Rebuilds a draft from the endpoint's JSON. Returns null when anything is out of range. */
export function draftFromWire(wire: unknown, text: string, now: Date): RaffleSentenceDraft | null {
  if (!isRecord(wire) || wire.parser !== "grok") return null
  if (typeof wire.prizeLabel !== "string" || wire.prizeLabel.length > 80) return null
  if (typeof wire.physical !== "boolean") return null
  const estimate = amount(wire.exampleEstimate, 1_000_000)
  const stake = amount(wire.stake, 1_000_000_000)
  if (estimate === undefined || stake === undefined) return null

  let winners: number | null = null
  if (wire.winners !== null) {
    if (typeof wire.winners !== "number" || !Number.isInteger(wire.winners) || wire.winners < 1 || wire.winners > 100) return null
    winners = wire.winners
  }

  let stablecoin: StablecoinWord | null = null
  if (wire.stablecoin !== null) {
    if (!COINS.includes(wire.stablecoin as StablecoinWord)) return null
    stablecoin = wire.stablecoin as StablecoinWord
  }

  let draw: Date | null = null
  if (wire.draw !== null) {
    const match = typeof wire.draw === "string" ? DRAW_RE.exec(wire.draw) : null
    if (!match) return null
    const [y, mo, d, h, mi] = match.slice(1).map(Number)
    const date = new Date(y, mo - 1, d, h, mi, 0, 0)
    if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d || h > 23 || mi > 59) return null
    if (date.getTime() <= now.getTime()) return null
    draw = date
  }

  if (!Array.isArray(wire.spans) || wire.spans.length > 12) return null
  const spans: SentenceSpan[] = []
  for (const item of wire.spans) {
    if (!isRecord(item) || !FIELDS.includes(item.field as DraftField)) return null
    const { start, end } = item
    if (typeof start !== "number" || typeof end !== "number" || !Number.isInteger(start) || !Number.isInteger(end)) return null
    if (start < 0 || end <= start || end > text.length) return null
    const span: SentenceSpan = { field: item.field as DraftField, start, end }
    if (item.also !== undefined) {
      if (!FIELDS.includes(item.also as DraftField)) return null
      span.also = item.also as DraftField
    }
    spans.push(span)
  }

  return {
    parser: "grok",
    text,
    locale: /[\u4e00-\u9fff]/.test(text) ? "zh" : "en",
    prizeLabel: wire.prizeLabel,
    physical: wire.physical,
    exampleEstimate: estimate,
    winners,
    draw,
    stake,
    stablecoin,
    spans,
  }
}

export interface AutoOptions {
  url?: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
  now?: Date
  timeZone?: string
}

function browserZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC"
  } catch {
    return "UTC"
  }
}

/** Never rejects. Returns a "grok" draft when the endpoint answers well, otherwise the local draft. */
export async function parseRaffleSentenceAuto(raw: string, options: AutoOptions = {}): Promise<RaffleSentenceDraft> {
  const now = options.now ?? new Date()
  const text = raw.trim()
  const url = options.url ?? parserApiUrl()
  if (!text || !url) return parseRaffleSentence(raw, now)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? CLIENT_TIMEOUT_MS)
  try {
    const response = await (options.fetchImpl ?? fetch)(url, {
      method: "POST",
      signal: controller.signal,
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sentence: text, lang: /[\u4e00-\u9fff]/.test(text) ? "zh" : "en", timeZone: options.timeZone ?? browserZone() }),
    })
    if (!response.ok) throw new Error("status")
    const body: unknown = await response.json()
    if (!isRecord(body) || body.ok !== true) throw new Error("rejected")
    const draft = draftFromWire(body.draft, text, now)
    if (!draft) throw new Error("invalid")
    return draft
  } catch {
    return parseRaffleSentence(raw, now)
  } finally {
    clearTimeout(timer)
  }
}
