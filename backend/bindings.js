const fs = require("fs");
const { ethers } = require("ethers");
const { readJsonFile, writeJsonAtomic } = require("./persist");
const {
  XOAuth2PkceClient,
  assessPremiumStatus,
  generatePkcePair,
  buildAuthorizationUrl,
} = require("./xClient");

const BIND_HEADER = "XLottery wallet bind v1";

function normalizeAddress(address) {
  return ethers.getAddress(address);
}

function mockAuthenticatedXUser(xUserId, extra = {}) {
  return {
    id: String(xUserId),
    username: extra.username || `user_${xUserId}`,
    name: extra.name || extra.username || `user_${xUserId}`,
    subscription_type: extra.subscription_type || extra.subscriptionType || "None",
    verified: extra.verified,
    verified_type: extra.verified_type,
  };
}

function requireAuthenticatedXUser(authenticatedUser) {
  if (!authenticatedUser || authenticatedUser.id === undefined || authenticatedUser.id === null || String(authenticatedUser.id) === "") {
    throw new Error(
      "X account ownership must be proven with OAuth 2.0 PKCE and GET /2/users/me; a client-supplied xUserId is not sufficient"
    );
  }
  return {
    id: String(authenticatedUser.id),
    username: authenticatedUser.username,
    name: authenticatedUser.name,
    subscription_type: authenticatedUser.subscription_type || authenticatedUser.subscriptionType || null,
    verified: authenticatedUser.verified,
    verified_type: authenticatedUser.verified_type || authenticatedUser.verifiedType,
  };
}

/**
 * Canonical message a user signs to bind an X user id to an Ethereum address.
 * The xUserId must already have been read from GET /2/users/me (or a test stand-in
 * of that user-context response). It is not proof of ownership by itself.
 */
function buildBindMessage({ xUserId, address, nonce, chainId, expiresAt }) {
  if (!xUserId && xUserId !== 0) {
    throw new Error("xUserId is required");
  }
  const checksum = normalizeAddress(address);
  if (!nonce || typeof nonce !== "string") {
    throw new Error("nonce is required");
  }
  if (chainId === undefined || chainId === null || chainId === "") {
    throw new Error("chainId is required");
  }
  if (!Number.isFinite(Number(expiresAt))) {
    throw new Error("expiresAt is required");
  }
  return [
    BIND_HEADER,
    `xUserId: ${String(xUserId)}`,
    `address: ${checksum}`,
    `nonce: ${nonce}`,
    `chainId: ${String(chainId)}`,
    `expiresAt: ${String(expiresAt)}`,
  ].join("\n");
}

function parseBindMessage(message) {
  if (typeof message !== "string" || message.includes("\r")) {
    throw new Error("Invalid bind message");
  }
  const lines = message.split("\n");
  const expected = ["xUserId", "address", "nonce", "chainId", "expiresAt"];
  if (lines.length !== expected.length + 1 || lines[0] !== BIND_HEADER) {
    throw new Error("Unexpected bind message lines");
  }
  const fields = {};
  for (let i = 0; i < expected.length; i += 1) {
    const key = expected[i];
    const prefix = `${key}: `;
    const line = lines[i + 1];
    if (!line.startsWith(prefix) || Object.prototype.hasOwnProperty.call(fields, key)) {
      throw new Error("Duplicate or malformed bind message field");
    }
    const value = line.slice(prefix.length);
    if (!value || value !== value.trim()) {
      throw new Error("Duplicate or malformed bind message field");
    }
    fields[key] = value;
  }
  let address;
  try {
    address = normalizeAddress(fields.address);
  } catch {
    throw new Error("Bind message address is invalid");
  }
  if (!/^\d+$/.test(fields.chainId)) {
    throw new Error("Bind message chainId must be an integer");
  }
  if (!/^\d+$/.test(fields.expiresAt)) {
    throw new Error("Bind message expiresAt must be a unix timestamp");
  }
  const expiresAt = Number(fields.expiresAt);
  if (!Number.isSafeInteger(expiresAt)) {
    throw new Error("Bind message expiresAt must be a unix timestamp");
  }
  return {
    xUserId: fields.xUserId,
    address,
    nonce: fields.nonce,
    chainId: fields.chainId,
    expiresAt,
  };
}

