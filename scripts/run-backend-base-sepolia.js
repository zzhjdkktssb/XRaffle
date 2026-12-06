/**
 * Start the authorized backend against the current Base Sepolia XLottery.
 * Default X mode is mock (no Bearer). Never logs private keys or tokens.
 *
 * Usage (repo root): npm run backend:base-sepolia
 *
 * Put BACKEND_PRIVATE_KEY in backend/.env. To reuse the root deployer key on
 * this testnet only, set ALLOW_DEPLOYER_KEY_AS_BACKEND=YES. That fallback is
 * refused when NODE_ENV=production.
 */
const path = require("path");
const { ADDRESSES, isDeprecatedLottery } = require("./lib/baseSepolia");
const { loadEnvFile, safeErrorText } = require("../backend/config");
const { main } = require("../backend-index");

loadEnvFile(path.join(__dirname, "..", "backend", "base-sepolia.env.example"));
loadEnvFile(path.join(__dirname, "..", "backend", ".env"), { override: true });

if (process.env.NODE_ENV === "production" && process.env.ALLOW_DEPLOYER_KEY_AS_BACKEND === "YES") {
  throw new Error("Refusing to reuse the deployer key when NODE_ENV=production");
}

if (!process.env.BACKEND_PRIVATE_KEY && process.env.ALLOW_DEPLOYER_KEY_AS_BACKEND === "YES") {
  loadEnvFile(path.join(__dirname, "..", ".env"));
  if (process.env.PRIVATE_KEY) {
    process.env.BACKEND_PRIVATE_KEY = process.env.PRIVATE_KEY;
    console.log("Testnet only: using the root deployer key because ALLOW_DEPLOYER_KEY_AS_BACKEND=YES.");
    console.log("Do not use this fallback on mainnet. Prefer a dedicated key in backend/.env.");
  }
}

process.env.RPC_URL = process.env.RPC_URL || "https://sepolia.base.org";
process.env.CHAIN_ID = process.env.CHAIN_ID || "84532";
process.env.BIND_CHAIN_ID = process.env.BIND_CHAIN_ID || "84532";
process.env.LOTTERY_ADDRESS = process.env.LOTTERY_ADDRESS || ADDRESSES.xLottery;
process.env.X_CLIENT_MODE = process.env.X_CLIENT_MODE || "mock";

if (isDeprecatedLottery(process.env.LOTTERY_ADDRESS)) {
  throw new Error(
    `Refusing deprecated XLottery ${ADDRESSES.deprecatedXLottery}. Use ${ADDRESSES.xLottery}.`
  );
}

if (process.env.X_CLIENT_MODE === "live" && !process.env.X_BEARER_TOKEN) {
  throw new Error(
    "X_CLIENT_MODE=live requires X_BEARER_TOKEN. Keep X_CLIENT_MODE=mock until you have a real Bearer."
  );
}

console.log("X_CLIENT_MODE:", process.env.X_CLIENT_MODE);
console.log("RPC_URL:", process.env.RPC_URL);
console.log("LOTTERY_ADDRESS:", process.env.LOTTERY_ADDRESS);
console.log("BIND_CHAIN_ID:", process.env.BIND_CHAIN_ID);
if (process.env.X_CLIENT_MODE !== "live") {
  console.log("No live X API calls. Put a Bearer in backend/.env later and set X_CLIENT_MODE=live.");
}

if (!process.env.BACKEND_PRIVATE_KEY) {
  console.log("Set BACKEND_PRIVATE_KEY in backend/.env to start the listener.");
  console.log("On this testnet only, set ALLOW_DEPLOYER_KEY_AS_BACKEND=YES to reuse the root deployer key.");
  process.exit(0);
}

main().catch((err) => {
  console.error(safeErrorText(err));
  process.exit(1);
});
