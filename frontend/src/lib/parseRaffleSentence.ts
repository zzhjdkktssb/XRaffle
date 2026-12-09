/**
 * Local sentence parser for the create page.
 *
 * The page calls `parseRaffleSentence` and nothing else. A later server
 * parser can replace that function if it returns the same `RaffleSentenceDraft`.
 * This file does not read an API key and does not make a network request.
 *
 * Example figures for a few named items are not market prices, quotes, or a live feed.
 * The creator confirms or replaces them before anything is staked.
 */

export type DraftField = "prize" | "winners" | "draw" | "stake" | "per"

export interface SentenceSpan {
  field: DraftField
  start: number
  end: number
  /** Set when one phrase is both the prize name and the stake amount. */
  also?: DraftField
}

export type StablecoinWord = "USDT" | "USDC" | "mUSDC" | "USD"

export interface RaffleSentenceDraft {
  /** Which implementation produced the draft: "local" rules, or "grok" via the server endpoint. */
  parser: "local" | "grok"
  text: string
  locale: "zh" | "en"
  prizeLabel: string
  /** True when the prize is a physical item. The stake is then a stablecoin equivalent. */
  physical: boolean
  /** Example estimate for one item, in stake-token units. Null when the table has no figure. */
  exampleEstimate: number | null
  winners: number | null
  /** Local date and time, or null when the sentence has no usable draw time. */
  draw: Date | null
  /** Total stake in stake-token units. USDT and USDC amounts are numbers only; the page picks the token. */
  stake: number | null
  stablecoin: StablecoinWord | null
  spans: SentenceSpan[]
}

/** Swap another function of this shape in for `parseRaffleSentence` later. */
export type SentenceParser = (text: string, now?: Date) => RaffleSentenceDraft

export const SAMPLE_SENTENCES = {
  /** Shown in the sentence box. Chinese samples below stay in source and still parse. */
  englishPhone: "Giveaway an iPhone 18 Pro, 3 winners, draw next Friday 8pm",
  iphone: "抽一台 iPhone 18 Pro，3 个人，12 月 20 号开奖",
  usdt: "抽 10000 USDT 分给 10 个人，下周五开奖",
  english: "Giveaway 5000 USDT to 5 people, next Friday 8pm",
  ps5: "Raffle a PS5 for 2 winners on Dec 24",
  missing: "Raffle a PS5 for 2 winners",
} as const

const CN: Record<string, number> = { 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 }
const MON: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 }
const WD_EN: Record<string, number> = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 }
const WD_CN: Record<string, number> = { 日: 0, 天: 0, 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6 }

interface ExampleItem {
  pattern: RegExp
  example: (match: RegExpMatchArray) => number
  label: (match: RegExpMatchArray) => string
}

const EXAMPLE_ITEMS: ExampleItem[] = [
  {
    pattern: /iphone\s*(\d{1,2})?\s*(pro\s*max|pro|plus|air)?/i,
    example: (match) => {
      const generation = Number(match[1] || 18)
      if (/pro/i.test(match[2] || "")) return 1199
      return generation <= 13 ? 349 : 799
    },
    label: (match) => titleItem(match[0]),
  },
  { pattern: /macbook\s*(air|pro)?/i, example: () => 1299, label: (match) => titleItem(match[0]) },
  { pattern: /ipad\s*(pro|air|mini)?/i, example: () => 599, label: (match) => titleItem(match[0]) },
  { pattern: /airpods\s*(pro|max)?/i, example: () => 249, label: (match) => titleItem(match[0]) },
  { pattern: /\bps\s*5\b|\bplaystation\s*5\b/i, example: () => 499, label: () => "PS5" },
  { pattern: /\bnintendo\s*switch\b|\bswitch\b/i, example: () => 299, label: () => "Switch" },
]

function titleItem(raw: string): string {
  return raw
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^iphone/i, "iPhone")
    .replace(/^ipad/i, "iPad")
    .replace(/^macbook/i, "MacBook")
    .replace(/^airpods/i, "AirPods")
    .replace(/\bpro\b/i, "Pro")
    .replace(/\bmax\b/i, "Max")
    .replace(/\bair\b/i, "Air")
    .replace(/\bmini\b/i, "Mini")
    .replace(/\bplus\b/i, "Plus")
}

function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate())
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date)
  next.setDate(next.getDate() + days)
  return next
}

/**
 * Weekday rules match the approved preview.
 * Chinese 下周五 means Friday of the following week.
 * English "next Friday" means the soonest upcoming Friday.
 */
function nextWeekday(from: Date, weekday: number, which: "next" | "this"): Date {
  const today = startOfDay(from)
  if (which === "next") {
    const mondayIndex = (today.getDay() + 6) % 7
    const target = (weekday + 6) % 7
    return addDays(today, 7 - mondayIndex + target)
  }
  let day = addDays(today, (weekday - today.getDay() + 7) % 7)
  if (day <= today) day = addDays(day, 7)
  return day
}