function verifyBindSignature(message, signature, { expectedChainId, now } = {}) {
  const parsed = parseBindMessage(message);
  const recovered = normalizeAddress(ethers.verifyMessage(message, signature));
  if (recovered !== parsed.address) {
    throw new Error("Signature does not match the address in the message");
  }
  if (expectedChainId !== undefined && String(parsed.chainId) !== String(expectedChainId)) {
    throw new Error("Bind message chainId mismatch");
  }
  const clock = now !== undefined ? Number(now) : Math.floor(Date.now() / 1000);
  if (!Number.isFinite(clock)) throw new Error("now is invalid");
  if (parsed.expiresAt < clock) {
    throw new Error("Bind message expired");
  }
  return { ...parsed, recovered };
}

class MemoryBindingStore {
  constructor() {
    this.byXUser = new Map();
    this.byAddress = new Map();
    this.usedNonces = new Set();
  }

  getByXUser(xUserId) {
    return this.byXUser.get(String(xUserId)) || null;
  }

  getByAddress(address) {
    return this.byAddress.get(normalizeAddress(address)) || null;
  }

  hasNonce(nonce) {
    return this.usedNonces.has(nonce);
  }

  save(record) {
    const xUserId = String(record.xUserId);
    const address = normalizeAddress(record.address);
    const previousByUser = this.byXUser.get(xUserId);
    if (previousByUser && previousByUser.address !== address) {
      this.byAddress.delete(previousByUser.address);
    }
    const previousByAddr = this.byAddress.get(address);
    if (previousByAddr && previousByAddr.xUserId !== xUserId) {
      this.byXUser.delete(previousByAddr.xUserId);
    }
    this.usedNonces.add(record.nonce);
    const stored = { ...record, xUserId, address };
    this.byXUser.set(xUserId, stored);
    this.byAddress.set(address, stored);
    return stored;
  }
}

class FileBindingStore extends MemoryBindingStore {
  constructor(filePath) {
    super();
    this.filePath = filePath;
    this._load();
  }

  _load() {
    if (!fs.existsSync(this.filePath)) {
      return;
    }
    const raw = readJsonFile(this.filePath, "binding store");
    const usedNonces = raw.usedNonces || [];
    if (!Array.isArray(usedNonces)) {
      throw new Error("Binding store usedNonces must be a list");
    }
    for (const nonce of usedNonces) {
      this.usedNonces.add(nonce);
    }
    for (const record of Object.values(raw.bindings || {})) {
      const stored = {
        ...record,
        xUserId: String(record.xUserId),
        address: normalizeAddress(record.address),
      };
      this.byXUser.set(stored.xUserId, stored);
      this.byAddress.set(stored.address, stored);
    }
  }

  _persist() {
    const bindings = {};
    for (const [xUserId, record] of this.byXUser.entries()) {
      bindings[xUserId] = record;
    }
    writeJsonAtomic(this.filePath, { bindings, usedNonces: [...this.usedNonces] });
  }

  save(record) {
    const stored = super.save(record);
    this._persist();
    return stored;
  }
}

class OAuthSessionStore {
  constructor() {
    this.sessions = new Map();
  }

  put(record) {
    const now = Date.now();
    for (const [state, existing] of this.sessions) {
      if (now > existing.expiresAt) this.sessions.delete(state);
    }
    this.sessions.set(record.state, record);
  }

  consume(state) {
    const record = this.sessions.get(state);
    if (!record) throw new Error("OAuth state was not issued by this server");
    this.sessions.delete(state);
    if (Date.now() > record.expiresAt) throw new Error("OAuth state expired");
    return record;
  }
}

class BindingService {
  constructor(store, options = {}) {
    this.store = store || new MemoryBindingStore();
    this.chainId = options.chainId !== undefined ? Number(options.chainId) : 31337;
    this.ttlSeconds = options.ttlSeconds !== undefined ? Number(options.ttlSeconds) : 24 * 60 * 60;
    this.nonceTtlSeconds = options.nonceTtlSeconds !== undefined ? Number(options.nonceTtlSeconds) : 10 * 60;
    this.oauthClient = options.oauthClient || null;
    this.allowTrustedUserFixture = options.allowTrustedUserFixture === true;
    this.oauthSessions = options.oauthSessions || new OAuthSessionStore();
    this.pendingNonces = new Map();
    this.verifiedLogins = new Map();
    this.premiumTtlSeconds = options.premiumTtlSeconds !== undefined ? Number(options.premiumTtlSeconds) : 24 * 60 * 60;
  }

