import type { RaffleSentenceDraft, SentenceSpan, StablecoinWord } from "./parseRaffleSentence.ts"

export interface CreateFormState {
  sentence: string
  locale: "zh" | "en"
  physical: boolean
  stablecoin: StablecoinWord | null
  spans: SentenceSpan[]
  prizeLabel: string
  winnersText: string
  perText: string
  stakeText: string
  estimateText: string
  drawText: string
  postId: string
  token: string
  stakeNow: boolean
}

export interface ManualSeed {
  postId: string
  prize: string
  winners: string
  drawTime: string
  token: string
  stakeNow: boolean
}

export type EditField = "prize" | "winners" | "per" | "stake" | "estimate" | "draw"

export interface FieldFlags {
  prize: boolean
  winners: boolean
  draw: boolean
  stake: boolean
  per: boolean
}

export function defaultDrawTime() {
  const date = new Date(Date.now() + 60 * 60 * 1000)
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 16)
}

export function toLocalInput(date: Date): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 16)
}

export function parseAmount(raw: string): number {
  const value = Number.parseFloat(raw.replace(/[,\s]/g, ""))
  return Number.isFinite(value) ? value : Number.NaN
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100
}

export function textNum(value: number): string {
  if (!Number.isFinite(value)) return ""
  return String(round2(value))
}

export function formatGrouped(value: number): string {
  if (!Number.isFinite(value)) return "—"
  return value.toLocaleString("en-US", { maximumFractionDigits: 2 })
}

export function timeZoneLabel(date = new Date()): string {
  const minutes = -date.getTimezoneOffset()
  const sign = minutes >= 0 ? "+" : "−"
  const abs = Math.abs(minutes)
  const hours = Math.floor(abs / 60)
  const rest = abs % 60
  return rest === 0 ? `UTC${sign}${hours}` : `UTC${sign}${hours}:${String(rest).padStart(2, "0")}`
}

export function formFromDraft(draft: RaffleSentenceDraft, token: string): CreateFormState {
  const winners = draft.winners
  const estimate = draft.exampleEstimate
  const stake = draft.stake
  const per =
    draft.physical
      ? estimate
      : stake != null && winners != null && winners > 0
        ? round2(stake / winners)
        : null
  return {
    sentence: draft.text,
    locale: draft.locale,
    physical: draft.physical,
    stablecoin: draft.stablecoin,
    spans: draft.spans,
    prizeLabel: draft.prizeLabel,
    winnersText: winners == null ? "" : String(winners),
    perText: per == null ? "" : textNum(per),
    stakeText: stake == null ? "" : textNum(stake),
    estimateText: estimate == null ? "" : textNum(estimate),
    drawText: draft.draw ? toLocalInput(draft.draw) : "",
    postId: "",
    token,
    stakeNow: true,
  }
}

export function applyParsed(prev: CreateFormState | null, draft: RaffleSentenceDraft, tokenDefault: string): CreateFormState {
  const fresh = formFromDraft(draft, prev?.token || tokenDefault)
  if (!prev) return fresh
  return { ...fresh, postId: prev.postId, stakeNow: prev.stakeNow, token: prev.token }
}

export function withEdit(state: CreateFormState, field: EditField, raw: string): CreateFormState {
  const next = { ...state }
  if (field === "prize") {
    next.prizeLabel = raw
    return next
  }
  if (field === "draw") {
    next.drawText = raw
    return next
  }
  if (field === "winners") {
    next.winnersText = raw
    const winners = Number.parseInt(raw, 10)
    if (!Number.isInteger(winners) || winners <= 0) {
      if (!next.physical) next.perText = ""
      return next
    }
    if (next.physical) {
      const estimate = parseAmount(next.estimateText)
      next.stakeText = Number.isFinite(estimate) ? textNum(estimate * winners) : ""
      return next
    }
    const stake = parseAmount(next.stakeText)
    next.perText = Number.isFinite(stake) ? textNum(stake / winners) : ""
    return next
  }
  if (field === "stake") {
    next.stakeText = raw
    const stake = parseAmount(raw)
    const winners = Number.parseInt(next.winnersText, 10)
    if (!Number.isFinite(stake) || !Number.isInteger(winners) || winners <= 0) {
      next.perText = ""
      if (next.physical) next.estimateText = ""
      return next
    }
    const per = textNum(stake / winners)
    next.perText = per
    if (next.physical) next.estimateText = per
    return next
  }
  const amount = parseAmount(raw)
  const winners = Number.parseInt(next.winnersText, 10)
  if (field === "per") next.perText = raw
  else next.estimateText = raw
  if (next.physical) {
    if (field === "per") next.estimateText = Number.isFinite(amount) ? textNum(amount) : ""
    else next.perText = Number.isFinite(amount) ? textNum(amount) : ""
  }
  if (!Number.isFinite(amount) || !Number.isInteger(winners) || winners <= 0) {
    if (!Number.isFinite(amount)) next.stakeText = ""
    return next
  }
  next.stakeText = textNum(amount * winners)
  return next
}

const STATUS_URL = /(?:https?:\/\/)?(?:www\.)?(?:mobile\.)?(?:x\.com|twitter\.com)\/[^\s?#]*status\/(\d{1,19})\b/i

/** A bare 1–19 digit id, or the id taken from an x.com / twitter.com status URL. */
export function postIdFromInput(raw: string): string {
  const text = raw.trim()
  const url = STATUS_URL.exec(text)
  if (url) return url[1]
  return text
}

export function fieldIssues(state: CreateFormState, now = Date.now()) {
  const winners = Number.parseInt(state.winnersText, 10)
  const stake = parseAmount(state.stakeText)
  const per = parseAmount(state.perText)
  const unix = Math.floor(new Date(state.drawText).getTime() / 1000)
  const flags: FieldFlags = {
    prize: state.prizeLabel.trim().length === 0,
    winners: !(Number.isInteger(winners) && winners >= 1 && winners <= 100),
    draw: !(Number.isFinite(unix) && unix > Math.floor(now / 1000)),
    stake: !(stake > 0),
    per: !(per > 0),
  }
  const needs: string[] = []
  if (flags.prize) needs.push("prize")
  if (flags.winners) needs.push("winners (1 to 100)")
  if (flags.draw) needs.push("a future draw time")
  if (flags.stake) needs.push("stake amount")
  if (flags.per) needs.push("per-winner amount")
  const postOk = /^\d{1,19}$/.test(state.postId.trim())
  if (!postOk) needs.push("X post ID")
  return { flags, needs, postOk }
}

export function manualSeedFrom(state: CreateFormState): ManualSeed {
  return {
    postId: state.postId,
    prize: state.stakeText,
    winners: state.winnersText,
    drawTime: state.drawText,
    token: state.token,
    stakeNow: state.stakeNow,
  }
}