function coinWord(word: string): StablecoinWord {
  if (/usdt/i.test(word)) return "USDT"
  if (/musdc/i.test(word)) return "mUSDC"
  if (/usdc/i.test(word)) return "USDC"
  return "USD"
}

function group(value: number): string {
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 })
}

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

function overlaps(spans: SentenceSpan[], start: number, end: number): boolean {
  return spans.some((span) => start < span.end && end > span.start)
}

function emptyDraft(text: string): RaffleSentenceDraft {
  return {
    parser: "local",
    text,
    locale: "en",
    prizeLabel: "",
    physical: false,
    exampleEstimate: null,
    winners: null,
    draw: null,
    stake: null,
    stablecoin: null,
    spans: [],
  }
}

export const parseRaffleSentence: SentenceParser = (raw, now = new Date()) => {
  const text = raw.trim()
  if (!text) return emptyDraft("")
  const spans: SentenceSpan[] = []
  const locale: "zh" | "en" = /[\u4e00-\u9fff]/.test(text) ? "zh" : "en"
  let prizeLabel = ""
  let physical = false
  let exampleEstimate: number | null = null
  let winners: number | null = null
  let draw: Date | null = null
  let stake: number | null = null
  let stablecoin: StablecoinWord | null = null

  const stakeMatch = /(?:\$\s*)?(\d[\d,]*(?:\.\d+)?)\s*(万)?\s*(USDT|USDC|mUSDC|USD|dollars?|美元|美金|刀)/i.exec(text)
  if (stakeMatch) {
    const amount = Number(stakeMatch[1].replace(/[,\s]/g, "")) * (stakeMatch[2] ? 10000 : 1)
    if (Number.isFinite(amount) && amount > 0) {
      stake = amount
      stablecoin = coinWord(stakeMatch[3])
      spans.push({ field: "stake", start: stakeMatch.index, end: stakeMatch.index + stakeMatch[0].length })
    }
  }

  const winnerMatch =
    /(\d+)\s*(个人|位|名|人|winners?|people|persons?)/i.exec(text) || /(?:for|to)\s+(\d+)\b/i.exec(text)
  if (winnerMatch && !overlaps(spans, winnerMatch.index, winnerMatch.index + winnerMatch[0].length)) {
    winners = Number(winnerMatch[1])
    spans.push({ field: "winners", start: winnerMatch.index, end: winnerMatch.index + winnerMatch[0].length })
  } else {
    const cnWinner = /([一二两三四五六七八九十])\s*(个人|位|名|人)/.exec(text)
    if (cnWinner && !overlaps(spans, cnWinner.index, cnWinner.index + cnWinner[0].length)) {
      winners = CN[cnWinner[1]] ?? null
      spans.push({ field: "winners", start: cnWinner.index, end: cnWinner.index + cnWinner[0].length })
    }
  }
  if (winners == null && /(one|a single)\s+winner|一个人|一位/i.test(text)) winners = 1

  const perMatch = /(分给|分成|平分|每人|各得|split (?:among|between|across|to)|each|per person)/i.exec(text)
  if (perMatch && !overlaps(spans, perMatch.index, perMatch.index + perMatch[0].length)) {
    spans.push({ field: "per", start: perMatch.index, end: perMatch.index + perMatch[0].length })
  }

  let day: Date | null = null
  let dateMatch: RegExpExecArray | null = null
  const patterns: Array<{ re: RegExp; which?: "date" | "weekday" | "relative" }> = [
    { re: /(\d{1,2})\s*月\s*(\d{1,2})\s*[号日]?/ },
    { re: /(下个?周|下个?星期|下礼拜|本周|这周|周|星期)\s*([一二三四五六日天])/, which: "weekday" },
    { re: /(大后天|后天|明天|今晚|今天)/, which: "relative" },
    { re: /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b/i },
    { re: /\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i },
    { re: /\b(\d{1,2})\/(\d{1,2})\b/ },
    { re: /\bnext\s+(sun|mon|tue|wed|thu|fri|sat)[a-z]*/i, which: "weekday" },
    { re: /\b(tomorrow|tonight|today)\b/i, which: "relative" },
  ]
  for (const pattern of patterns) {
    const match = pattern.re.exec(text)
    if (!match || overlaps(spans, match.index, match.index + match[0].length)) continue
    if (pattern.which === "weekday") {
      if (/[\u4e00-\u9fff]/.test(match[0])) {
        const weekday = WD_CN[match[2]]
        if (weekday == null) continue
        day = nextWeekday(now, weekday, /^下/.test(match[1]) ? "next" : "this")
      } else {
        const weekday = WD_EN[match[1].toLowerCase()]
        if (weekday == null) continue
        day = nextWeekday(now, weekday, "this")
      }
    } else if (pattern.which === "relative") {
      const offsets: Record<string, number> = { 今天: 0, 今晚: 0, 明天: 1, 后天: 2, 大后天: 3, today: 0, tonight: 0, tomorrow: 1 }
      const offset = offsets[match[1].toLowerCase()] ?? offsets[match[1]]
      if (offset == null) continue
      day = addDays(startOfDay(now), offset)
    } else if (/月/.test(match[0])) {
      day = new Date(now.getFullYear(), Number(match[1]) - 1, Number(match[2]))
    } else if (/[a-z]/i.test(match[1]) && match[1].length > 2) {
      const month = MON[match[1].slice(0, 3).toLowerCase()]
      if (!month) continue
      day = new Date(now.getFullYear(), month - 1, Number(match[2]))
    } else if (/[a-z]/i.test(match[2] || "")) {
      const month = MON[match[2].slice(0, 3).toLowerCase()]
      if (!month) continue
      day = new Date(now.getFullYear(), month - 1, Number(match[1]))
    } else {
      day = new Date(now.getFullYear(), Number(match[1]) - 1, Number(match[2]))
    }
    dateMatch = match
    break
  }

  if (dateMatch && day) {
    spans.push({ field: "draw", start: dateMatch.index, end: dateMatch.index + dateMatch[0].length })
    if (!/下|next/i.test(dateMatch[0]) && day < startOfDay(now) && /\d/.test(dateMatch[0])) {
      day = new Date(day.getFullYear() + 1, day.getMonth(), day.getDate())
    }
    let hours = 20
    let minutes = 0
    const cnTime = /(上午|早上|早|中午|下午|晚上|晚)?\s*(\d{1,2})\s*(?:点|时)(半|\s*(\d{1,2})\s*分)?/.exec(text)
    const clock = /\b(\d{1,2}):(\d{2})\b/.exec(text)
    const ampm = /\b(\d{1,2})\s*(am|pm)\b/i.exec(text)
    if (cnTime && !overlaps(spans, cnTime.index, cnTime.index + cnTime[0].length)) {
      hours = Number(cnTime[2])
      minutes = cnTime[3] === "半" ? 30 : Number(cnTime[4] || 0)
      if (/下午|晚/.test(cnTime[1] || "") && hours < 12) hours += 12
      spans.push({ field: "draw", start: cnTime.index, end: cnTime.index + cnTime[0].length })
    } else if (clock && !overlaps(spans, clock.index, clock.index + clock[0].length)) {
      hours = Number(clock[1])
      minutes = Number(clock[2])
      spans.push({ field: "draw", start: clock.index, end: clock.index + clock[0].length })
    } else if (ampm && !overlaps(spans, ampm.index, ampm.index + ampm[0].length)) {
      hours = (Number(ampm[1]) % 12) + (/pm/i.test(ampm[2]) ? 12 : 0)
      spans.push({ field: "draw", start: ampm.index, end: ampm.index + ampm[0].length })
    } else if (/今晚|tonight/i.test(dateMatch[0])) {
      hours = 20
    }
    day.setHours(hours, minutes, 0, 0)
    draw = day
  }

  for (const item of EXAMPLE_ITEMS) {
    const match = item.pattern.exec(text)
    if (!match) continue
    const end = match.index + match[0].trimEnd().length
    if (overlaps(spans, match.index, end)) continue
    prizeLabel = item.label(match)
    physical = true
    exampleEstimate = item.example(match)
    spans.push({ field: "prize", start: match.index, end })
    break
  }

  if (!prizeLabel && stake != null && stablecoin) {
    prizeLabel = `${group(stake)} ${stablecoin}`
    const stakeSpan = spans.find((span) => span.field === "stake")
    if (stakeSpan) {
      stakeSpan.field = "prize"
      stakeSpan.also = "stake"
    }
  }

  if (!prizeLabel) {
    const generic =
      /(?:抽|送|giveaway|raffle|give away)\s*(?:一台|一部|一个|一份|a|an|one)?\s*([^\d,，。.;；]{2,30}?)(?=\s*[,，。.;；\d]|\s+(?:for|to)\b|$)/i.exec(
        text,
      )
    if (generic) {
      const captured = generic[1].trim()
      const at = generic.index + generic[0].indexOf(generic[1])
      const end = at + captured.length
      if (captured.length >= 2 && !overlaps(spans, at, end)) {
        prizeLabel = captured
        physical = true
        spans.push({ field: "prize", start: at, end })
      }
    }
  }

  if (physical && exampleEstimate != null && winners != null && winners > 0) {
    stake = round2(exampleEstimate * winners)
  }

  spans.sort((a, b) => a.start - b.start || a.end - b.end)
  return {
    parser: "local",
    text,
    locale,
    prizeLabel,
    physical,
    exampleEstimate,
    winners,
    draw,
    stake,
    stablecoin,
    spans,
  }
}
