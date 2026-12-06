# X API v2 integration notes

Document date: 2026-11-29 (Asia/Shanghai). Sources: the 2026-11-29 documentation review Page and official X API v2 OpenAPI 2.175 (`https://api.x.com/2/openapi.json`, server `https://api.x.com`). This is an implementation note, not X approval, not a partnership claim, and not legal advice.

Nothing in this repository constitutes an approved X Developer application. No live calls to `api.x.com` or `api.twitter.com` were made during this work, and no Bearer or OAuth secrets were added to a project `.env`.

## What is implemented

Official read-only support lives in `backend/xClient.js`, with ownership proof in `backend/bindings.js` and eligibility in `backend/lotteryBackend.js`.

- `X_CLIENT_MODE` must be set. If it is omitted, the process stops. It does not fall back to mock data or to the live API. `X_CLIENT_MODE=mock` is for local tests and is refused when `NODE_ENV=production`. `X_CLIENT_MODE=live` requires `X_BEARER_TOKEN` and still only uses official GET read endpoints (plus the official OAuth token URL, which is not called unless a login is explicitly started).
- Official host: `https://api.x.com/2`. Older examples may still mention `https://api.twitter.com`; that is not the default.
- Quotes use `GET /2/tweets/:id/quote_tweets` (not `quoted_by`, which does not exist in OpenAPI 2.175).
- Reposts: `GET /2/tweets/:id/retweeted_by`.
- Likes: `GET /2/tweets/:id/liking_users`, stopping at the documented 100-user cap. A full like check for one signed-in user is `GET /2/users/:id/liked_tweets` (user-context).
- Replies: `GET /2/tweets/search/recent` with `in_reply_to_tweet_id:{id}` (7-day window). A clearly labeled `searchRepliesAll` hook calls `GET /2/tweets/search/all` only when invoked; it is not the default.
- Follows: `GET /2/users/:id/followers` and `GET /2/users/:id/following`. Signed-in follow checks use `GET /2/users/:id?user.fields=connection_status`.
- HTTP 429: honor `Retry-After` or `x-rate-limit-reset`; wait at most `maxRetryWaitMs` (default 15s) and retry once. No tight retry loop when the wait is missing or too long.
- Write/automation endpoints (`POST /2/users/:id/likes`, `POST /2/users/:id/following`, `POST /2/users/:id/retweets`, and related deletes) are refused. Write scopes are not requested.
- Premium: `verified` and `verified_type` are never treated as X Premium/Blue. `subscription_type` is only a reliable Premium check for the authenticated user from `GET /2/users/me` (`Basic` / `Premium` / `PremiumPlus`).
- Ownership: `BindingService` no longer accepts a client-supplied `xUserId` as proof. The path is OAuth 2.0 Authorization Code with PKCE and `GET /2/users/me`, then a wallet signature that must match that user id. Tests and the local demo inject a `/users/me` fixture because live login cannot be completed without credentials.

## What still needs a real Bearer or user login

- A developer account, app, and pre-purchased credits at [console.x.com](https://console.x.com). This repo does not apply for that.
- App-only `X_BEARER_TOKEN` and `X_CLIENT_MODE=live` before any public list read hits the live API.
- `X_OAUTH_CLIENT_ID`, `X_OAUTH_REDIRECT_URI`, and (for confidential clients) `X_OAUTH_CLIENT_SECRET` to start a real Sign in with X flow.
- User access tokens for `/2/users/me`, `connection_status`, and `/2/users/:id/liked_tweets`. Access tokens default to two hours; `offline.access` is requested so a refresh token can be issued. Tokens are not stored by the current bind record.
- Confirming that a given app can actually call `search/all` and whether `liking_users` accepts app-only Bearer in practice (see conflicts below).
- A frontend Sign in with X UI that meets X Login display rules, plus deletion and off-X matching consent handling.

## Official-doc conflicts accommodated

- **Host:** current OpenAPI/docs use `https://api.x.com`; older text uses `https://api.twitter.com`. Default is `api.x.com`.
- **Authorize URL:** the OAuth 2.0 PKCE guide uses `https://x.com/i/oauth2/authorize`. OpenAPI 2.175 lists `https://api.x.com/2/oauth2/authorize`. The client uses the guide URL and keeps the OpenAPI URL as a documented constant.
- **`liking_users` / `liked_tweets` auth:** Likes introduction and the auth mapping describe app-only access; OpenAPI 2.175 security for these paths lists user tokens only. The client can send either token the caller provides and records the conflict.
- **`search/all` access:** still published in OpenAPI 2.175 (full archive, `max_results` 10–500). Search intro has said pay-per-use / Enterprise; the authentication mapping has said Academic Research. The hook exists but is not default and is not claimed as available.
- **Field names:** OpenAPI 2.175 uses `post.fields`; older docs used `tweet.fields`. This client sends `post.fields`.
- **`subscription_type` wording:** OpenAPI says it is the "X Blue subscription type" (`Basic`, `Premium`, `PremiumPlus`, or `None`). The data dictionary adds that it always returns `None` when the user is not the authenticated user. Eligibility follows the data-dictionary restriction.
- **`verified_type=blue`:** documented as an example verified type, not as a paid Premium tier. It is not used as a Premium check.
- **Likes cap vs pagination:** the Likes introduction caps `liking_users` at 100 users per post; quick starts still show pagination. This client will not follow a `next_token` past 100 users and marks the result incomplete at the cap.
- **Search query length:** OpenAPI 2.175 allows `query` up to 4096 characters; some rate-limit / search pages have said 512 for `search/recent`. Generated queries here are short operators only.

Campaign rules that require follows or reposts as entry remain a policy question (Developer Guidelines mark that pattern as risky). That is not decided by this implementation.
