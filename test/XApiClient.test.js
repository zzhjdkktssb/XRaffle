const { expect } = require("chai");
const {
  LiveXApiClient,
  MockXApiClient,
  XOAuth2PkceClient,
  createXClient,
  assessPremiumStatus,
  isBlueVerified,
  generatePkcePair,
  buildAuthorizationUrl,
  parseRetryAfterMs,
  RateLimitError,
  XApiError,
  DEFAULT_API_BASE,
  DEFAULT_API_ORIGIN,
  OAUTH_AUTHORIZE_URL,
  OAUTH_AUTHORIZE_URL_OPENAPI,
  OAUTH_TOKEN_URL,
  LIKING_USERS_DOCUMENTED_CAP,
  INTERACTION_PATHS,
} = require("../backend/xClient");

const WRITE_URL_RE = /\/2\/users\/[^/]+\/(likes|retweets|following)(?:\/|$)/i;

function stubHttp(handler) {
  const calls = [];
  return {
    calls,
    async request(config) {
      const call = {
        method: String(config.method || "GET").toUpperCase(),
        url: config.url,
        params: config.params || null,
        headers: config.headers || {},
        data: config.data,
      };
      calls.push(call);
      return handler(call, config);
    },
  };
}

describe("Official X API v2 read client", function () {
  it("fails closed when mode is unset and allows an explicit mock outside production", function () {
    expect(() => createXClient()).to.throw("X_CLIENT_MODE is unset");
    expect(() => createXClient({ mode: "mock", nodeEnv: "production" })).to.throw("refused when NODE_ENV=production");
    const client = createXClient({ mode: "mock", nodeEnv: "test" });
    expect(client).to.be.instanceOf(MockXApiClient);
    expect(() => createXClient({ mode: "live" })).to.throw("requires X_BEARER_TOKEN");
    expect(() => new LiveXApiClient({})).to.throw("requires a bearer token");
    const live = new LiveXApiClient({ bearerToken: "test-token" });
    expect(live.baseUrl).to.equal(DEFAULT_API_BASE);
    expect(DEFAULT_API_BASE).to.equal("https://api.x.com/2");
    expect(DEFAULT_API_ORIGIN).to.equal("https://api.x.com");
  });

  it("uses official quote_tweets rather than a nonexistent quoted_by path", async function () {
    const http = stubHttp(async ({ url, params }) => {
      expect(url).to.equal("https://api.x.com/2/tweets/555/quote_tweets");
      expect(url).to.not.include("quoted_by");
      expect(params.max_results).to.equal(100);
      expect(params.expansions).to.equal("author_id");
      return {
        data: {
          data: [
            { id: "q1", author_id: "10" },
            { id: "q2", author_id: "11" },
          ],
          includes: {
            users: [
              { id: "10", username: "ann" },
              { id: "11", username: "ben" },
            ],
          },
          meta: {},
        },
      };
    });
    const client = new LiveXApiClient({ bearerToken: "test-token", http });
    const quoted = await client.fetchInteractions("555", "quoted");
    const quotes = await client.fetchInteractions("555", "quotes");
    expect(INTERACTION_PATHS.quoted).to.equal("quote_tweets");
    expect(INTERACTION_PATHS.quotes).to.equal("quote_tweets");
    expect(quoted.users.map((u) => u.id)).to.deep.equal(["10", "11"]);
    expect(quotes.users.map((u) => u.username)).to.deep.equal(["ann", "ben"]);
    expect(http.calls.every((c) => c.url.endsWith("/tweets/555/quote_tweets"))).to.equal(true);
    expect(http.calls.some((c) => c.url.includes("quoted_by"))).to.equal(false);
  });

  it("reads retweets, likes (with the documented 100-user cap), replies, and follows on official paths", async function () {
    const http = stubHttp(async ({ url, params }) => {
      if (url.endsWith("/tweets/99/retweeted_by")) {
        return { data: { data: [{ id: "1", username: "a" }], meta: {} } };
      }
      if (url.endsWith("/tweets/99/liking_users")) {
        const page = Array.from({ length: 100 }, (_, i) => ({ id: String(i + 1) }));
        return { data: { data: page, meta: { next_token: "should-not-be-followed" } } };
      }
      if (url.includes("/tweets/search/recent")) {
        expect(params.query).to.equal("in_reply_to_tweet_id:99");
        expect(params.max_results).to.be.at.least(10);
        expect(params.max_results).to.be.at.most(100);
        return {
          data: {
            data: [{ id: "r1", author_id: "7" }],
            includes: { users: [{ id: "7", username: "replier" }] },
            meta: {},
          },
        };
      }
      if (url.includes("/tweets/search/all")) {
        expect(params.query).to.equal("in_reply_to_tweet_id:99");
        return {
          data: {
            data: [{ id: "r-old", author_id: "8" }],
            includes: { users: [{ id: "8", username: "oldreplier" }] },
            meta: {},
          },
        };
      }
      if (url.endsWith("/users/42/followers")) {
        expect(params.max_results).to.equal(1000);
        return { data: { data: [{ id: "9", username: "fan" }], meta: {} } };
      }
      if (url.endsWith("/users/42/following")) {
        return { data: { data: [{ id: "10", username: "friend" }], meta: {} } };
      }
      if (url.endsWith("/users/42") && !url.includes("/followers") && !url.includes("/following")) {
        return { data: { data: { id: "42", connection_status: ["following"] } } };
      }
      throw new Error(`unexpected url ${url}`);
    });

    const client = new LiveXApiClient({ bearerToken: "test-token", http });
    expect((await client.fetchInteractions("99", "retweeted_by")).users.map((u) => u.id)).to.deep.equal(["1"]);

    const likes = await client.fetchLikingUsers("99");
    expect(likes.users).to.have.length(LIKING_USERS_DOCUMENTED_CAP);
    expect(likes.cap).to.equal(100);
    expect(likes.incomplete).to.equal(true);
    expect(likes.capReached).to.equal(true);
    expect(http.calls.filter((c) => c.url.endsWith("/liking_users"))).to.have.length(1);

    const replies = await client.searchRepliesRecent("99");
    expect(replies.window).to.equal("7d");
    expect(replies.endpoint).to.equal("/2/tweets/search/recent");
    expect(replies.users[0].username).to.equal("replier");

    const archive = await client.searchRepliesAll("99");
    expect(archive.endpoint).to.equal("/2/tweets/search/all");
    expect(archive.window).to.equal("full_archive");
    expect(archive.users[0].id).to.equal("8");

    const followers = await client.fetchFollowers("42");
    expect(followers.users[0].username).to.equal("fan");
    const following = await client.fetchFollowing("42");
    expect(following.users[0].username).to.equal("friend");

    const connection = await client.checkConnectionStatus("42", "user-access-token");
    expect(connection.following).to.equal(true);
    expect(connection.reliable).to.equal(true);
    const meCall = http.calls.find((c) => c.url.endsWith("/users/42") && !c.url.includes("follow"));
    expect(meCall.headers.Authorization).to.equal("Bearer user-access-token");
  });

  it("honors Retry-After / rate-limit headers on HTTP 429 and does not tight-loop", async function () {
    const slept = [];
    let hits = 0;
    const http = stubHttp(async ({ url }) => {
      hits += 1;
      if (hits === 1) {
        const err = new Error("rate limited");
        err.response = {
          status: 429,
          headers: { "Retry-After": "2", "x-rate-limit-remaining": "0", "x-rate-limit-reset": "1700000000" },
        };
        throw err;
      }
      return { data: { data: [{ id: "1" }], meta: {} } };
    });
    const client = new LiveXApiClient({
      bearerToken: "test-token",
      http,
      maxRetryWaitMs: 5_000,
      sleep: async (ms) => {
        slept.push(ms);
      },
    });
    const users = await client.fetchInteractions("1", "retweeted_by");
    expect(users.users).to.deep.equal([{ id: "1" }]);
    expect(slept).to.deep.equal([2000]);
    expect(hits).to.equal(2);

    const noHeader = stubHttp(async () => {
      const err = new Error("rate limited");
      err.response = { status: 429, headers: {} };
      throw err;
    });
    const tight = new LiveXApiClient({
      bearerToken: "test-token",
      http: noHeader,
      sleep: async () => {
        throw new Error("should not sleep when no Retry-After is present");
      },
    });
    let thrown;
    try {
      await tight.fetchInteractions("1", "retweeted_by");
    } catch (err) {
      thrown = err;
    }
    expect(thrown).to.be.instanceOf(RateLimitError);
    expect(thrown.retryAfterMs).to.equal(null);
    expect(noHeader.calls).to.have.length(1);

    const far = stubHttp(async () => {
      const err = new Error("rate limited");
      err.response = { status: 429, headers: { "retry-after": "120" } };
      throw err;
    });
    const limited = new LiveXApiClient({
      bearerToken: "test-token",
      http: far,
      maxRetryWaitMs: 1_000,
      sleep: async () => {
        throw new Error("should not sleep longer than maxRetryWaitMs");
      },
    });
    try {
      await limited.fetchInteractions("1", "retweeted_by");
      expect.fail("expected RateLimitError");
    } catch (err) {
      expect(err).to.be.instanceOf(RateLimitError);
      expect(err.retryAfterMs).to.equal(120_000);
    }
    expect(far.calls).to.have.length(1);
    expect(parseRetryAfterMs({ "retry-after": "3" })).to.equal(3000);
  });

  it("never calls official write or automation endpoints", async function () {
    const http = stubHttp(async ({ method, url }) => {
      // GET /2/users/:id/following and /followers are official reads.
      // Only POST/DELETE on likes, retweets, or following are write/automation.
      if (method !== "GET" && WRITE_URL_RE.test(url)) {
        throw new Error(`write endpoint called: ${method} ${url}`);
      }
      if (url.includes("quote_tweets")) {
        return { data: { data: [], includes: { users: [] }, meta: {} } };
      }
      if (url.includes("search/")) {
        return { data: { data: [], includes: { users: [] }, meta: {} } };
      }
      return { data: { data: [], meta: {} } };
    });
    const client = new LiveXApiClient({ bearerToken: "test-token", http });
    await client.fetchInteractions("1", "retweeted_by");
    await client.fetchInteractions("1", "liking_users");
    await client.fetchInteractions("1", "quotes");
    await client.fetchInteractions("1", "replies");
    await client.fetchFollowers("2");
    await client.fetchFollowing("2");
    expect(http.calls).to.have.length.greaterThan(0);
    expect(http.calls.every((c) => c.method === "GET")).to.equal(true);
    // Official GET /2/users/:id/following is a read. Writes are POST/DELETE only.
    expect(http.calls.some((c) => c.method !== "GET" && WRITE_URL_RE.test(c.url))).to.equal(false);
    expect(http.calls.some((c) => /\/likes$/.test(c.url) || c.url.includes("/retweets"))).to.equal(false);

    try {
      await client._request("POST", "https://api.x.com/2/users/1/likes");
      expect.fail("should refuse like write");
    } catch (err) {
      expect(err).to.be.instanceOf(XApiError);
      expect(err.message).to.match(/write\/automation endpoint/);
    }
    try {
      await client._request("POST", "https://api.x.com/2/users/1/following");
      expect.fail("should refuse follow write");
    } catch (err) {
      expect(err.message).to.match(/write\/automation endpoint/);
    }
    try {
      await client._request("POST", "https://api.x.com/2/users/1/retweets");
      expect.fail("should refuse repost write");
    } catch (err) {
      expect(err.message).to.match(/write\/automation endpoint/);
    }
    expect(http.calls.some((c) => WRITE_URL_RE.test(c.url) && c.method !== "GET")).to.equal(false);
  });
});

