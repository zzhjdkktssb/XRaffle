const axios = require("axios");
const crypto = require("crypto");
const { hideSecret } = require("./config");

/**
 * Official API origin from X API v2 OpenAPI 2.175 `servers` and current docs.x.com examples:
 *   https://api.x.com
 * Paths are under `/2`. Some older pages and examples still mention https://api.twitter.com;
 * this client defaults to the documented current host and does not call the legacy host
 * unless an explicit baseUrl is passed.
 */
const DEFAULT_API_ORIGIN = "https://api.x.com";
const DEFAULT_API_BASE = "https://api.x.com/2";

/**
 * OAuth 2.0 Authorization Code with PKCE.
 * Authorize URL from the official OAuth 2.0 PKCE guide: https://x.com/i/oauth2/authorize
 * OpenAPI 2.175 lists a conflicting authorize URL: https://api.x.com/2/oauth2/authorize
 * This client uses the guide URL by default and documents the conflict.
 * Token URL (OpenAPI + guide): https://api.x.com/2/oauth2/token
 */
const OAUTH_AUTHORIZE_URL = "https://x.com/i/oauth2/authorize";
const OAUTH_AUTHORIZE_URL_OPENAPI = "https://api.x.com/2/oauth2/authorize";
const OAUTH_TOKEN_URL = "https://api.x.com/2/oauth2/token";

/** Read-only scopes we intend to request. Write scopes are never requested or called. */
const DEFAULT_OAUTH_SCOPES = [
  "tweet.read",
  "users.read",
  "like.read",
  "follows.read",
  "offline.access",
];

const WRITE_SCOPES = ["tweet.write", "like.write", "follows.write"];

/**
 * Official interaction paths. There is no `quoted_by` path in OpenAPI 2.175 or the
 * official Retweets / quote documentation. Quotes are GET /2/tweets/:id/quote_tweets.
 */
const INTERACTION_PATHS = {
  retweeted_by: "retweeted_by",
  liking_users: "liking_users",
  likes: "liking_users",
  quote_tweets: "quote_tweets",
  quotes: "quote_tweets",
  quoted: "quote_tweets",
};

/** Likes introduction: liking_users returns at most 100 users per post, all-time. */
const LIKING_USERS_DOCUMENTED_CAP = 100;

/** Data dictionary / OpenAPI User.subscription_type examples. */
const PREMIUM_SUBSCRIPTION_TYPES = new Set(["Basic", "Premium", "PremiumPlus"]);

const DEFAULT_USER_FIELDS = "id,username,name,verified,verified_type,subscription_type";

/**
 * OpenAPI 2.175 names this query parameter `post.fields`. Older docs used `tweet.fields`.
 * This client sends `post.fields` unless overridden.
 */
const DEFAULT_POST_FIELDS_PARAM = "post.fields";

const DISALLOWED_WRITE_URL_PATTERN =
  /\/2\/users\/[^/]+\/(likes|retweets|following)(?:\/|$)/i;

class RateLimitError extends Error {
  constructor(message, { retryAfterMs, resetAt, headers } = {}) {
    super(message);
    this.name = "RateLimitError";
    this.retryAfterMs = retryAfterMs;
    this.resetAt = resetAt;
    this.rateLimitHeaders = headers || null;
  }
}

class XApiError extends Error {
  constructor(message, { status, url } = {}) {
    super(message);
    this.name = "XApiError";
    this.status = status;
    this.url = url;
  }
}

function assertXPostId(postId) {
  if (!/^\d{1,19}$/.test(String(postId))) {
    throw new Error("xPostId must be 1-19 digits");
  }
}

function encodePathId(value) {
  return encodeURIComponent(String(value));
}

