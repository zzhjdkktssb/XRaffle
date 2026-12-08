import assert from "node:assert/strict"
import { test } from "node:test"
import { handleParseRaffle, RateLimiter } from "../server/handler.ts"
import { calendarLines, localNow, validTimeZone } from "../server/grokParser.ts"
import { pinNextWeekday, sanitizeModelOutput, validDraw } from "../server/sanitize.ts"
import { draftFromWire, parseRaffleSentenceAuto } from "../src/lib/parseRaffleRemote.ts"

const NOW_LOCAL = "2026-12-09T00:17"
const FAKE_KEY = "test-key-not-real-0000"
const now = new Date(2026, 11, 9, 0, 17, 0)

function model(overrides: Record<string, unknown> = {}) {
  return {
    prize_kind: "physical",
    prize_label: "iPhone 18 Pro",
    unit_price_usd: 1199,
    stablecoin_amount: null,
    stablecoin_symbol: null,
    winners: 3,
    draw_local: "2026-12-20T20:00",
    quotes: { prize: "iPhone 18 Pro", winners: "3 个人", draw: "12 月 20 号", stake: null, per: null },
    ...overrides,
  }
}

const SENTENCE = "抽一台 iPhone 18 Pro，3 个人，12 月 20 号开奖"

test("sanitize: physical prize maps to estimate times winners with located spans", () => {
  const draft = sanitizeModelOutput(model(), SENTENCE, NOW_LOCAL)
  assert.equal(draft.parser, "grok")
  assert.equal(draft.physical, true)
  assert.equal(draft.stake, 3597)
  assert.equal(draft.exampleEstimate, 1199)
  assert.equal(draft.draw, "2026-12-20T20:00")
  assert.deepEqual(
    draft.spans.map((span) => [span.field, SENTENCE.slice(span.start, span.end)]),
    [
      ["prize", "iPhone 18 Pro"],
      ["winners", "3 个人"],
      ["draw", "12 月 20 号"],
    ],
  )
})

test("sanitize: stablecoin prize keeps the amount and marks one prize+stake span", () => {
  const text = "抽 10000 USDT 分给 10 个人，下周五开奖"
  const draft = sanitizeModelOutput(
    model({ prize_kind: "stablecoin", prize_label: null, unit_price_usd: null, stablecoin_amount: 10000, stablecoin_symbol: "USDT", winners: 10, draw_local: "2026-12-18T20:00", quotes: { prize: null, winners: "10 个人", draw: "下周五", stake: "10000 USDT", per: "分给" } }),
    text,
    NOW_LOCAL,
  )
  assert.equal(draft.physical, false)
  assert.equal(draft.stablecoin, "USDT")
  assert.equal(draft.stake, 10000)
  assert.equal(draft.prizeLabel, "10,000 USDT")
  assert.deepEqual(draft.spans.find((span) => span.field === "prize")?.also, "stake")
  assert.ok(draft.spans.some((span) => span.field === "per"))
})

test("sanitize: out-of-range numbers become null instead of passing through", () => {
  const injected = sanitizeModelOutput(model({ winners: 1_000_000 }), SENTENCE, NOW_LOCAL)
  assert.equal(injected.winners, null)
  assert.equal(injected.stake, null)
  for (const winners of [0, -3, 2.5, "5", NaN]) assert.equal(sanitizeModelOutput(model({ winners }), SENTENCE, NOW_LOCAL).winners, null)
  assert.equal(sanitizeModelOutput(model({ unit_price_usd: 5e9 }), SENTENCE, NOW_LOCAL).exampleEstimate, null)
  const hugeCoin = sanitizeModelOutput(model({ prize_kind: "stablecoin", stablecoin_amount: 1e15, stablecoin_symbol: "USDT" }), SENTENCE, NOW_LOCAL)
  assert.equal(hugeCoin.stake, null)
  assert.equal(hugeCoin.stablecoin, null)
})