  _issueNonce(nowSeconds) {
    for (const [nonce, expiry] of this.pendingNonces) {
      if (Number(expiry) < nowSeconds) this.pendingNonces.delete(nonce);
    }
    const nonce = ethers.hexlify(ethers.randomBytes(16));
    const expiresAt = nowSeconds + this.nonceTtlSeconds;
    this.pendingNonces.set(nonce, expiresAt);
    return { nonce, expiresAt };
  }

  _consumeNonce(nonce, nowSeconds) {
    const expiry = this.pendingNonces.get(nonce);
    if (expiry === undefined) throw new Error("Unknown nonce");
    this.pendingNonces.delete(nonce);
    if (Number(expiry) < nowSeconds) throw new Error("Nonce expired");
  }

  /**
   * Start official OAuth 2.0 PKCE. Requires X_OAUTH_CLIENT_ID and redirect URI.
   * Live authorization cannot be completed without those credentials.
   */
  beginXLogin(options = {}) {
    if (!this.oauthClient) {
      throw new Error(
        "X OAuth 2.0 PKCE client is not configured. Ownership proof requires Sign in with X and GET /2/users/me."
      );
    }
    const session = this.oauthClient.createLoginSession(options);
    this.oauthSessions.put({
      state: session.state,
      codeVerifier: session.codeVerifier,
      redirectUri: session.redirectUri,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });
    return { authUrl: session.authUrl, state: session.state };
  }

  async completeXLogin({ code, state, redirectUri }) {
    if (!this.oauthClient) {
      throw new Error("X OAuth 2.0 PKCE client is not configured");
    }
    const session = this.oauthSessions.consume(state);
    if (redirectUri && redirectUri !== session.redirectUri) {
      throw new Error("OAuth redirectUri does not match the server session");
    }
    const tokenSet = await this.oauthClient.exchangeAuthorizationCode({
      code,
      codeVerifier: session.codeVerifier,
      redirectUri: session.redirectUri,
      state,
    });
    const authenticatedUser = await this.oauthClient.getMe(tokenSet.access_token);
    this._rememberLogin(state, {
      user: authenticatedUser,
      accessToken: tokenSet.access_token,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });
    return { tokenSet, authenticatedUser, sessionId: state };
  }

  /**
   * Build a bind message. xUserId must come from an authenticated GET /2/users/me
   * result (or a test fixture of that response). Passing only a client-supplied
   * xUserId is rejected.
   */
  _rememberLogin(state, value) {
    const now = Date.now();
    for (const [key, saved] of this.verifiedLogins) {
      if (!saved || saved.expiresAt < now) this.verifiedLogins.delete(key);
    }
    this.verifiedLogins.set(state, value);
  }

  _userFromTrustedInput({ sessionId, authenticatedUser }) {
    if (sessionId) {
      const saved = this.verifiedLogins.get(sessionId);
      if (!saved || saved.expiresAt < Date.now()) {
        throw new Error("OAuth session expired");
      }
      return requireAuthenticatedXUser(saved.user);
    }
    if (this.allowTrustedUserFixture && authenticatedUser) {
      return requireAuthenticatedXUser(authenticatedUser);
    }
    throw new Error(
      "Refusing caller-supplied authenticatedUser. Complete OAuth on the server and pass the session or user access token."
    );
  }

  createMessage({ xUserId, address, nonce, expiresAt, now, authenticatedUser, sessionId } = {}) {
    if (nonce !== undefined && nonce !== null) {
      throw new Error("Client-supplied nonce is not accepted");
    }
    const me = this._userFromTrustedInput({ sessionId, authenticatedUser });
    if (xUserId !== undefined && xUserId !== null && String(xUserId) !== me.id) {
      throw new Error("xUserId does not match the authenticated X user from GET /2/users/me");
    }
    const clock = now !== undefined ? Number(now) : Math.floor(Date.now() / 1000);
    if (!Number.isFinite(clock)) throw new Error("now is invalid");
    const issued = this._issueNonce(clock);
    const maxExpiry = clock + this.ttlSeconds;
    const expiry = expiresAt !== undefined ? Number(expiresAt) : maxExpiry;
    if (!Number.isFinite(expiry)) throw new Error("expiresAt is invalid");
    if (expiry > maxExpiry) {
      throw new Error("expiresAt exceeds the binding message lifetime");
    }
    const message = buildBindMessage({
      xUserId: me.id,
      address,
      nonce: issued.nonce,
      chainId: this.chainId,
      expiresAt: expiry,
    });
    return { message, nonce: issued.nonce, expiresAt: expiry, chainId: this.chainId, xUserId: me.id };
  }

