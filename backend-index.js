const path = require("path");
const { ethers } = require("ethers");
const { LotteryBackend, createFileBindings } = require("./backend/lotteryBackend");
const {
  BindingService,
  MemoryBindingStore,
  FileBindingStore,
  buildBindMessage,
  createOAuthBindingService,
} = require("./backend/bindings");
const {
  createXClient,
  createOAuthClient,
  isBlueVerified,
  assessPremiumStatus,
  MockXApiClient,
  LiveXApiClient,
} = require("./backend/xClient");
const { loadEnvFile, parseBackendEnv, safeErrorText } = require("./backend/config");

// Root .env first, then backend/.env (or BACKEND_ENV), so backend settings win.
// Blank lines in those files do not erase a value that is already set.
loadEnvFile(path.join(__dirname, ".env"));
loadEnvFile(process.env.BACKEND_ENV || path.join(__dirname, "backend", ".env"), { override: true });

function loadBackendFromEnv(env = process.env) {
  const cfg = parseBackendEnv(env, {
    bindingsPath: path.join(process.cwd(), "data", "bindings.json"),
    snapshotsPath: path.join(process.cwd(), "data", "snapshots.json"),
  });
  if (!cfg) return null;

  const provider = new ethers.JsonRpcProvider(cfg.rpcUrl);
  const signer = new ethers.Wallet(cfg.privateKey, provider);
  const xClient = createXClient(cfg.xClient);
  const oauthClient = cfg.oauth ? createOAuthClient(cfg.oauth) : null;

  return new LotteryBackend({
    provider,
    signer,
    lotteryAddress: cfg.lotteryAddress,
    bindings: createFileBindings(cfg.bindingsPath, { chainId: cfg.chainId, oauthClient }),
    xClient,
    snapshotsPath: cfg.snapshotsPath,
  });
}

async function main() {
  const backend = loadBackendFromEnv();
  if (!backend) {
    console.log("Set BACKEND_PRIVATE_KEY and LOTTERY_ADDRESS in a local .env to start the listener.");
    console.log("Wallet bind (OAuth 2.0 PKCE + /users/me), official X read checks, and VRF finalization are implemented in backend/ and covered by tests.");
    console.log("X_CLIENT_MODE must be set to mock or live. It is not assumed.");
    return;
  }

  const address = await backend.signer.getAddress();
  console.log("Backend signer:", address);
  console.log("Lottery:", backend.lotteryAddress);
  backend.startListening();
  console.log("Reconciling pending lotteries, then listening for RandomnessRequested.");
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
  main,
};

if (require.main === module) {
  main().catch((err) => {
    console.error(safeErrorText(err));
    process.exit(1);
  });
}