function base64Url(buffer) {
  return Buffer.from(buffer)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function generatePkcePair() {
  const codeVerifier = base64Url(crypto.randomBytes(32));
  const codeChallenge = base64Url(crypto.createHash("sha256").update(codeVerifier).digest());
  return { codeVerifier, codeChallenge, codeChallengeMethod: "S256" };
}

function generateOAuthState() {
  return base64Url(crypto.randomBytes(16));
}

function buildAuthorizationUrl({
  clientId,
  redirectUri,
  state,
  scopes,
  codeChallenge,
  authorizeUrl,
} = {}) {
  if (!clientId) throw new Error("X OAuth clientId is required to build the authorize URL");
  if (!redirectUri) throw new Error("X OAuth redirectUri is required to build the authorize URL");
  if (!codeChallenge) throw new Error("PKCE code_challenge is required");
  if (!state) throw new Error("OAuth state is required");
  const scopeList = scopes || DEFAULT_OAUTH_SCOPES;
  for (const scope of scopeList) {
    if (WRITE_SCOPES.includes(scope)) {
      throw new Error(`Refusing to request write scope: ${scope}`);
    }
  }
  const url = new URL(authorizeUrl || OAUTH_AUTHORIZE_URL);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("scope", scopeList.join(" "));
  url.searchParams.set("state", state);
  url.searchParams.set("code_challenge", codeChallenge);
  url.searchParams.set("code_challenge_method", "S256");
  return url.toString();
}

/**
 * Assess X Premium / paid subscription status using only documented fields.
 *
 * Official data dictionary: `subscription_type` is the Premium subscription of the
 * authenticated user (None, Basic, Premium, PremiumPlus) and "Will always return None
 * if the user is not the authenticated user."
 *
 * `verified` only means a verified X user; it is not Premium/Blue.
 * `verified_type` examples include blue, business, government, or none. Official field
 * text does not define `verified_type=blue` as a paid Premium subscription or a tier.
 *
 * Therefore this function only reports a reliable Premium result when the user is the
 * authenticated subject of GET /2/users/me (or an equivalent user-context self read).
 */
function assessPremiumStatus(user, { authenticatedUserId, source } = {}) {
  if (!user) {
    return { isPremium: false, reliable: false, reason: "missing_user", subscriptionType: null };
  }
  const id = user.id !== undefined && user.id !== null ? String(user.id) : "";
  const subscriptionType = user.subscription_type || user.subscriptionType || null;
  const fromUsersMe =
    source === "users_me" ||
    user.premiumSource === "users_me" ||
    (authenticatedUserId !== undefined &&
      authenticatedUserId !== null &&
      id !== "" &&
      String(authenticatedUserId) === id);

  if (!fromUsersMe) {
    return {
      isPremium: false,
      reliable: false,
      reason: "subscription_type_only_for_authenticated_user",
      subscriptionType,
      verified: user.verified,
      verifiedType: user.verified_type || user.verifiedType || null,
    };
  }

  const isPremium = PREMIUM_SUBSCRIPTION_TYPES.has(subscriptionType);
  return {
    isPremium,
    reliable: true,
    reason: isPremium ? "subscription_type" : "subscription_type_not_premium",
    subscriptionType: subscriptionType || "None",
    source: "users_me",
  };
}

/**
 * @deprecated Do not treat this as an official Blue badge check.
 * Returns true only when assessPremiumStatus is reliable and the authenticated
 * user's subscription_type is Basic, Premium, or PremiumPlus.
 */
function isBlueVerified(user, options = {}) {
  const result = assessPremiumStatus(user, options);
  return result.reliable && result.isPremium;
}

function headerValue(headers, name) {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  if (typeof headers.get === "function") {
    return headers.get(name) || headers.get(target);
  }
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === target) {
      return Array.isArray(value) ? value[0] : value;
    }
  }
  return undefined;
}

function parseRetryAfterMs(headers, nowMs = Date.now()) {
  const retryAfter = headerValue(headers, "retry-after");
  if (retryAfter !== undefined && retryAfter !== null && String(retryAfter).trim() !== "") {
    const asNumber = Number(retryAfter);
    if (Number.isFinite(asNumber)) {
      return Math.max(0, asNumber * 1000);
    }
    const asDate = Date.parse(String(retryAfter));
    if (!Number.isNaN(asDate)) {
      return Math.max(0, asDate - nowMs);
    }
  }
  const reset = headerValue(headers, "x-rate-limit-reset");
  if (reset !== undefined && reset !== null && String(reset).trim() !== "") {
    const resetSec = Number(reset);
    if (Number.isFinite(resetSec)) {
      return Math.max(0, resetSec * 1000 - nowMs);
    }
  }
  return null;
}