describe("OAuth 2.0 PKCE scaffold", function () {
  it("builds the official authorize URL and can exchange a code plus GET /2/users/me against a stub", async function () {
    expect(OAUTH_AUTHORIZE_URL).to.equal("https://x.com/i/oauth2/authorize");
    expect(OAUTH_AUTHORIZE_URL_OPENAPI).to.equal("https://api.x.com/2/oauth2/authorize");
    expect(OAUTH_TOKEN_URL).to.equal("https://api.x.com/2/oauth2/token");

    const pkce = generatePkcePair();
    expect(pkce.codeChallengeMethod).to.equal("S256");
    expect(pkce.codeVerifier).to.be.a("string");
    expect(pkce.codeChallenge).to.be.a("string");

    const authUrl = buildAuthorizationUrl({
      clientId: "client-id",
      redirectUri: "https://example.com/callback",
      state: "state-1",
      codeChallenge: pkce.codeChallenge,
    });
    expect(authUrl.startsWith("https://x.com/i/oauth2/authorize?")).to.equal(true);
    expect(authUrl).to.include("code_challenge_method=S256");
    expect(authUrl).to.include("tweet.read");
    expect(authUrl).to.not.include("like.write");
    expect(() =>
      buildAuthorizationUrl({
        clientId: "client-id",
        redirectUri: "https://example.com/callback",
        state: "s",
        codeChallenge: "abc",
        scopes: ["tweet.read", "like.write"],
      })
    ).to.throw("write scope");

    const http = stubHttp(async ({ method, url }) => {
      if (method === "POST" && url === OAUTH_TOKEN_URL) {
        return { data: { access_token: "user-token", refresh_token: "refresh", token_type: "bearer", expires_in: 7200 } };
      }
      if (method === "GET" && url === "https://api.x.com/2/users/me") {
        return {
          data: {
            data: { id: "42", username: "alice", subscription_type: "Premium", verified: true, verified_type: "blue" },
          },
        };
      }
      throw new Error(`unexpected ${method} ${url}`);
    });
    const oauth = new XOAuth2PkceClient({
      clientId: "client-id",
      redirectUri: "https://example.com/callback",
      http,
    });
    const session = oauth.createLoginSession({ state: "state-1" });
    expect(session.authUrl).to.include("https://x.com/i/oauth2/authorize");
    const tokens = await oauth.exchangeAuthorizationCode({
      code: "auth-code",
      codeVerifier: session.codeVerifier,
    });
    expect(tokens.access_token).to.equal("user-token");
    const me = await oauth.getMe(tokens.access_token);
    expect(me.id).to.equal("42");
    expect(me.subscription_type).to.equal("Premium");
    const premium = assessPremiumStatus(me, { authenticatedUserId: me.id, source: "users_me" });
    expect(premium.reliable).to.equal(true);
    expect(premium.isPremium).to.equal(true);
    expect(isBlueVerified(me, { authenticatedUserId: me.id })).to.equal(true);
  });
});
