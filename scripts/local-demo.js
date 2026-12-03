const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");
const { runLocalDemo } = require("./lib/runLocalDemo");
const { DEMO_POST_ID } = require("../backend/mockParticipants");

function readFrontendEnv() {
  const envPath = path.join(__dirname, "..", "frontend", ".env.local");
  if (!fs.existsSync(envPath)) {
    throw new Error("frontend/.env.local not found. Run npm run local:setup first (do not copy the repo-root .env into frontend/).");
  }
  const out = {};
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx === -1) continue;
    out[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
  }
  return out;
}

function parseArgs(argv) {
  const out = { create: false, lotteryId: undefined };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--create") out.create = true;
    if ((arg === "--id" || arg === "--lottery") && argv[i + 1] !== undefined) {
      out.lotteryId = Number(argv[++i]);
    }
  }
  return out;
}

async function main() {
  const net = await ethers.provider.getNetwork();
  if (net.chainId !== 31337n) {
    throw new Error(`local-demo.js only runs on a local Hardhat node (chainId 31337); current is ${net.chainId}`);
  }
  if (network.name !== "localhost" && network.name !== "hardhat") {
    throw new Error(`Refusing to run the local demo on network ${network.name}`);
  }

  const frontEnv = readFrontendEnv();
  const lotteryAddress = frontEnv.VITE_XLOTTERY_ADDRESS;
  const stakeToken = frontEnv.VITE_STAKE_TOKEN_ADDRESS;
  if (!lotteryAddress || !stakeToken) {
    throw new Error("frontend/.env.local is missing VITE_XLOTTERY_ADDRESS or VITE_STAKE_TOKEN_ADDRESS; run npm run local:setup first");
  }

  const flags = parseArgs(process.argv.slice(2));
  const signers = await ethers.getSigners();
  const lottery = await ethers.getContractAt("XLottery", lotteryAddress);

  const result = await runLocalDemo({
    ethers,
    provider: ethers.provider,
    signers,
    lottery,
    lotteryId: flags.create ? undefined : flags.lotteryId,
    stakeToken,
    createIfNeeded: true,
    forceCreate: flags.create,
    postId: DEMO_POST_ID,
  });

  console.log("\n=== Local demo draw complete (mock Blue, no X API) ===");
  console.log("Lottery ID:", result.lotteryId);
  for (const step of result.steps) {
    console.log(" -", step);
  }
  console.log("Eligible participants:");
  for (const address of result.eligible) {
    console.log(" ", address);
  }
  if (result.rejected && result.rejected.length) {
    console.log("Filtered out (not Blue or unbound):");
    for (const row of result.rejected) {
      console.log(" ", `${row.xUserId}: ${row.reason}`);
    }
  }
  console.log("Winner addresses:");
  for (const address of result.winners) {
    console.log(" ", address);
  }
  console.log("\nNext: open http://127.0.0.1:5173 to view published winners.");
  console.log("To raise a dispute, switch to a winner account (local account #1 or #2). Use local organizer #0 for pause/unpause, compensate, or reject.");
  console.log("After marking prizes distributed, use \"Fast-forward dispute window\" on the page before refunding stake.");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
