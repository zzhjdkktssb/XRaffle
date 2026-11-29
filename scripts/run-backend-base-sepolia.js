/**
 * Start the authorized backend against the Base Sepolia XLottery.
 * Default X mode is mock (no Bearer). Never logs private keys or tokens.
 *
 * Usage (repo root): npm run backend:base-sepolia
 *
 * Optional backend/.env can override these values and must hold BACKEND_PRIVATE_KEY
 * if you do not want the testnet runner to reuse the root deployer key.
 */
const path = require("path");

require("dotenv").config({
  path: path.join(__dirname, "..", "backend", "base-sepolia.env.example"),
});
require("dotenv").config({
  path: path.join(__dirname, "..", "backend", ".env"),
  override: true,
});

if (!process.env.BACKEND_PRIVATE_KEY) {
  require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
  if (process.env.PRIVATE_KEY) {
    process.env.BACKEND_PRIVATE_KEY = process.env.PRIVATE_KEY;
    console.log(
      "Testnet only: using the root deployer key as BACKEND_PRIVATE_KEY (already authorized on this contract)."
    );
    console.log("Do not use this fallback on mainnet. Prefer a dedicated key in backend/.env.");
  }
}

process.env.RPC_URL = process.env.RPC_URL || "https://sepolia.base.org";
process.env.CHAIN_ID = process.env.CHAIN_ID || "84532";
process.env.BIND_CHAIN_ID = process.env.BIND_CHAIN_ID || "84532";
process.env.LOTTERY_ADDRESS =
  process.env.LOTTERY_ADDRESS || "0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB";
process.env.X_CLIENT_MODE = process.env.X_CLIENT_MODE || "mock";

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
  console.log("No live X API calls. Drop a Bearer into backend/.env later and set X_CLIENT_MODE=live.");
}

require("../backend-index.js");
