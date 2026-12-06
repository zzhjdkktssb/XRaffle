const fs = require("fs");
const dotenv = require("dotenv");
const { ethers } = require("ethers");

/**
 * Load a dotenv file. Blank values are ignored so an example line like
 * `BACKEND_PRIVATE_KEY=` cannot wipe a key that was already set.
 * `override` lets backend/.env replace values from the root .env.
 */
function loadEnvFile(filePath, { override = false } = {}) {
  if (!filePath || !fs.existsSync(filePath)) return;
  const parsed = dotenv.parse(fs.readFileSync(filePath));
  for (const [key, value] of Object.entries(parsed)) {
    if (value === undefined || value === null || String(value).trim() === "") continue;
    if (process.env[key] === undefined || override) {
      process.env[key] = value;
    }
  }
}

function redactSecrets(value) {
  return String(value)
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/(https?:\/\/)[^/\s:@]+:[^@\s/]+@/gi, "$1[redacted]@")
    .replace(/([?&](?:key|apikey|api_key|token|access_token|signature)=)[^&\s]+/gi, "$1[redacted]")
    .replace(
      /((?:private[_-]?key|client_secret|code_verifier|access_token|refresh_token|authorization)\s*["']?\s*[:=]\s*["']?)[^\s"',}]+/gi,
      "$1[redacted]"
    );
}

/** Log-safe error text. Does not dump request headers or the error object itself. */
function safeErrorText(err) {
  if (!err) return "unknown error";
  const message = err.shortMessage || err.reason || err.message || "unknown error";
  return redactSecrets(message);
}

function isHexPrivateKey(value) {
  if (typeof value !== "string") return false;
  const hex = value.startsWith("0x") ? value.slice(2) : value;
  return /^[0-9a-fA-F]{64}$/.test(hex);
}

function normalizePrivateKey(value, label = "BACKEND_PRIVATE_KEY") {
  if (!isHexPrivateKey(value) || value === "your_private_key_here") {
    throw new Error(`${label} must be a 32-byte hex private key`);
  }
  return value.startsWith("0x") ? value : `0x${value}`;
}

function requireAddress(value, label) {
  if (typeof value !== "string" || !ethers.isAddress(value)) {
    throw new Error(`${label} must be a non-zero Ethereum address`);
  }
  const checksum = ethers.getAddress(value);
  if (checksum === ethers.ZeroAddress) {
    throw new Error(`${label} must be a non-zero Ethereum address`);
  }
  return checksum;
}

function requireChainId(value, label) {
  if (!/^\d+$/.test(String(value))) {
    throw new Error(`${label} must be a positive integer`);
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`${label} must be a positive integer`);
  }
  return parsed;
}

function requireRpcUrl(value) {
  const url = value || "http://127.0.0.1:8545";
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error("RPC_URL is not a valid URL");
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("RPC_URL must be an http or https URL");
  }
  return url;
}

/**
 * Read backend process settings.
 * Returns null when both the key and the lottery address are unset, so
 * `npm run backend` can print setup help. Throws when the pair is incomplete
 * or invalid. Error text never includes the key.
 */
function parseBackendEnv(env = process.env, paths = {}) {
  const privateKey = env.BACKEND_PRIVATE_KEY;
  const lotteryAddress = env.LOTTERY_ADDRESS;
  const hasKey = Boolean(privateKey && String(privateKey).trim());
  const hasLottery = Boolean(lotteryAddress && String(lotteryAddress).trim());
  if (!hasKey && !hasLottery) return null;
  if (!hasKey || !hasLottery) {
    throw new Error("Set both BACKEND_PRIVATE_KEY and LOTTERY_ADDRESS, or leave both unset");
  }
  const chainRaw = env.BIND_CHAIN_ID || env.CHAIN_ID || "31337";
  return {
    rpcUrl: requireRpcUrl(env.RPC_URL),
    privateKey: normalizePrivateKey(privateKey),
    lotteryAddress: requireAddress(lotteryAddress, "LOTTERY_ADDRESS"),
    bindingsPath: env.BINDINGS_PATH || paths.bindingsPath,
    snapshotsPath: env.SNAPSHOTS_PATH || paths.snapshotsPath,
    chainId: requireChainId(chainRaw, "BIND_CHAIN_ID"),
    xClient: {
      mode: env.X_CLIENT_MODE,
      bearerToken: env.X_BEARER_TOKEN,
      baseUrl: env.X_API_BASE,
      nodeEnv: env.NODE_ENV,
    },
    oauth: env.X_OAUTH_CLIENT_ID
      ? {
          clientId: env.X_OAUTH_CLIENT_ID,
          clientSecret: env.X_OAUTH_CLIENT_SECRET,
          redirectUri: env.X_OAUTH_REDIRECT_URI,
        }
      : null,
  };
}

function hideSecret(obj, key, value) {
  Object.defineProperty(obj, key, { value, enumerable: false, writable: false });
}

module.exports = {
  loadEnvFile,
  redactSecrets,
  safeErrorText,
  isHexPrivateKey,
  normalizePrivateKey,
  requireAddress,
  requireChainId,
  requireRpcUrl,
  parseBackendEnv,
  hideSecret,
};