test("sanitize: token word must come from the whitelist", () => {
  const bad = sanitizeModelOutput(model({ prize_kind: "stablecoin", stablecoin_amount: 50, stablecoin_symbol: "DOGE" }), "50 DOGE", NOW_LOCAL)
  assert.equal(bad.stablecoin, null)
  assert.equal(bad.stake, null)
  for (const symbol of ["USDT", "USDC", "mUSDC", "USD"]) {
    assert.equal(sanitizeModelOutput(model({ prize_kind: "stablecoin", stablecoin_amount: 50, stablecoin_symbol: symbol }), "x", NOW_LOCAL).stablecoin, symbol)
  }
})

test("sanitize: draw must be a real future time within a year", () => {
  assert.equal(validDraw("2026-12-09T00:17", NOW_LOCAL), null)
  assert.equal(validDraw("2026-12-08T20:00", NOW_LOCAL), null)
  assert.equal(validDraw("2026-12-09T00:18", NOW_LOCAL), "2026-12-09T00:18")
  assert.equal(validDraw("2026-02-30T20:00", NOW_LOCAL), null)
  assert.equal(validDraw("2026-12-20T25:00", NOW_LOCAL), null)
  assert.equal(validDraw("2026-12-20 20:00", NOW_LOCAL), null)
  assert.equal(validDraw("2029-01-01T20:00", NOW_LOCAL), null)
  assert.equal(validDraw(12345, NOW_LOCAL), null)
})

test("sanitize: label is cleaned, quotes that are not in the sentence are dropped, non-objects throw", () => {
  const draft = sanitizeModelOutput(model({ prize_label: "<b>PS5</b>\n" + "x".repeat(200), quotes: { prize: "not in sentence", winners: null, draw: null, stake: null, per: null } }), SENTENCE, NOW_LOCAL)
  assert.ok(!/[<>\n]/.test(draft.prizeLabel))
  assert.ok(draft.prizeLabel.length <= 80)
  assert.equal(draft.spans.some((span) => span.field === "prize"), false)
  assert.throws(() => sanitizeModelOutput("nope", SENTENCE, NOW_LOCAL))
  assert.throws(() => sanitizeModelOutput(null, SENTENCE, NOW_LOCAL))
  assert.throws(() => sanitizeModelOutput([1], SENTENCE, NOW_LOCAL))
  assert.equal(sanitizeModelOutput({}, "hello", NOW_LOCAL).prizeLabel, "")
})

test("time helpers", () => {
  assert.equal(validTimeZone("Asia/Shanghai"), true)
  assert.equal(validTimeZone("Mars/Base"), false)
  assert.equal(localNow(new Date("2026-12-08T16:17:00Z"), "Asia/Shanghai").text, NOW_LOCAL)
  assert.match(calendarLines(NOW_LOCAL), /2026-12-09 Wednesday \(today\)\n2026-12-10 Thursday/)
})

function xaiOk(content: unknown) {
  return new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }], usage: { prompt_tokens: 900, completion_tokens: 60, prompt_tokens_details: { cached_tokens: 128 }, cost_in_usd_ticks: 1000 } }), { status: 200 })
}

function post(body: unknown, init: { raw?: string } = {}) {
  return new Request("http://localhost/api/parse-raffle", { method: "POST", headers: { "content-type": "application/json" }, body: init.raw ?? JSON.stringify(body) })
}

const env = { XAI_API_KEY: FAKE_KEY, XAI_MODEL: "grok-test" }

test("handler: happy path sends the key only to xAI and never returns it", async () => {
  let seenAuth = ""
  let seenBody = ""
  const fetchImpl = (async (_url: string, init: RequestInit) => {
    seenAuth = String((init.headers as Record<string, string>).authorization)
    seenBody = String(init.body)
    return xaiOk(model())
  }) as unknown as typeof fetch
  const response = await handleParseRaffle(post({ sentence: SENTENCE, timeZone: "Asia/Shanghai" }), { env, fetchImpl, now: new Date("2026-12-08T16:17:00Z"), limiter: new RateLimiter(5, 50), ip: "1.1.1.1" })
  const text = await response.text()
  assert.equal(response.status, 200)
  assert.equal(seenAuth, "Bearer " + FAKE_KEY)
  assert.ok(!seenBody.includes(FAKE_KEY))
  assert.ok(!text.includes(FAKE_KEY))
  const body = JSON.parse(text)
  assert.equal(body.draft.stake, 3597)
  assert.equal(body.model, "grok-test")
  assert.equal(body.usage.promptTokens, 900)
  assert.equal(JSON.parse(seenBody).model, "grok-test")
})