function collectRateLimitHeaders(headers) {
  if (!headers) return null;
  const names = [
    "retry-after",
    "x-rate-limit-limit",
    "x-rate-limit-remaining",
    "x-rate-limit-reset",
  ];
  const out = {};
  for (const name of names) {
    const value = headerValue(headers, name);
    if (value !== undefined) out[name] = String(value);
  }
  return Object.keys(out).length ? out : null;
}

const SUPPORTED_INTERACTIONS = new Set([
  "retweeted_by",
  "liking_users",
  "quote_tweets",
  "replies",
  "replied",
  "search/recent",
  "search/all",
  "replies_all",
]);

function resolveInteraction(interactionType) {
  const official = INTERACTION_PATHS[interactionType] || interactionType;
  if (!SUPPORTED_INTERACTIONS.has(official)) {
    throw new Error(
      `Unsupported official interaction type "${interactionType}". Use retweeted_by, liking_users, quote_tweets, or replies.`
    );
  }
  return official;
}

function isWriteApiUrl(url, method = "GET") {
  const upper = String(method || "GET").toUpperCase();
  if (upper === "GET" || upper === "HEAD" || upper === "OPTIONS") {
    return false;
  }
  let pathname = url;
  try {
    pathname = new URL(url, DEFAULT_API_ORIGIN).pathname;
  } catch {
    // keep raw
  }
  if (/\/2\/oauth2\/token\/?$/.test(pathname) && upper === "POST") {
    return false;
  }
  return DISALLOWED_WRITE_URL_PATTERN.test(pathname) || DISALLOWED_WRITE_URL_PATTERN.test(String(url));
}

function assertReadOnlyRequest(method, url) {
  const upper = String(method || "GET").toUpperCase();
  if (isWriteApiUrl(url, upper)) {
    throw new XApiError(
      `Refusing to call X write/automation endpoint ${upper} ${url}. This product only uses official read endpoints.`,
      { url }
    );
  }
  if (upper !== "GET" && upper !== "HEAD" && upper !== "OPTIONS") {
    let pathname = url;
    try {
      pathname = new URL(url, DEFAULT_API_ORIGIN).pathname;
    } catch {
      // keep raw
    }
    if (!/\/2\/oauth2\/token\/?$/.test(pathname)) {
      throw new XApiError(
        `Refusing non-GET X API request ${upper} ${url}. Live client is read-only except the official OAuth token endpoint.`,
        { url }
      );
    }
  }
}

