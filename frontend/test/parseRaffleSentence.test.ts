import assert from "node:assert/strict"
import { test } from "node:test"
import { approveCall, createCall } from "../src/lib/createCalls.ts"
import { applyParsed, fieldIssues, formFromDraft, postIdFromInput, withEdit } from "../src/lib/createFields.ts"
import { parseRaffleSentence, SAMPLE_SENTENCES } from "../src/lib/parseRaffleSentence.ts"
import { buildPostDraft } from "../src/lib/postDraft.ts"

const now = new Date(2026, 11, 8, 15, 0, 0)
const token = "0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448"

function slice(text: string, field: string) {
  const draft = parseRaffleSentence(text, now)
  return draft.spans.filter((span) => span.field === field).map((span) => text.slice(span.start, span.end))
}

test("iPhone sentence: three winners, Dec 20 20:00, example estimate times winners", () => {
  const draft = parseRaffleSentence(SAMPLE_SENTENCES.iphone, now)
  assert.equal(draft.parser, "local")
  assert.equal(draft.locale, "zh")
  assert.equal(draft.physical, true)
  assert.equal(draft.prizeLabel, "iPhone 18 Pro")
  assert.equal(draft.exampleEstimate, 1199)
  assert.equal(draft.winners, 3)
  assert.equal(draft.stake, 3597)
  assert.equal(draft.stablecoin, null)
  assert.ok(draft.draw)
  assert.equal(draft.draw?.getFullYear(), 2026)
  assert.equal(draft.draw?.getMonth(), 11)
  assert.equal(draft.draw?.getDate(), 20)
  assert.equal(draft.draw?.getHours(), 20)
  assert.equal(draft.draw?.getMinutes(), 0)
  assert.deepEqual(slice(SAMPLE_SENTENCES.iphone, "prize"), ["iPhone 18 Pro"])
  assert.deepEqual(slice(SAMPLE_SENTENCES.iphone, "winners"), ["3 个人"])
  assert.deepEqual(slice(SAMPLE_SENTENCES.iphone, "draw"), ["12 月 20 号"])
})

test("English iPhone sentence is the default example and still uses the local table", () => {
  const text = SAMPLE_SENTENCES.englishPhone
  const draft = parseRaffleSentence(text, now)
  assert.equal(draft.locale, "en")
  assert.equal(draft.prizeLabel, "iPhone 18 Pro")
  assert.equal(draft.winners, 3)
  assert.equal(draft.exampleEstimate, 1199)
  assert.equal(draft.stake, 3597)
  assert.equal(draft.draw?.getDate(), 11)
  assert.equal(draft.draw?.getHours(), 20)
  assert.deepEqual(slice(text, "winners"), ["3 winners"])
  assert.ok(slice(text, "draw").includes("next Friday"))
  assert.ok(slice(text, "draw").includes("8pm"))
})

test("a status URL or a bare id both become the post id the contract stores", () => {
  assert.equal(postIdFromInput("https://x.com/alice/status/1234567890123456789?s=20"), "1234567890123456789")
  assert.equal(postIdFromInput("https://twitter.com/alice/status/42"), "42")
  assert.equal(postIdFromInput("https://mobile.twitter.com/i/web/status/99"), "99")
  assert.equal(postIdFromInput(" 12345 "), "12345")
  assert.equal(postIdFromInput("not a post"), "not a post")
})

test("create calls keep approve and createAndStake arguments", () => {
  const lottery = "0x46C04AfDCbae97645B56Cf71EC71aa7E8b20fAa1" as const
  const stake = token as `0x${string}`
  const prize = 3597n * 1_000_000n
  const unix = 1_765_000_000n
  const approve = approveCall(stake, lottery, prize)
  const created = createCall(true, lottery, "123", prize, stake, unix, 3n)
  const later = createCall(false, lottery, "123", prize, stake, unix, 3n)
  assert.equal(approve.functionName, "approve")
  assert.deepEqual(approve.args, [lottery, prize])
  assert.equal(created.functionName, "createAndStake")
  assert.deepEqual(created.args, ["123", prize, stake, unix, 3n])
  assert.equal(later.functionName, "createLottery")
  assert.deepEqual(later.args, ["123", prize, stake, unix, 3n])
})

test("USDT sentence maps the amount onto stake units and 下周五 onto the following Friday", () => {
  const draft = parseRaffleSentence(SAMPLE_SENTENCES.usdt, now)
  assert.equal(draft.physical, false)
  assert.equal(draft.stablecoin, "USDT")
  assert.equal(draft.stake, 10000)
  assert.equal(draft.winners, 10)
  assert.equal(draft.prizeLabel, "10,000 USDT")
  assert.equal(draft.exampleEstimate, null)
  assert.equal(draft.draw?.getFullYear(), 2026)
  assert.equal(draft.draw?.getMonth(), 11)
  assert.equal(draft.draw?.getDate(), 18)
  assert.equal(draft.draw?.getHours(), 20)
  const prize = draft.spans.find((span) => span.field === "prize")
  assert.equal(prize?.also, "stake")
  assert.equal(SAMPLE_SENTENCES.usdt.slice(prize!.start, prize!.end), "10000 USDT")
  assert.ok(draft.spans.some((span) => span.field === "per"))
  const form = formFromDraft(draft, token)
  assert.equal(form.perText, "1000")
  assert.equal(form.stakeText, "10000")
  assert.equal(form.token, token)
})