test("handler: validation, size limit, method, missing key", async () => {
  const opts = { env, limiter: new RateLimiter(100, 100), ip: "2.2.2.2", fetchImpl: (async () => xaiOk(model())) as unknown as typeof fetch }
  assert.equal((await handleParseRaffle(post({}), opts)).status, 400)
  assert.equal((await handleParseRaffle(post({ sentence: "   " }), opts)).status, 400)
  assert.equal((await handleParseRaffle(post({ sentence: 5 }), opts)).status, 400)
  assert.equal((await handleParseRaffle(post(null, { raw: "{not json" }), opts)).status, 400)
  assert.equal((await handleParseRaffle(post({ sentence: "x".repeat(301) }), opts)).status, 413)
  assert.equal((await handleParseRaffle(post({ sentence: "x".repeat(6000) }), opts)).status, 413)
  assert.equal((await handleParseRaffle(post({ sentence: "ok", timeZone: "Mars/Base" }), opts)).status, 400)
  assert.equal((await handleParseRaffle(new Request("http://localhost/api/parse-raffle"), opts)).status, 405)
  assert.equal((await handleParseRaffle(post({ sentence: "ok" }), { ...opts, env: {} })).status, 503)
})

test("handler: rate limit per ip and globally", async () => {
  const fetchImpl = (async () => xaiOk(model())) as unknown as typeof fetch
  const limiter = new RateLimiter(2, 3)
  const run = (ip: string) => handleParseRaffle(post({ sentence: SENTENCE }), { env, fetchImpl, limiter, ip }).then((r) => r.status)
  assert.deepEqual([await run("a"), await run("a"), await run("a")], [200, 200, 429])
  assert.equal(await run("b"), 200)
  assert.equal(await run("c"), 429)
  const timed = new RateLimiter(1, 10, 1000)
  assert.equal(timed.take("z", 0), true)
  assert.equal(timed.take("z", 500), false)
  assert.equal(timed.take("z", 1500), true)
})

test("handler: upstream failures map to safe error codes", async () => {
  const mk = (fetchImpl: typeof fetch) => handleParseRaffle(post({ sentence: SENTENCE }), { env, fetchImpl, limiter: new RateLimiter(99, 99), ip: "3.3.3.3" })
  const r500 = await mk((async () => new Response("secret upstream detail", { status: 500 })) as unknown as typeof fetch)
  assert.equal(r500.status, 502)
  assert.ok(!(await r500.text()).includes("secret upstream detail"))
  assert.equal((await mk((async () => new Response("not json", { status: 200 })) as unknown as typeof fetch)).status, 502)
  assert.equal((await mk((async () => xaiOk("a string")) as unknown as typeof fetch)).status, 502)
  assert.equal((await mk((async () => { throw new Error("boom " + FAKE_KEY) }) as unknown as typeof fetch)).status, 502)
  const slow = (async (_url: string, init: RequestInit) =>
    new Promise((_resolve, reject) => init.signal?.addEventListener("abort", () => reject(new Error("aborted"))))) as unknown as typeof fetch
  const timed = await handleParseRaffle(post({ sentence: SENTENCE }), { env: { ...env, XAI_TIMEOUT_MS: "30" }, fetchImpl: slow, limiter: new RateLimiter(9, 9), ip: "4.4.4.4" })
  assert.equal(timed.status, 504)
})

test("handler: CORS only for listed origins", async () => {
  const request = new Request("http://localhost/api/parse-raffle", { method: "OPTIONS", headers: { origin: "https://app.example" } })
  assert.equal((await handleParseRaffle(request, { env: { ...env, PARSER_ALLOWED_ORIGINS: "https://app.example" } })).headers.get("access-control-allow-origin"), "https://app.example")
  assert.equal((await handleParseRaffle(request, { env })).headers.get("access-control-allow-origin"), null)
})

