/**
 * Submit a contract to Sourcify API v2 (no API key).
 * hardhat-verify 2.1.4 still calls the removed Sourcify API v1.
 *
 *   CREATION_TX=0x... npx hardhat run scripts/verify-sourcify-v2.js --network baseSepolia
 *
 * ADDRESS defaults to the current XLottery. CREATION_TX is required because this
 * file does not guess a deployment transaction. CONTRACT_ID and BUILD_INFO can
 * override the defaults. No private keys are read or printed.
 */
const fs = require("fs");
const path = require("path");
const { ADDRESSES, CHAIN_ID, isDeprecatedLottery } = require("./lib/baseSepolia");

const CHAIN = process.env.SOURCIFY_CHAIN_ID || CHAIN_ID.toString();
const ADDRESS = process.env.ADDRESS || ADDRESSES.xLottery;
const CREATION_TX = process.env.CREATION_TX || "";
const CONTRACT_ID = process.env.CONTRACT_ID || "contracts/XLottery.sol:XLottery";
const API = "https://sourcify.dev/server";
const UA = "x-lottery-sourcify-verify/1.0 (Base Sepolia source verification; contact via project repo)";

function latestBuildInfo() {
  if (process.env.BUILD_INFO) return path.resolve(process.env.BUILD_INFO);
  const dir = path.join(__dirname, "..", "artifacts", "build-info");
  if (!fs.existsSync(dir)) {
    throw new Error("No artifacts/build-info directory. Run npx hardhat compile first.");
  }
  const files = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith(".json"))
    .map((name) => path.join(dir, name))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  if (files.length === 0) {
    throw new Error("No Hardhat build-info JSON. Run npx hardhat compile first.");
  }
  return files[0];
}

async function req(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: {
      "User-Agent": UA,
      Accept: "application/json",
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, json };
}

async function main() {
  if (!/^0x[0-9a-fA-F]{40}$/.test(ADDRESS)) {
    throw new Error("ADDRESS must be a 20-byte hex contract address");
  }
  if (!/^0x[0-9a-fA-F]{64}$/.test(CREATION_TX)) {
    throw new Error("Set CREATION_TX to the contract creation transaction hash. This script does not guess one.");
  }
  if (isDeprecatedLottery(ADDRESS)) {
    console.log(`Note: ${ADDRESS} is the deprecated XLottery, not the current deployment.`);
  }

  const buildInfoPath = latestBuildInfo();
  const info = JSON.parse(fs.readFileSync(buildInfoPath, "utf8"));
  if (!String(info.solcLongVersion || "").startsWith("0.8.20")) {
    throw new Error(`Unexpected solcLongVersion: ${info.solcLongVersion}`);
  }
  const stdJsonInput = {
    language: info.input.language,
    sources: info.input.sources,
    settings: { ...info.input.settings },
  };

  const body = {
    stdJsonInput,
    compilerVersion: info.solcLongVersion,
    contractIdentifier: CONTRACT_ID,
    creationTransactionHash: CREATION_TX,
  };

  console.log("buildInfo:", buildInfoPath);
  console.log("compilerVersion:", info.solcLongVersion);
  console.log("contractIdentifier:", CONTRACT_ID);
  console.log("chainId:", CHAIN);
  console.log("address:", ADDRESS);
  console.log("creationTransactionHash:", CREATION_TX);

  const postUrl = `${API}/v2/verify/${CHAIN}/${ADDRESS}`;
  console.log("POST", postUrl);
  const posted = await req(postUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  console.log("post_status:", posted.status);
  const verificationId = posted.json && posted.json.verificationId;
  if (!verificationId) {
    console.log("post_body:", JSON.stringify(posted.json, null, 2));
    throw new Error("No verificationId returned from Sourcify v2");
  }

  const statusUrl = `${API}/v2/verify/${verificationId}`;
  let job;
  for (let i = 0; i < 40; i++) {
    const polled = await req(statusUrl);
    job = polled.json;
    console.log(`poll ${i} http=${polled.status} isJobCompleted=${job && job.isJobCompleted}`);
    if (job && job.isJobCompleted) break;
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }

  if (!job || !job.isJobCompleted) {
    throw new Error("Sourcify verification job did not complete in time");
  }
  if (job.error) {
    throw new Error(`Sourcify verification failed: ${JSON.stringify(job.error)}`);
  }
  const match = job.contract && (job.contract.match || job.contract.runtimeMatch || job.contract.creationMatch);
  if (!match) {
    throw new Error("Sourcify job completed without a match field");
  }
  console.log("match:", match);

  const lookup = await req(`${API}/v2/contract/${CHAIN}/${ADDRESS}`);
  console.log("lookup_status:", lookup.status);
  if (lookup.json && lookup.json.match) console.log("lookup_match:", lookup.json.match);
}

main().catch((err) => {
  console.error(err && err.message ? err.message : err);
  process.exit(1);
});
