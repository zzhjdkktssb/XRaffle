const path = require("path");
// Load root .env first, then backend/.env (or BACKEND_ENV) so backend secrets stay out of the frontend.
require("dotenv").config();
require("dotenv").config({
  path: process.env.BACKEND_ENV || path.join(__dirname, "backend", ".env"),
  override: true,
});
const { ethers } = require("ethers");
const { LotteryBackend, createFileBindings } = require("./backend/lotteryBackend");
const { BindingService, MemoryBindingStore, FileBindingStore, buildBindMessage, createOAuthBindingService } = require("./backend/bindings");
const { createXClient, createOAuthClient, isBlueVerified, assessPremiumStatus, MockXApiClient, LiveXApiClient } = require("./backend/xClient");

function loadBackendFromEnv(env = process.env) {
  const rpcUrl = env.RPC_URL || "http://127.0.0.1:8545";
  const privateKey = env.BACKEND_PRIVATE_KEY;
  const lotteryAddress = env.LOTTERY_ADDRESS;
  if (!privateKey || !lotteryAddress) {
    return null;
  }

  const provider = new ethers.JsonRpcProvider(rpcUrl);
  const signer = new ethers.Wallet(privateKey, provider);
  const bindingsPath = env.BINDINGS_PATH || path.join(process.cwd(), "data", "bindings.json");
  const snapshotsPath = env.SNAPSHOTS_PATH || path.join(process.cwd(), "data", "snapshots.json");
  const chainId = env.BIND_CHAIN_ID || env.CHAIN_ID || "31337";
  // Default remains mock when X_CLIENT_MODE is unset. Live mode requires a bearer
  // and still only calls official read endpoints. Tokens are not logged.
  const xClient = createXClient({
    mode: env.X_CLIENT_MODE,
    bearerToken: env.X_BEARER_TOKEN,
    baseUrl: env.X_API_BASE,
  });
  const oauthClient = env.X_OAUTH_CLIENT_ID
    ? createOAuthClient({
        clientId: env.X_OAUTH_CLIENT_ID,
        clientSecret: env.X_OAUTH_CLIENT_SECRET,
        redirectUri: env.X_OAUTH_REDIRECT_URI,
      })
    : null;

  return new LotteryBackend({
    provider,
    signer,
    lotteryAddress,
    bindings: createFileBindings(bindingsPath, { chainId: Number(chainId), oauthClient }),
    xClient,
    snapshotsPath,
  });
}

async function main() {
  const backend = loadBackendFromEnv();
  if (!backend) {
    console.log("Set BACKEND_PRIVATE_KEY and LOTTERY_ADDRESS in a local .env to start the listener.");
    console.log("Wallet bind (OAuth 2.0 PKCE + /users/me), official X read checks, and VRF finalization are implemented in backend/ and covered by tests.");
    return;
  }

  const address = await backend.signer.getAddress();
  console.log("Backend signer:", address);
  console.log("Lottery:", backend.lotteryAddress);
  backend.startListening();
  console.log("Listening for RandomnessRequested; will wait for on-chain VRF fulfillment before setWinners.");
}

module.exports = {
  LotteryBackend,
  BindingService,
  MemoryBindingStore,
  FileBindingStore,
  buildBindMessage,
  createXClient,
  isBlueVerified,
  assessPremiumStatus,
  MockXApiClient,
  LiveXApiClient,
  createOAuthClient,
  createOAuthBindingService,
  createFileBindings,
  loadBackendFromEnv,
};

if (require.main === module) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