  async bind({ message, signature, now, authenticatedUser, accessToken, sessionId }) {
    const clock = now !== undefined ? Number(now) : Math.floor(Date.now() / 1000);
    const verified = verifyBindSignature(message, signature, {
      expectedChainId: this.chainId,
      now: clock,
    });
    if (this.store.hasNonce(verified.nonce)) {
      throw new Error("Bind nonce already used");
    }
    this._consumeNonce(verified.nonce, clock);
    let me;
    if (accessToken) {
      if (!this.oauthClient) throw new Error("X OAuth 2.0 PKCE client is not configured");
      me = requireAuthenticatedXUser(await this.oauthClient.getMe(accessToken));
    } else {
      me = this._userFromTrustedInput({ sessionId, authenticatedUser });
    }
    if (me.id !== String(verified.xUserId)) {
      throw new Error("Bind message xUserId does not match the authenticated X user from GET /2/users/me");
    }
    const premium = assessPremiumStatus(me, { authenticatedUserId: me.id, source: "users_me" });
    return this.store.save({
      xUserId: verified.xUserId,
      address: verified.address,
      nonce: verified.nonce,
      boundAt: new Date().toISOString(),
      username: me.username || null,
      subscriptionType: premium.subscriptionType,
      subscriptionSource: "users_me",
      premiumReliable: premium.reliable,
      isPremium: premium.isPremium,
      subscriptionCheckedAt: clock,
      verified: me.verified,
      verifiedType: me.verified_type,
    });
  }

  async refreshPremium(xUserId, accessToken) {
    if (!this.oauthClient) throw new Error("X OAuth 2.0 PKCE client is not configured");
    if (!accessToken) throw new Error("User access token is required to refresh Premium status");
    const me = requireAuthenticatedXUser(await this.oauthClient.getMe(accessToken));
    if (me.id !== String(xUserId)) {
      throw new Error("Token subject does not match the bound X user");
    }
    const existing = this.store.getByXUser(xUserId);
    if (!existing) throw new Error("No binding to refresh");
    const premium = assessPremiumStatus(me, { authenticatedUserId: me.id, source: "users_me" });
    return this.store.save({
      ...existing,
      username: me.username || existing.username,
      subscriptionType: premium.subscriptionType,
      subscriptionSource: "users_me",
      premiumReliable: premium.reliable,
      isPremium: premium.isPremium,
      subscriptionCheckedAt: Math.floor(Date.now() / 1000),
      verified: me.verified,
      verifiedType: me.verified_type,
    });
  }

  async bindWithUserAccessToken({ message, signature, accessToken, now }) {
    if (!this.oauthClient) {
      throw new Error("X OAuth 2.0 PKCE client is not configured");
    }
    if (!accessToken) {
      throw new Error("User access token is required for GET /2/users/me");
    }
    return this.bind({ message, signature, now, accessToken });
  }

  getBindingForXUser(xUserId) {
    return this.store.getByXUser(xUserId);
  }

  getAddressForXUser(xUserId) {
    const record = this.store.getByXUser(xUserId);
    return record ? record.address : null;
  }

  getXUserForAddress(address) {
    const record = this.store.getByAddress(address);
    return record ? record.xUserId : null;
  }
}

function createOAuthBindingService(store, options = {}) {
  const oauthClient =
    options.oauthClient ||
    new XOAuth2PkceClient({
      clientId: options.clientId,
      clientSecret: options.clientSecret,
      redirectUri: options.redirectUri,
      http: options.http,
    });
  return new BindingService(store, { ...options, oauthClient });
}

module.exports = {
  BIND_HEADER,
  buildBindMessage,
  parseBindMessage,
  verifyBindSignature,
  mockAuthenticatedXUser,
  MemoryBindingStore,
  FileBindingStore,
  OAuthSessionStore,
  BindingService,
  createOAuthBindingService,
  generatePkcePair,
  buildAuthorizationUrl,
};