function usersFromPostList(payload) {
  const posts = payload?.data || [];
  const includes = payload?.includes?.users || [];
  const byId = new Map(includes.map((user) => [String(user.id), user]));
  const users = [];
  const seen = new Set();
  for (const post of posts) {
    const authorId = post.author_id || post.authorId;
    if (!authorId) continue;
    const key = String(authorId);
    if (seen.has(key)) continue;
    seen.add(key);
    users.push(byId.get(key) || { id: key });
  }
  return { posts, users };
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * In-process X API stand-in. Tests and local demos must use this (or another injected provider).
 * Never invents live API results and never opens a network connection.
 */
class MockXApiClient {
  /**
   * @param {Record<string, object[]>} interactionsByKey  keyed by postId or "postId:interactionType"
   */
  constructor(interactionsByKey = {}) {
    this.interactionsByKey = interactionsByKey;
    this.calls = [];
  }

  _lookup(keys, fallback = []) {
    for (const key of keys) {
      if (this.interactionsByKey[key]) {
        return this.interactionsByKey[key];
      }
    }
    return fallback;
  }

  async fetchInteractions(postId, interactionType = "retweeted_by") {
    assertXPostId(postId);
    const official = resolveInteraction(interactionType);
    const key = `${postId}:${interactionType}`;
    const officialKey = `${postId}:${official}`;
    const users = this.interactionsByKey[key] || this.interactionsByKey[officialKey] || this.interactionsByKey[postId] || [];
    if (official === "liking_users") {
      const capped = users.slice(0, LIKING_USERS_DOCUMENTED_CAP);
      const capReached = users.length >= LIKING_USERS_DOCUMENTED_CAP;
      return { users: capped, incomplete: capReached, capReached, cap: LIKING_USERS_DOCUMENTED_CAP };
    }
    return { users, incomplete: false, capReached: false };
  }

  async fetchLikingUsers(postId) {
    const detailed = await this.fetchInteractions(postId, "liking_users");
    return {
      users: detailed.users,
      incomplete: detailed.incomplete,
      capReached: detailed.capReached,
      cap: LIKING_USERS_DOCUMENTED_CAP,
    };
  }

  async searchRepliesRecent(postId) {
    return {
      users: this._lookup([`${postId}:replies`, `${postId}:search/recent`], []),
      window: "7d",
      endpoint: "/2/tweets/search/recent",
    };
  }

  /**
   * Clearly labeled hook for GET /2/tweets/search/all (still published in OpenAPI 2.175).
   * Search intro vs authentication-mapping pages disagree on who can call this. Not used by default.
   */
  async searchRepliesAll(postId) {
    return {
      users: this._lookup([`${postId}:replies_all`, `${postId}:search/all`, `${postId}:replies`], []),
      window: "full_archive",
      endpoint: "/2/tweets/search/all",
      availabilityUnconfirmed: true,
    };
  }

  async fetchFollowers(userId) {
    return this._lookup([`followers:${userId}`, userId], []);
  }

  async fetchFollowing(userId) {
    return this._lookup([`following:${userId}`], []);
  }

  async checkConnectionStatus() {
    return { following: false, connectionStatus: [], reliable: false };
  }
}

/**
 * Official X API v2 read client. Constructed only with a Bearer token (app-only).
 * User-context methods require a separate OAuth 2.0 user access token argument.
 * Tests should inject `http` and must not point this at the live network without a stub.
 */
class LiveXApiClient {
  constructor({
    bearerToken,
    baseUrl,
    http,
    userFields,
    postFieldsParam,
    sleep,
    maxRetryWaitMs,
    now,
  } = {}) {
    if (!bearerToken) {
      throw new Error("LiveXApiClient requires a bearer token");
    }
    hideSecret(this, "bearerToken", bearerToken);
    this.baseUrl = (baseUrl || DEFAULT_API_BASE).replace(/\/$/, "");
    this.http = http || axios;
    this.userFields = userFields || DEFAULT_USER_FIELDS;
    this.postFieldsParam = postFieldsParam || DEFAULT_POST_FIELDS_PARAM;
    this.sleep = sleep || defaultSleep;
    this.maxRetryWaitMs = maxRetryWaitMs !== undefined ? Number(maxRetryWaitMs) : 15_000;
    this.now = now || (() => Date.now());
    this.calls = [];
  }

  _authHeader(accessToken) {
    const token = accessToken || this.bearerToken;
    return { Authorization: `Bearer ${token}` };
  }

  async _request(method, url, { params, accessToken, retry = true, headers } = {}) {
    assertReadOnlyRequest(method, url);
    const requestHeaders = { ...(headers || {}), ...this._authHeader(accessToken) };
    this.calls.push({ method: String(method).toUpperCase(), url, params: params || null });
    try {
      let res;
      const verb = String(method).toUpperCase();
      if (typeof this.http.request === "function") {
        res = await this.http.request({
          method,
          url,
          params,
          headers: requestHeaders,
        });
      } else if (verb === "GET" && typeof this.http.get === "function") {
        // Compatibility with test stubs that only implement axios-style get().
        res = await this.http.get(url, { headers: requestHeaders, params });
      } else if (verb === "POST" && typeof this.http.post === "function") {
        throw new XApiError("POST must go through http.request for the official OAuth token URL", { url });
      } else {
        throw new Error("Injected http adapter must implement request() or get()");
      }
      return res;
    } catch (err) {
      const status = err.response?.status;
      if (status === 429) {
        const rateHeaders = collectRateLimitHeaders(err.response.headers);
        const retryAfterMs = parseRetryAfterMs(err.response.headers, this.now());
        const rateErr = new RateLimitError(
          `X API rate limited (HTTP 429) for ${url}`,
          { retryAfterMs, resetAt: rateHeaders && rateHeaders["x-rate-limit-reset"], headers: rateHeaders }
        );
        if (!retry) {
          throw rateErr;
        }
        if (retryAfterMs === null || retryAfterMs <= 0) {
          // No documented wait we can honor: do not tight-loop a retry.
          throw rateErr;
        }
        if (retryAfterMs > this.maxRetryWaitMs) {
          throw rateErr;
        }
        await this.sleep(retryAfterMs);
        return this._request(method, url, { params, accessToken, retry: false, headers });
      }
      const message = err.response?.data?.title || err.response?.data?.detail || err.message || "X API request failed";
      throw new XApiError(String(message), { status, url });
    }
  }

  async _get(url, opts) {
    return this._request("GET", url, opts);
  }

  async _paginateUsers(url, { maxResults, cap, params } = {}) {
    const users = [];
    let paginationToken;
    let stoppedAtCap = false;
    do {
      const remaining = cap !== undefined ? cap - users.length : maxResults;
      if (cap !== undefined && remaining <= 0) {
        stoppedAtCap = true;
        break;
      }
      const pageSize = Math.min(maxResults || 100, remaining || maxResults || 100);
      const pageParams = {
        max_results: pageSize,
        "user.fields": this.userFields,
        ...(params || {}),
      };
      if (paginationToken) {
        pageParams.pagination_token = paginationToken;
      }
      const res = await this._get(url, { params: pageParams });
      const page = res.data?.data || [];
      users.push(...page);
      paginationToken = res.data?.meta?.next_token || undefined;
      if (cap !== undefined && users.length >= cap) {
        stoppedAtCap = users.length >= cap;
        break;
      }
    } while (paginationToken);
    return {
      users: cap !== undefined ? users.slice(0, cap) : users,
      incomplete: Boolean(paginationToken) || stoppedAtCap,
      nextToken: paginationToken,
    };
  }

  async _paginatePostsAsUsers(url, { maxResults, minResults, params, cap } = {}) {
    const allUsers = [];
    const seen = new Set();
    const posts = [];
    let paginationToken;
    do {
      const pageParams = {
        max_results: Math.max(minResults || 10, maxResults || 100),
        "user.fields": this.userFields,
        expansions: "author_id",
        [this.postFieldsParam]: "id,author_id",
        ...(params || {}),
      };
      if (paginationToken) {
        pageParams.pagination_token = paginationToken;
      }
      const res = await this._get(url, { params: pageParams });
      const extracted = usersFromPostList(res.data);
      posts.push(...extracted.posts);
      for (const user of extracted.users) {
        const key = String(user.id);
        if (seen.has(key)) continue;
        seen.add(key);
        allUsers.push(user);
      }
      paginationToken = res.data?.meta?.next_token || undefined;
      if (cap !== undefined && allUsers.length >= cap) {
        break;
      }
    } while (paginationToken);
    return { users: allUsers, posts, nextToken: paginationToken, incomplete: Boolean(paginationToken) };
  }

  async fetchRetweetedBy(postId) {
    assertXPostId(postId);
    const url = `${this.baseUrl}/tweets/${encodePathId(postId)}/retweeted_by`;
    const result = await this._paginateUsers(url, { maxResults: 100 });
    return { ...result, endpoint: "/2/tweets/:id/retweeted_by" };
  }

  async fetchLikingUsers(postId, { accessToken } = {}) {
    assertXPostId(postId);
    // Official Likes intro and auth mapping describe app-only access; OpenAPI 2.175
    // security for this path lists OAuth2UserToken / UserToken only (no BearerToken).
    // We send whichever token the caller provides and do not paginate past the
    // documented 100-user cap.
    const url = `${this.baseUrl}/tweets/${encodePathId(postId)}/liking_users`;
    const users = [];
    let paginationToken;
    let moreAvailable = false;
    do {
      const remaining = LIKING_USERS_DOCUMENTED_CAP - users.length;
      if (remaining <= 0) {
        moreAvailable = Boolean(paginationToken);
        break;
      }
      const params = {
        max_results: remaining,
        "user.fields": this.userFields,
      };
      if (paginationToken) {
        params.pagination_token = paginationToken;
      }
      const res = await this._get(url, { params, accessToken });
      const page = res.data?.data || [];
      users.push(...page);
      paginationToken = res.data?.meta?.next_token || undefined;
    } while (paginationToken && users.length < LIKING_USERS_DOCUMENTED_CAP);

    if (users.length >= LIKING_USERS_DOCUMENTED_CAP && paginationToken) {
      moreAvailable = true;
    }
    const capped = users.slice(0, LIKING_USERS_DOCUMENTED_CAP);
    const incomplete =
      moreAvailable || capped.length >= LIKING_USERS_DOCUMENTED_CAP;
    return {
      users: capped,
      incomplete,
      cap: LIKING_USERS_DOCUMENTED_CAP,
      capReached: capped.length >= LIKING_USERS_DOCUMENTED_CAP,
      endpoint: "/2/tweets/:id/liking_users",
    };
  }

  async fetchQuoteTweets(postId) {
    assertXPostId(postId);
    const url = `${this.baseUrl}/tweets/${encodePathId(postId)}/quote_tweets`;
    // OpenAPI: max_results minimum 10, maximum 100, default 10.
    const result = await this._paginatePostsAsUsers(url, { maxResults: 100, minResults: 10 });
    return { ...result, endpoint: "/2/tweets/:id/quote_tweets" };
  }

  async _searchReplies(postId, { archive, replyOperator, accessToken, maxResults } = {}) {
    assertXPostId(postId);
    const path = archive ? "/tweets/search/all" : "/tweets/search/recent";
    const url = `${this.baseUrl}${path}`;
    const operator = replyOperator || "in_reply_to_tweet_id";
    const query = `${operator}:${postId}`;
    const users = [];
    const posts = [];
    const seen = new Set();
    let paginationToken;
    const ceiling = archive ? Math.min(maxResults || 100, 500) : Math.min(maxResults || 100, 100);
    do {
      const params = {
        query,
        max_results: Math.max(10, ceiling),
        "user.fields": this.userFields,
        expansions: "author_id",
        [this.postFieldsParam]: "id,author_id,conversation_id,in_reply_to_user_id",
      };
      // Official search docs: at most one of pagination_token, next_token.
      if (paginationToken) {
        params.pagination_token = paginationToken;
      }
      const res = await this._get(url, { params, accessToken });
      const extracted = usersFromPostList(res.data);
      posts.push(...extracted.posts);
      for (const user of extracted.users) {
        const key = String(user.id);
        if (seen.has(key)) continue;
        seen.add(key);
        users.push(user);
      }
      paginationToken = res.data?.meta?.next_token || undefined;
    } while (paginationToken);
    return {
      users,
      posts,
      query,
      nextToken: paginationToken,
      window: archive ? "full_archive" : "7d",
      endpoint: archive ? "/2/tweets/search/all" : "/2/tweets/search/recent",
    };
  }

  async searchRepliesRecent(postId, options = {}) {
    return this._searchReplies(postId, { ...options, archive: false });
  }

  /**
   * Hook for GET /2/tweets/search/all, still published in OpenAPI 2.175 (full archive,
   * max_results 10–500). Search introduction pages have said pay-per-use and Enterprise
   * can use it; the v2 authentication mapping has said Academic Research access.
   * This is not the default reply path and is not a claim of availability or approval.
   */
  async searchRepliesAll(postId, options = {}) {
    return this._searchReplies(postId, { ...options, archive: true });
  }

  async fetchFollowers(userId) {
    const url = `${this.baseUrl}/users/${encodePathId(userId)}/followers`;
    const result = await this._paginateUsers(url, { maxResults: 1000 });
    return { ...result, endpoint: "/2/users/:id/followers" };
  }

  async fetchFollowing(userId) {
    const url = `${this.baseUrl}/users/${encodePathId(userId)}/following`;
    const result = await this._paginateUsers(url, { maxResults: 1000 });
    return { ...result, endpoint: "/2/users/:id/following" };
  }

  /**
   * User-context follow check via `user.fields=connection_status` on the target user.
   * Official meaning: relationship between the authenticated user and this user
   * (e.g. following, followed_by). Requires a user access token, not app-only Bearer.
   */
  async checkConnectionStatus(targetUserId, accessToken) {
    if (!accessToken) {
      throw new Error("checkConnectionStatus requires a user-context OAuth access token");
    }
    const url = `${this.baseUrl}/users/${encodePathId(targetUserId)}`;
    const res = await this._get(url, {
      accessToken,
      params: { "user.fields": "connection_status,username,name" },
    });
    const user = res.data?.data || {};
    const connectionStatus = user.connection_status || [];
    const list = Array.isArray(connectionStatus) ? connectionStatus : [connectionStatus];
    return {
      following: list.includes("following"),
      followedBy: list.includes("followed_by"),
      connectionStatus: list,
      user,
      reliable: true,
      endpoint: "/2/users/:id",
    };
  }

  /**
   * GET /2/users/me — user context only. OpenAPI security is OAuth2UserToken / UserToken;
   * the official quick start says app-only Bearer is not supported.
   */
  async getMe(accessToken, { userFields } = {}) {
    if (!accessToken) {
      throw new Error("GET /2/users/me requires a user-context OAuth access token, not an app-only Bearer");
    }
    const url = `${this.baseUrl}/users/me`;
    const res = await this._get(url, {
      accessToken,
      params: { "user.fields": userFields || this.userFields },
    });
    return res.data?.data;
  }

  /**
   * User-context likes fallback when liking_users is incomplete (documented 100-user cap).
   * OpenAPI security does not list BearerToken; pass the participant's user access token.
   */
  async userLikedTweet(userId, tweetId, accessToken) {
    if (!accessToken) {
      throw new Error("GET /2/users/:id/liked_tweets requires a user-context OAuth access token");
    }
    assertXPostId(tweetId);
    const url = `${this.baseUrl}/users/${encodePathId(userId)}/liked_tweets`;
    let paginationToken;
    do {
      const params = { max_results: 100 };
      if (paginationToken) params.pagination_token = paginationToken;
      const res = await this._get(url, { params, accessToken });
      const posts = res.data?.data || [];
      if (posts.some((post) => String(post.id) === String(tweetId))) {
        return { liked: true, endpoint: "/2/users/:id/liked_tweets" };
      }
      paginationToken = res.data?.meta?.next_token || undefined;
    } while (paginationToken);
    return { liked: false, endpoint: "/2/users/:id/liked_tweets" };
  }

  /**
   * Unified read used by the lottery snapshot path. Returns a user array for compatibility.
   * Quotes go to quote_tweets (not quoted_by). Replies go to search/recent (7-day window).
   */
  async fetchInteractions(postId, interactionType = "retweeted_by") {
    assertXPostId(postId);
    const official = resolveInteraction(interactionType);
    let result;
    if (official === "retweeted_by") result = await this.fetchRetweetedBy(postId);
    else if (official === "liking_users") result = await this.fetchLikingUsers(postId);
    else if (official === "quote_tweets") result = await this.fetchQuoteTweets(postId);
    else if (official === "replies" || official === "replied" || official === "search/recent") {
      result = await this.searchRepliesRecent(postId);
    } else {
      result = await this.searchRepliesAll(postId);
    }
    const users = result.users || [];
    const capReached = Boolean(result.capReached);
    const incomplete = Boolean(result.incomplete) || capReached;
    return { ...result, users, incomplete, capReached };
  }
}

/**
 * Official OAuth 2.0 Authorization Code with PKCE scaffold.
 * Does not complete a live login unless the caller supplies credentials and invokes it.
 * Token values are never logged.
 */
class XOAuth2PkceClient {
  constructor({
    clientId,
    clientSecret,
    redirectUri,
    http,
    authorizeUrl,
    tokenUrl,
    apiBaseUrl,
    scopes,
    liveUserClient,
  } = {}) {
    this.clientId = clientId;
    hideSecret(this, "clientSecret", clientSecret || null);
    this.redirectUri = redirectUri;
    this.http = http || axios;
    this.authorizeUrl = authorizeUrl || OAUTH_AUTHORIZE_URL;
    this.tokenUrl = tokenUrl || OAUTH_TOKEN_URL;
    this.apiBaseUrl = (apiBaseUrl || DEFAULT_API_BASE).replace(/\/$/, "");
    this.scopes = scopes || DEFAULT_OAUTH_SCOPES;
    this.liveUserClient = liveUserClient || null;
  }

  createLoginSession({ state, redirectUri } = {}) {
    if (!this.clientId || !(redirectUri || this.redirectUri)) {
      throw new Error(
        "X OAuth 2.0 PKCE is not configured. Set X_OAUTH_CLIENT_ID and X_OAUTH_REDIRECT_URI; a live login cannot be completed without credentials."
      );
    }
    const pkce = generatePkcePair();
    const oauthState = state || generateOAuthState();
    const authUrl = buildAuthorizationUrl({
      clientId: this.clientId,
      redirectUri: redirectUri || this.redirectUri,
      state: oauthState,
      scopes: this.scopes,
      codeChallenge: pkce.codeChallenge,
      authorizeUrl: this.authorizeUrl,
    });
    return {
      authUrl,
      state: oauthState,
      codeVerifier: pkce.codeVerifier,
      codeChallenge: pkce.codeChallenge,
      codeChallengeMethod: "S256",
      redirectUri: redirectUri || this.redirectUri,
    };
  }

  async exchangeAuthorizationCode({ code, codeVerifier, redirectUri, state }) {
    if (!code) throw new Error("authorization code is required");
    if (!codeVerifier) throw new Error("PKCE code_verifier is required");
    if (state !== undefined && state !== null && typeof state !== "string") {
      throw new Error("OAuth state must be a string when provided");
    }
    // Callers compare `state` to the server session. The token endpoint does not use it.
    assertReadOnlyRequest("POST", this.tokenUrl);
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri || this.redirectUri,
      code_verifier: codeVerifier,
      client_id: this.clientId,
    });
    const headers = { "Content-Type": "application/x-www-form-urlencoded" };
    if (this.clientSecret) {
      const basic = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString("base64");
      headers.Authorization = `Basic ${basic}`;
    }
    const res = await this.http.request({
      method: "POST",
      url: this.tokenUrl,
      data: body.toString(),
      headers,
    });
    if (!res || !res.data || !res.data.access_token) {
      throw new Error("OAuth token endpoint did not return an access_token");
    }
    return res.data;
  }

  async getMe(accessToken) {
    if (!accessToken) {
      throw new Error("GET /2/users/me requires a user-context OAuth access token");
    }
    if (this.liveUserClient) {
      return this.liveUserClient.getMe(accessToken);
    }
    const url = `${this.apiBaseUrl}/users/me`;
    assertReadOnlyRequest("GET", url);
    const res = await this.http.request({
      method: "GET",
      url,
      headers: { Authorization: `Bearer ${accessToken}` },
      params: { "user.fields": DEFAULT_USER_FIELDS },
    });
    return res.data?.data;
  }
}

