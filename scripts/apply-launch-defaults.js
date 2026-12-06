/**
 * Apply production-like owner settings to a deployed XLottery.
 *
 * THIS SCRIPT IS NOT RUN BY DEFAULT. Fill launch-defaults.json before using it.
 * The deprecated Base Sepolia contract used shortened demo windows. Do not
 * assume the current deployment matches that demo; read the values on-chain.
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
  const claimPeriod = BigInt(cfg.claimPeriodSeconds);
  const callbackGas = Number(cfg.callbackGasLimit || 200000);
  if (period < 24n * 3600n) throw new Error("Launch challengePeriod must be at least 24 hours");
  if (window < 72n * 3600n) throw new Error("Launch disputeWindow must be at least 72 hours");
  if (bond < 1n) throw new Error("Launch disputeBondAmount must be at least 1 base unit");
  if (claimPeriod < 24n * 3600n) throw new Error("Launch claimPeriod must be at least 24 hours");
  if (callbackGas < 100000 || callbackGas > 2_500_000) throw new Error("Launch callbackGasLimit must be between 100000 and 2500000");

  const backend = mustAddress(cfg.authorizedBackend, "authorizedBackend");
  const guardian = mustAddress(cfg.guardian, "guardian");
  const treasury = mustAddress(cfg.treasury, "treasury");
  const roles = [signer.address, backend, guardian, treasury].map((item) => item.toLowerCase());
  if (new Set(roles).size !== roles.length) {
    throw new Error("Owner, authorized backend, guardian, and treasury must be four different addresses");
  }
  const council = (cfg.council || []).map((item, index) => mustAddress(item, `council[${index}]`));
  const threshold = BigInt(cfg.councilThreshold);
  if (council.length < 3 || threshold < 2n || threshold * 3n < BigInt(council.length) * 2n) {
    throw new Error("Council must be at least 2-of-3");
  }

  let tx = await lottery.setChallengePeriod(period);
  await tx.wait(2);
  txs.setChallengePeriod = tx.hash;
  tx = await lottery.setDisputeParams(window, bond, delay);
  await tx.wait(2);
  txs.setDisputeParams = tx.hash;
  tx = await lottery.setClaimPeriod(claimPeriod);
  await tx.wait(2);
  txs.setClaimPeriod = tx.hash;
  tx = await lottery.setCallbackGasLimit(callbackGas);
  await tx.wait(2);
  txs.setCallbackGasLimit = tx.hash;
  if (cfg.vrfFulfillmentTimeoutSeconds) {
    tx = await lottery.setVrfFulfillmentTimeout(BigInt(cfg.vrfFulfillmentTimeoutSeconds));
    await tx.wait(2);
    txs.setVrfFulfillmentTimeout = tx.hash;
  }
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

  tx = await lottery.setGuardian(guardian);
  await tx.wait(2);
  txs.setGuardian = tx.hash;
  tx = await lottery.setTreasury(treasury);
  await tx.wait(2);
  txs.setTreasury = tx.hash;
  tx = await lottery.setCouncil(council, threshold);
  await tx.wait(2);
  txs.setCouncil = tx.hash;
  for (const token of cfg.allowedStakeTokens || []) {
    const allowed = mustAddress(token, "allowedStakeTokens");
    tx = await lottery.setStakeTokenAllowed(allowed, true);
    await tx.wait(2);
    txs[`allow_${allowed}`] = tx.hash;
  }

  console.log("network:", network.name);
  console.log("applied_by:", signer.address);
  console.log("lottery:", await lottery.getAddress());
  console.log("txs:", JSON.stringify(txs, null, 2));
  console.log("requireWinnerProofs:", await lottery.requireWinnerProofs());
  console.log("challengePeriod:", (await lottery.challengePeriod()).toString());
  console.log("disputeWindow:", (await lottery.disputeWindow()).toString());
  console.log("claimPeriod:", (await lottery.claimPeriod()).toString());
  console.log("councilThreshold:", (await lottery.councilThreshold()).toString());
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
