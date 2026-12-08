# Optional Grok parser for one-sentence creation

The create page reads a sentence such as "抽一台 iPhone 18 Pro，3 个人，12 月 20 号开奖" and fills the form.
By default this runs as local rules in the browser: no request, no key.
You can add an optional server endpoint that asks xAI's Grok to read the sentence instead.
If the endpoint is not set, is down, is slow (over 10 s in the browser, 8 s on the server), or returns something that fails validation, the page falls back to the local rules, so creating a raffle never depends on Grok.

Nothing about the contract, the ABI, or the wallet calls changes. The wallet still signs the same `approve` and `createAndStake`/`createLottery` calls, and the creator still reviews every field before signing.

## The key stays on the server

- Set `XAI_API_KEY` in the **server** environment only. Create it at https://console.x.ai.
- Never give it a `VITE_` prefix: Vite copies every `VITE_*` variable into the public JavaScript bundle.
- Do not put it in `frontend/.env.example`, in a commit, or in a chat. `.env` and `.env.local` are already git-ignored.
- The browser only ever calls your own endpoint, `POST /api/parse-raffle`. It never talks to api.x.ai.

## What the endpoint does

`POST /api/parse-raffle` with `{ "sentence": "...", "lang": "zh" | "en", "timeZone": "Asia/Shanghai" }` (`lang` and `timeZone` optional) calls the xAI chat completions API with a strict JSON schema, then validates the answer before returning it:

- sentence: at most 300 characters; request body at most 4 KB;
- winners: whole number 1 to 100, otherwise null (never silently changed to a different number);
- amounts: greater than 0 and at most 1,000,000,000; example item estimate at most 1,000,000;
- token word: only USDT, USDC, mUSDC or USD (the same words the local parser knows; the page still uses the stake token already selected, it does not change the token address);
- draw time: a real calendar time in the future and within 366 days, otherwise null;
- English "next <weekday>" is pinned to the soonest upcoming one, as in the local parser;
- highlighted phrases must be exact substrings of the sentence;
- the sentence is sent to the model as data, and the model's answer can only fill those fields.

Per-IP rate limit (default 10 per minute) and a global cap (default 120 per minute), kept in memory per server instance. On serverless hosts each instance counts separately, so treat it as a brake, not a guarantee; also set a spending limit in the xAI console.

Errors return `{ "ok": false, "error": "<code>" }` with 400, 405, 413, 429, 502, 503 or 504. Upstream error text, the sentence and the key are never logged or returned.

## Environment variables (server)

| Variable | Default | Meaning |
|---|---|---|
| `XAI_API_KEY` | none | Required. Without it the endpoint answers 503 and the page uses the local parser. |
| `XAI_MODEL` | `grok-4.20-0309-non-reasoning` | Any xAI chat model that supports structured output. A fast non-reasoning model is the right fit. |
| `XAI_TIMEOUT_MS` | `8000` | Timeout for the xAI call. |
| `PARSE_RATE_LIMIT_PER_MIN` | `10` | Per client IP. |
| `PARSE_GLOBAL_LIMIT_PER_MIN` | `120` | All clients, per instance. |
| `PARSER_ALLOWED_ORIGINS` | empty | Comma-separated origins allowed to call the endpoint cross-origin. Leave empty when the page and the endpoint share one origin. |
| `PORT`, `HOST`, `TRUST_PROXY` | `8787`, `127.0.0.1`, off | Standalone server only. Set `TRUST_PROXY=1` only behind a proxy that sets `x-forwarded-for`. |

## Turn it on in the page

The page reads one **public, build-time** variable, the URL of your endpoint:

```bash
VITE_PARSER_API_URL=/api/parse-raffle        # same origin
# or a full URL when the endpoint is on another host:
# VITE_PARSER_API_URL=https://parser.example.com/api/parse-raffle
```

When it is set, the page shows a small "Grok parser" / "Local parser" chip so the creator can see which one read the sentence, and the hint under the box says that the sentence is sent to the server.

## Run locally

```bash
cd frontend
npm install
XAI_API_KEY=... npm run api            # endpoint on http://127.0.0.1:8787/api/parse-raffle
echo 'VITE_PARSER_API_URL=/api/parse-raffle' > .env.local
npm run dev                            # Vite proxies /api to the endpoint
```

## Deploy

- **Vercel**: import the repo, set the project root to `frontend`, add `XAI_API_KEY` (and optionally `XAI_MODEL`) as environment variables **without** a `VITE_` prefix, and add `VITE_PARSER_API_URL=/api/parse-raffle`. `frontend/api/parse-raffle.ts` is meant to be picked up as a function (written to Vercel's Web-standard handler format; not yet deployed or tested on Vercel).
- **Any Node host or VPS**: run `npm run api` with the environment variables set, behind HTTPS and a reverse proxy that forwards `/api/parse-raffle`. This path was tested.
- **Static-only hosting** (for example GitHub Pages) cannot keep a key. Host the endpoint somewhere else, point `VITE_PARSER_API_URL` at it, and set `PARSER_ALLOWED_ORIGINS` to the page's origin.

## Privacy and cost

Each parse sends the typed sentence to your server and on to xAI. Do not promise users that it stays in the browser when this is on. In a live test with the default model a parse used about 1,100 prompt tokens and 100 completion tokens, about $0.0008 at the published price ($1.25 per million input, $0.20 cached, $2.50 per million output at the time of testing); check docs.x.ai for current prices. That run is written up in [grok-parser-live-test.md](grok-parser-live-test.md). The file has no API key.

## Replacing or removing it

The page calls `parseRaffleSentenceAuto` in `src/lib/parseRaffleRemote.ts`, which returns the same `RaffleSentenceDraft` as `parseRaffleSentence` (with `parser: "grok"` or `"local"`). Unset `VITE_PARSER_API_URL` to go back to local-only.

Tests: `npm run test:parser` covers the local rules, the output validation, the handler (limits, errors, timeout, rate limit), and the browser fallback.