function createXClient({
  mode,
  bearerToken,
  mockInteractions,
  baseUrl,
  http,
  sleep,
  maxRetryWaitMs,
  userFields,
  nodeEnv,
} = {}) {
  const envName = nodeEnv !== undefined ? nodeEnv : process.env.NODE_ENV;
  if (mode === "live") {
    if (!bearerToken) {
      throw new Error("X_CLIENT_MODE=live requires X_BEARER_TOKEN; defaulting to live without a token is not allowed");
    }
    return new LiveXApiClient({ bearerToken, baseUrl, http, sleep, maxRetryWaitMs, userFields });
  }
  if (mode === "mock") {
    if (envName === "production") {
      throw new Error("X_CLIENT_MODE=mock is refused when NODE_ENV=production");
    }
    return new MockXApiClient(mockInteractions || {});
  }
  throw new Error(
    "X_CLIENT_MODE is unset. Refusing to fall back to MockXApiClient. Set X_CLIENT_MODE=mock for local tests or X_CLIENT_MODE=live with X_BEARER_TOKEN."
  );
}

function createOAuthClient(options = {}) {
  return new XOAuth2PkceClient(options);
}

module.exports = {
  DEFAULT_API_ORIGIN,
  DEFAULT_API_BASE,
  OAUTH_AUTHORIZE_URL,
  OAUTH_AUTHORIZE_URL_OPENAPI,
  OAUTH_TOKEN_URL,
  DEFAULT_OAUTH_SCOPES,
  INTERACTION_PATHS,
  LIKING_USERS_DOCUMENTED_CAP,
  PREMIUM_SUBSCRIPTION_TYPES,
  DEFAULT_USER_FIELDS,
  assessPremiumStatus,
  isBlueVerified,
  assertXPostId,
  encodePathId,
  generatePkcePair,
  generateOAuthState,
  buildAuthorizationUrl,
  parseRetryAfterMs,
  RateLimitError,
  XApiError,
  resolveInteraction,
  MockXApiClient,
  LiveXApiClient,
  XOAuth2PkceClient,
  createXClient,
  createOAuthClient,
};
