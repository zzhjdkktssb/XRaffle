/**
 * Strict validation of the model's JSON before it reaches the browser.
 * The model is treated as untrusted: every number is range-checked, the token
 * word comes from a fixed list, and dates must be in the future. Anything that
 * fails a check becomes null, so the form shows that field as missing.
 * This file has no network access and reads no environment variables.
 */

export const STABLECOINS = ["USDT", "USDC", "mUSDC", "USD"] as const
export type StablecoinWord = (typeof STABLECOINS)[number]
export type DraftField = "prize" | "winners" | "draw" | "stake" | "per"

export const LIMITS = {
  maxSentence: 300,
  maxWinners: 100,
  maxAmount: 1_000_000_000,
  maxUnitPrice: 1_000_000,
  maxLabel: 80,
  maxDrawDays: 366,
} as const

export interface WireSpan {
  field: DraftField
  start: number
  end: number
  also?: DraftField
}

/** What the endpoint returns. The browser turns it into a RaffleSentenceDraft. */
export interface WireDraft {
  parser: "grok"
  prizeLabel: string
  physical: boolean
  exampleEstimate: number | null
  winners: number | null
  /** Local wall-clock time, "YYYY-MM-DDTHH:mm", in the time zone the browser sent. */
  draw: string | null
  stake: number | null
  stablecoin: StablecoinWord | null
  spans: WireSpan[]
}


function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

function group(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 })
}

function positive(value: unknown, max: number): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0 || value > max) return null
  return round2(value)
}

function cleanLabel(value: unknown): string {
  if (typeof value !== "string") return ""
  return value.replace(/[\p{Cc}<>]/gu, " ").replace(/\s+/g, " ").trim().slice(0, LIMITS.maxLabel)
}

const DRAW_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/

/** Wall-clock "YYYY-MM-DDTHH:mm" as a comparable number of minutes, or null if it is not a real date. */
export function wallMinutes(value: string): number | null {
  const match = DRAW_RE.exec(value)
  if (!match) return null
  const [y, mo, d, h, mi] = match.slice(1).map(Number)
  if (h > 23 || mi > 59) return null
  const ms = Date.UTC(y, mo - 1, d, h, mi)
  const back = new Date(ms)
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null
  return ms / 60000
}

export function validDraw(value: unknown, nowLocal: string): string | null {
  if (typeof value !== "string") return null
  const at = wallMinutes(value)
  const now = wallMinutes(nowLocal)
  if (at == null || now == null) return null
  if (at <= now) return null
  if (at - now > LIMITS.maxDrawDays * 1440) return null
  return value
}

const WEEKDAY_WORDS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"]

/**
 * English "next Friday" means the soonest upcoming Friday (same rule as the local parser).
 * Models often read it as the Friday of the following week, so this pins it down:
 * when the sentence says "next <weekday>" and the model picked that weekday but a later
 * week, the date moves back to the soonest upcoming one. The time of day is kept.
 */
export function pinNextWeekday(draw: string | null, sentence: string, nowLocal: string): string | null {
  if (!draw) return draw
  const match = /\bnext\s+(sun|mon|tue|wed|thu|fri|sat)[a-z]*/i.exec(sentence)
  const nowDay = wallMinutes(nowLocal.slice(0, 10) + "T00:00")
  const drawDay = wallMinutes(draw.slice(0, 10) + "T00:00")
  if (!match || nowDay == null || drawDay == null) return draw
  const weekday = WEEKDAY_WORDS.indexOf(match[1].toLowerCase())
  if (new Date(drawDay * 60000).getUTCDay() !== weekday) return draw
  const today = new Date(nowDay * 60000).getUTCDay()
  let ahead = (weekday - today + 7) % 7
  if (ahead === 0) ahead = 7
  const target = new Date((nowDay + ahead * 1440) * 60000)
  if (target.getTime() >= drawDay * 60000) return draw
  return target.toISOString().slice(0, 10) + draw.slice(10)
}

function locate(sentence: string, quote: unknown): { start: number; end: number } | null {
  if (typeof quote !== "string") return null
  const needle = quote.trim()
  if (!needle || needle.length > sentence.length) return null
  let start = sentence.indexOf(needle)
  if (start < 0) start = sentence.toLowerCase().indexOf(needle.toLowerCase())
  if (start < 0) return null
  return { start, end: start + needle.length }
}

function overlaps(spans: WireSpan[], start: number, end: number): boolean {
  return spans.some((span) => start < span.end && end > span.start)
}

/**
 * Turns untrusted model output into a WireDraft.
 * Throws only when the output is not an object at all, so the caller can fall back to local rules.
 */
export function sanitizeModelOutput(raw: unknown, sentenceIn: string, nowLocal: string): WireDraft {
  if (!isRecord(raw)) throw new Error("model output is not an object")
  const sentence = sentenceIn.trim()
  const quotes = isRecord(raw.quotes) ? raw.quotes : {}

  const winnersRaw = raw.winners
  const winners =
    typeof winnersRaw === "number" && Number.isInteger(winnersRaw) && winnersRaw >= 1 && winnersRaw <= LIMITS.maxWinners
      ? winnersRaw
      : null
  const draw = validDraw(pinNextWeekday(typeof raw.draw_local === "string" ? raw.draw_local : null, sentence, nowLocal), nowLocal)

  const kind = raw.prize_kind === "physical" || raw.prize_kind === "stablecoin" ? raw.prize_kind : "none"
  const coin = (STABLECOINS as readonly string[]).includes(raw.stablecoin_symbol as string)
    ? (raw.stablecoin_symbol as StablecoinWord)
    : null
  const amount = positive(raw.stablecoin_amount, LIMITS.maxAmount)

  let prizeLabel = ""
  let physical = false
  let exampleEstimate: number | null = null
  let stake: number | null = null
  let stablecoin: StablecoinWord | null = null

  if (kind === "stablecoin" && amount != null && coin) {
    stake = amount
    stablecoin = coin
    prizeLabel = `${group(amount)} ${coin}`
  } else if (kind === "physical") {
    const label = cleanLabel(raw.prize_label)
    if (label.length >= 2) {
      physical = true
      prizeLabel = label
      exampleEstimate = positive(raw.unit_price_usd, LIMITS.maxUnitPrice)
      if (exampleEstimate != null && winners != null) {
        const total = round2(exampleEstimate * winners)
        stake = total <= LIMITS.maxAmount ? total : null
      }
    }
  }

  const spans: WireSpan[] = []
  const add = (field: DraftField, quote: unknown, also?: DraftField) => {
    const hit = locate(sentence, quote)
    if (!hit || overlaps(spans, hit.start, hit.end)) return
    spans.push(also ? { field, start: hit.start, end: hit.end, also } : { field, start: hit.start, end: hit.end })
  }
  if (stablecoin) add("prize", quotes.stake ?? quotes.prize, "stake")
  else if (physical) add("prize", quotes.prize)
  if (winners != null) add("winners", quotes.winners)
  if (draw) add("draw", quotes.draw)
  if (quotes.per != null && (winners != null || stablecoin)) add("per", quotes.per)
  spans.sort((a, b) => a.start - b.start || a.end - b.end)

  return { parser: "grok", prizeLabel, physical, exampleEstimate, winners, draw, stake, stablecoin, spans }
}
