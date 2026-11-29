/**
 * Apply production-like owner settings to a deployed XLottery.
 *
 * THIS SCRIPT IS NOT RUN BY DEFAULT. The current Base Sepolia contract still
 * uses shortened testnet windows and must not be described as production-ready.
 *
 * Required:
 *   APPLY_LAUNCH_DEFAULTS=YES
 *   LAUNCH_DEFAULTS_PATH=./launch-defaults.json   (copied from launch-defaults.example.json)
 *
 * Example (only after a real config is filled in):
 *   APPLY_LAUNCH_DEFAULTS=YES LAUNCH_DEFAULTS_PATH=./launch-defaults.json \
 *     npx hardhat run scripts/apply-launch-defaults.js --network baseSepolia
 */
const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");

function mustAddress(value, label) {
  if (!value || !ethers.isAddress(value) || value === ethers.ZeroAddress) {
    throw new Error(`Fill a real address for ${label} before applying launch defaults`);
  }
  return ethers.getAddress(value);
}

async function main() {
  if (process.env.APPLY_LAUNCH_DEFAULTS !== "YES") {
    throw new Error(
      "Refusing to run. Set APPLY_LAUNCH_DEFAULTS=YES and provide LAUNCH_DEFAULTS_PATH after filling launch-defaults.json. See PRODUCTION-RUNBOOK.md."
    );
  }
  const defaultsPath = process.env.LAUNCH_DEFAULTS_PATH;
  if (!defaultsPath) {
    throw new Error("LAUNCH_DEFAULTS_PATH is required");
  }
  const cfg = JSON.parse(fs.readFileSync(path.resolve(defaultsPath), "utf8"));
  const [signer] = await ethers.getSigners();
  const lottery = await ethers.getContractAt("XLottery", mustAddress(cfg.lotteryAddress, "lotteryAddress"), signer);
  const owner = await lottery.owner();
  if (owner.toLowerCase() !== signer.address.toLowerCase()) {
    throw new Error(`Signer ${signer.address} is not the contract owner ${owner}`);
  }

  const txs = {};
  const period = BigInt(cfg.challengePeriodSeconds);
  const window = BigInt(cfg.disputeWindowSeconds);
  const bond = BigInt(cfg.disputeBondAmount);
  const delay = BigInt(cfg.resolutionDelaySeconds);
  if (period < 24n * 3600n) {
    throw new Error("Launch challengePeriod must be at least 24 hours");
  }
  if (window < 24n * 3600n) {
    throw new Error("Launch disputeWindow must be at least 24 hours");
  }

  let tx = await lottery.setChallengePeriod(period);
  await tx.wait(2);
  txs.setChallengePeriod = tx.hash;
  tx = await lottery.setDisputeParams(window, bond, delay);
  await tx.wait(2);
  txs.setDisputeParams = tx.hash;
  tx = await lottery.setRequireWinnerProofs(Boolean(cfg.requireWinnerProofs));
  await tx.wait(2);
  txs.setRequireWinnerProofs = tx.hash;

  const backend = mustAddress(cfg.authorizedBackend, "authorizedBackend");
  tx = await lottery.setAuthorizedBackend(backend, true);
  await tx.wait(2);
  txs.setAuthorizedBackend = tx.hash;
  if (cfg.revokeTestnetBackend && ethers.isAddress(cfg.revokeTestnetBackend) && cfg.revokeTestnetBackend !== ethers.ZeroAddress) {
    const revoke = ethers.getAddress(cfg.revokeTestnetBackend);
    if (revoke.toLowerCase() !== backend.toLowerCase()) {
      tx = await lottery.setAuthorizedBackend(revoke, false);
      await tx.wait(2);
      txs.revokeTestnetBackend = tx.hash;
    }
  }

  tx = await lottery.setGuardian(mustAddress(cfg.guardian, "guardian"));
  await tx.wait(2);
  txs.setGuardian = tx.hash;
  tx = await lottery.setTreasury(mustAddress(cfg.treasury, "treasury"));
  await tx.wait(2);
  txs.setTreasury = tx.hash;
  const council = (cfg.council || []).map((a, i) => mustAddress(a, `council[${i}]`));
  tx = await lottery.setCouncil(council, BigInt(cfg.councilThreshold));
  await tx.wait(2);
  txs.setCouncil = tx.hash;

  console.log("network:", network.name);
  console.log("applied_by:", signer.address);
  console.log("lottery:", await lottery.getAddress());
  console.log("txs:", JSON.stringify(txs, null, 2));
  console.log("requireWinnerProofs:", await lottery.requireWinnerProofs());
  console.log("challengePeriod:", (await lottery.challengePeriod()).toString());
  console.log("disputeWindow:", (await lottery.disputeWindow()).toString());
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