test("English giveaway: next Friday means the soonest Friday, 8pm means 20:00", () => {
  const draft = parseRaffleSentence(SAMPLE_SENTENCES.english, now)
  assert.equal(draft.locale, "en")
  assert.equal(draft.physical, false)
  assert.equal(draft.stablecoin, "USDT")
  assert.equal(draft.stake, 5000)
  assert.equal(draft.winners, 5)
  assert.equal(draft.prizeLabel, "5,000 USDT")
  assert.equal(draft.draw?.getDate(), 11)
  assert.equal(draft.draw?.getHours(), 20)
  assert.equal(draft.draw?.getMinutes(), 0)
  assert.ok(slice(SAMPLE_SENTENCES.english, "draw").includes("next Friday"))
  assert.ok(slice(SAMPLE_SENTENCES.english, "draw").includes("8pm"))
})

test("PS5 with a date keeps the example estimate and Dec 24 at 20:00", () => {
  const draft = parseRaffleSentence(SAMPLE_SENTENCES.ps5, now)
  assert.equal(draft.physical, true)
  assert.equal(draft.prizeLabel, "PS5")
  assert.equal(draft.exampleEstimate, 499)
  assert.equal(draft.winners, 2)
  assert.equal(draft.stake, 998)
  assert.equal(draft.draw?.getMonth(), 11)
  assert.equal(draft.draw?.getDate(), 24)
  assert.equal(draft.draw?.getHours(), 20)
})

test("missing date is flagged and blocks a complete draft", () => {
  const draft = parseRaffleSentence(SAMPLE_SENTENCES.missing, now)
  assert.equal(draft.physical, true)
  assert.equal(draft.prizeLabel, "PS5")
  assert.equal(draft.winners, 2)
  assert.equal(draft.exampleEstimate, 499)
  assert.equal(draft.stake, 998)
  assert.equal(draft.draw, null)
  assert.equal(draft.spans.some((span) => span.field === "draw"), false)
  const form = formFromDraft(draft, token)
  const issues = fieldIssues(form, now.getTime())
  assert.equal(issues.flags.draw, true)
  assert.equal(issues.flags.prize, false)
  assert.equal(issues.flags.winners, false)
  assert.equal(issues.flags.stake, false)
  assert.equal(issues.postOk, false)
  assert.ok(issues.needs.includes("a future draw time"))
  assert.ok(issues.needs.includes("X post ID"))
})

test("万 and 明天 parse, and an unknown item has no invented estimate", () => {
  const wan = parseRaffleSentence("抽 1万 USDT 给 2 个人，明天开奖", now)
  assert.equal(wan.stake, 10000)
  assert.equal(wan.winners, 2)
  assert.equal(wan.stablecoin, "USDT")
  assert.equal(wan.draw?.getDate(), 9)
  assert.equal(wan.draw?.getHours(), 20)

  const bike = parseRaffleSentence("Raffle a bicycle for 2 winners", now)
  assert.equal(bike.physical, true)
  assert.equal(bike.prizeLabel, "bicycle")
  assert.equal(bike.exampleEstimate, null)
  assert.equal(bike.stake, null)
  assert.equal(bike.winners, 2)
  assert.equal(bike.draw, null)
})

test("editing winners or the estimate keeps the stake linked", () => {
  const form = formFromDraft(parseRaffleSentence(SAMPLE_SENTENCES.iphone, now), token)
  const moreWinners = withEdit(form, "winners", "4")
  assert.equal(moreWinners.stakeText, "4796")
  assert.equal(moreWinners.perText, "1199")
  const cheaper = withEdit(form, "estimate", "1000")
  assert.equal(cheaper.perText, "1000")
  assert.equal(cheaper.stakeText, "3000")
  const stakeEdit = withEdit(form, "stake", "3000")
  assert.equal(stakeEdit.perText, "1000")
  assert.equal(stakeEdit.estimateText, "1000")
})

test("a filled post id is the only extra need on a complete iPhone draft", () => {
  const form = applyParsed(null, parseRaffleSentence(SAMPLE_SENTENCES.iphone, now), token)
  const open = fieldIssues(form, now.getTime())
  assert.deepEqual(open.needs, ["X post ID"])
  const ready = fieldIssues({ ...form, postId: "1234567890123456789" }, now.getTime())
  assert.deepEqual(ready.needs, [])
  assert.equal(ready.postOk, true)
})

test("the post draft names the stake token and does not call the example a market price", () => {
  const usdt = formFromDraft(parseRaffleSentence(SAMPLE_SENTENCES.usdt, now), token)
  const draft = buildPostDraft(usdt, { symbol: "mUSDC", chain: "Base Sepolia", raffleUrl: null, tz: "UTC+8" })
  assert.match(draft, /mUSDC/)
  assert.match(draft, /USDT/)
  assert.match(draft, /10,000/)
  assert.doesNotMatch(draft, /market price/i)
  assert.match(draft, /\[合约确认后填入\]/)

  const phone = formFromDraft(parseRaffleSentence(SAMPLE_SENTENCES.iphone, now), token)
  const english = buildPostDraft(
    { ...phone, locale: "en" },
    { symbol: "mUSDC", chain: "Base Sepolia", raffleUrl: "https://example.test/lottery/4", tz: "UTC+0" },
  )
  assert.match(english, /staked stablecoin equivalent/)
  assert.match(english, /does not ship/)
  assert.match(english, /not an official X product/)
  assert.match(english, /https:\/\/example.test\/lottery\/4/)
  assert.doesNotMatch(english, /market price/i)
})

test("empty and junk sentences do not throw", () => {
  assert.equal(parseRaffleSentence("   ", now).prizeLabel, "")
  const junk = parseRaffleSentence("hello", now)
  assert.equal(junk.prizeLabel, "")
  assert.equal(junk.draw, null)
  assert.equal(junk.winners, null)
})
