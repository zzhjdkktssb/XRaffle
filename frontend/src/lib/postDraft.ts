import { formatGrouped, parseAmount, timeZoneLabel, type CreateFormState } from "./createFields.ts"

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

function formatDraw(drawText: string, locale: "zh" | "en"): string {
  const date = new Date(drawText)
  if (!drawText || Number.isNaN(date.getTime())) return locale === "zh" ? "时间待定" : "time not set"
  const pad = (value: number) => String(value).padStart(2, "0")
  if (locale === "zh") return `${date.getMonth() + 1} 月 ${date.getDate()} 日 ${pad(date.getHours())}:${pad(date.getMinutes())}`
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function amount(raw: string): string {
  const value = parseAmount(raw)
  return Number.isFinite(value) ? formatGrouped(value) : "—"
}

/** Text the organizer copies and posts themselves. This page never posts it. */
export function buildPostDraft(
  form: CreateFormState,
  options: { symbol: string; chain: string; raffleUrl: string | null; tz?: string },
): string {
  const symbol = options.symbol || "mUSDC"
  const tz = options.tz ?? timeZoneLabel()
  const when = `${formatDraw(form.drawText, form.locale)} (${tz})`
  const winners = form.winnersText || "—"
  const link = options.raffleUrl ?? (form.locale === "zh" ? "[合约确认后填入]" : "[added after the contract confirms]")
  const coinNote =
    form.stablecoin && form.stablecoin !== symbol
      ? form.locale === "zh"
        ? `句子里写的是 ${form.stablecoin}，实际质押的是本页白名单代币 ${symbol}。`
        : `The sentence says ${form.stablecoin}. The stake uses this page’s whitelisted token, ${symbol}.`
      : ""
  const locked = form.stakeNow
    ? form.locale === "zh"
      ? "奖品已 100% 锁定在合约里。"
      : "The prize is 100% locked in the contract."
    : form.locale === "zh"
      ? "本次只创建，尚未质押。"
      : "Created only. The prize is not staked yet."

  if (form.locale === "zh") {
    const body = form.physical
      ? `奖品：${form.prizeLabel || "—"}。获奖者领取等值的质押稳定币，合约不寄送实物。\n共 ${winners} 位获奖者，每人 ${amount(form.perText)} ${symbol}，合计 ${amount(form.stakeText)} ${symbol}。`
      : `奖品：${amount(form.stakeText)} ${symbol}，分给 ${winners} 位获奖者，每人 ${amount(form.perText)} ${symbol}。${coinNote ? `\n${coinNote}` : ""}`
    return [
      `我在 XRaffle（${options.chain} 测试网）发起了一个抽奖。`,
      body,
      `开奖时间：${when}，使用 Chainlink VRF。`,
      "免费参与。参与者不在这里支付，也不质押。",
      locked,
      "这不是 X 的官方产品，未经 X 批准，也没有经过第三方审计。",
      "请自行发布这条草稿。本页面不会代发、点赞、关注或转发。",
      `抽奖链接：${link}`,
    ].join("\n")
  }

  const body = form.physical
    ? `Prize: ${form.prizeLabel || "—"}. The winner receives the staked stablecoin equivalent. This contract does not ship the item.\n${winners} winners, ${amount(form.perText)} ${symbol} each, ${amount(form.stakeText)} ${symbol} locked in total.`
    : `Prize: ${amount(form.stakeText)} ${symbol}, split among ${winners} winners, ${amount(form.perText)} ${symbol} each.${coinNote ? `\n${coinNote}` : ""}`
  return [
    `I started a giveaway on XRaffle (${options.chain} testnet).`,
    body,
    `Draw: ${when}, with Chainlink VRF.`,
    "Free entry. Participants pay nothing here.",
    locked,
    "This is not an official X product, is not approved by X, and has not had a third-party audit.",
    "Likes, follows, and reposts are never performed by this page on your behalf.",
    `Raffle link: ${link}`,
  ].join("\n")
}