test("client: draftFromWire accepts a good draft and rejects bad ones", () => {
  const wire = sanitizeModelOutput(model(), SENTENCE, NOW_LOCAL)
  const draft = draftFromWire(wire, SENTENCE, now)
  assert.ok(draft)
  assert.equal(draft?.parser, "grok")
  assert.equal(draft?.draw?.getDate(), 20)
  assert.equal(draft?.draw?.getHours(), 20)
  assert.equal(draft?.locale, "zh")
  assert.equal(draftFromWire({ ...wire, winners: 1_000_000 }, SENTENCE, now), null)
  assert.equal(draftFromWire({ ...wire, stablecoin: "DOGE" }, SENTENCE, now), null)
  assert.equal(draftFromWire({ ...wire, draw: "2026-12-01T20:00" }, SENTENCE, now), null)
  assert.equal(draftFromWire({ ...wire, draw: "tomorrow" }, SENTENCE, now), null)
  assert.equal(draftFromWire({ ...wire, spans: [{ field: "prize", start: 0, end: 9999 }] }, SENTENCE, now), null)
  assert.equal(draftFromWire({ ...wire, spans: [{ field: "evil", start: 0, end: 2 }] }, SENTENCE, now), null)
  assert.equal(draftFromWire({ ...wire, parser: "local" }, SENTENCE, now), null)
  assert.equal(draftFromWire(null, SENTENCE, now), null)
})

test("client: falls back to the local parser on unset url, errors, bad status, bad body, and timeout", async () => {
  const wire = sanitizeModelOutput(model(), SENTENCE, NOW_LOCAL)
  const respond = (body: unknown, status = 200) => (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch
  const url = "/api/parse-raffle"
  const unset = await parseRaffleSentenceAuto(SENTENCE, { url: "", now })
  assert.equal(unset.parser, "local")
  assert.equal((await parseRaffleSentenceAuto(SENTENCE, { url, now, fetchImpl: respond({ ok: true, draft: wire }) })).parser, "grok")
  assert.equal((await parseRaffleSentenceAuto(SENTENCE, { url, now, fetchImpl: (async () => { throw new TypeError("network") }) as unknown as typeof fetch })).parser, "local")
  assert.equal((await parseRaffleSentenceAuto(SENTENCE, { url, now, fetchImpl: respond({ ok: false }, 502) })).parser, "local")
  assert.equal((await parseRaffleSentenceAuto(SENTENCE, { url, now, fetchImpl: respond({ ok: true, draft: { ...wire, winners: 99999 } }) })).parser, "local")
  assert.equal((await parseRaffleSentenceAuto(SENTENCE, { url, now, fetchImpl: (async () => new Response("<html>", { status: 200 })) as unknown as typeof fetch })).parser, "local")
  const slow = (async (_u: string, init: RequestInit) => new Promise((_res, rej) => init.signal?.addEventListener("abort", () => rej(new Error("a"))))) as unknown as typeof fetch
  const timed = await parseRaffleSentenceAuto(SENTENCE, { url, now, fetchImpl: slow, timeoutMs: 20 })
  assert.equal(timed.parser, "local")
  assert.equal(timed.winners, 3)
  const empty = await parseRaffleSentenceAuto("   ", { url, now })
  assert.equal(empty.parser, "local")
})

test("sanitize: English next <weekday> is pinned to the soonest upcoming one, 下周五 is left alone", () => {
  // 2026-12-09 is a Wednesday.
  assert.equal(pinNextWeekday("2026-12-18T20:00", "Giveaway 5000 USDT, next Friday 8pm", NOW_LOCAL), "2026-12-11T20:00")
  assert.equal(pinNextWeekday("2026-12-14T20:00", "Give away 2.5 ETH next Monday", NOW_LOCAL), "2026-12-14T20:00")
  assert.equal(pinNextWeekday("2026-12-18T20:00", "抽 10000 USDT，下周五开奖", NOW_LOCAL), "2026-12-18T20:00")
  assert.equal(pinNextWeekday("2026-12-30T20:00", "next Friday or Dec 30", NOW_LOCAL), "2026-12-30T20:00")
  assert.equal(pinNextWeekday(null, "next Friday", NOW_LOCAL), null)
  const draft = sanitizeModelOutput(model({ draw_local: "2026-12-18T20:00", quotes: { prize: null, winners: null, draw: "next Friday 8pm", stake: null, per: null } }), "Raffle a PS5, next Friday 8pm", NOW_LOCAL)
  assert.equal(draft.draw, "2026-12-11T20:00")
})
