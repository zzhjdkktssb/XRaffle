const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");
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
  if (typeof message !== "string") {
    throw new Error("Invalid bind message");
  }
  const lines = message.split(/\r?\n/);
  if (lines[0] !== BIND_HEADER) {
    throw new Error("Unknown bind message format");
  }
  const fields = {};
  for (const line of lines.slice(1)) {
    const idx = line.indexOf(":");
    if (idx === -1) continue;
    fields[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  if (!fields.xUserId || !fields.address || !fields.nonce || !fields.chainId || !fields.expiresAt) {
    throw new Error("Bind message missing required fields");
  }
  return {
    xUserId: fields.xUserId,
    address: normalizeAddress(fields.address),
    nonce: fields.nonce,
    chainId: fields.chainId,
    expiresAt: Number(fields.expiresAt),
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
    const raw = JSON.parse(fs.readFileSync(this.filePath, "utf8"));
    for (const nonce of raw.usedNonces || []) {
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
    const dir = path.dirname(this.filePath);
    fs.mkdirSync(dir, { recursive: true });
    const bindings = {};
    for (const [xUserId, record] of this.byXUser.entries()) {
      bindings[xUserId] = record;
    }
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(
      tmp,
      JSON.stringify(
        { bindings, usedNonces: [...this.usedNonces] },
        null,
        2
      )
    );
    fs.renameSync(tmp, this.filePath);
  }

  save(record) {
    const stored = super.save(record);
    this._persist();
    return stored;
  }
}

class BindingService {
  constructor(store, options = {}) {
    this.store = store || new MemoryBindingStore();
    this.chainId = options.chainId !== undefined ? Number(options.chainId) : 31337;
    this.ttlSeconds = options.ttlSeconds !== undefined ? Number(options.ttlSeconds) : 24 * 60 * 60;
    this.oauthClient = options.oauthClient || null;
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
    return this.oauthClient.createLoginSession(options);
  }

  async completeXLogin({ code, codeVerifier, redirectUri, state }) {
    if (!this.oauthClient) {
      throw new Error("X OAuth 2.0 PKCE client is not configured");
    }
    const tokenSet = await this.oauthClient.exchangeAuthorizationCode({
      code,
      codeVerifier,
      redirectUri,
      state,
    });
    const authenticatedUser = await this.oauthClient.getMe(tokenSet.access_token);
    return { tokenSet, authenticatedUser };
  }

  /**
   * Build a bind message. xUserId must come from an authenticated GET /2/users/me
   * result (or a test fixture of that response). Passing only a client-supplied
   * xUserId is rejected.
   */
  createMessage({ xUserId, address, nonce, expiresAt, now, authenticatedUser } = {}) {
    const me = requireAuthenticatedXUser(authenticatedUser);
    if (xUserId !== undefined && xUserId !== null && String(xUserId) !== me.id) {
      throw new Error("xUserId does not match the authenticated X user from GET /2/users/me");
    }
    const value = nonce || ethers.hexlify(ethers.randomBytes(16));
    const clock = now !== undefined ? Number(now) : Math.floor(Date.now() / 1000);
    const expiry = expiresAt !== undefined ? Number(expiresAt) : clock + this.ttlSeconds;
    const message = buildBindMessage({
      xUserId: me.id,
      address,
      nonce: value,
      chainId: this.chainId,
      expiresAt: expiry,
    });
    return { message, nonce: value, expiresAt: expiry, chainId: this.chainId, xUserId: me.id };
  }

  bind({ message, signature, now, authenticatedUser, accessToken }) {
    const verified = verifyBindSignature(message, signature, {
      expectedChainId: this.chainId,
      now,
    });
    if (this.store.hasNonce(verified.nonce)) {
      throw new Error("Bind nonce already used");
    }
    if (!authenticatedUser && !accessToken) {
      throw new Error(
        "X account ownership must be proven with OAuth 2.0 PKCE and GET /2/users/me; a client-supplied xUserId is not sufficient"
      );
    }
    if (authenticatedUser && accessToken) {
      // Caller already resolved /users/me; accessToken is not used here and is not stored.
    }
    const me = requireAuthenticatedXUser(authenticatedUser);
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
    const authenticatedUser = await this.oauthClient.getMe(accessToken);
    return this.bind({ message, signature, now, authenticatedUser });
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
  BindingService,
  createOAuthBindingService,
  generatePkcePair,
  buildAuthorizationUrl,
};
