/**
 * Submit XLottery to official Sourcify API v2 (keyless).
 * hardhat-verify@2.1.4 still calls the removed Sourcify API v1.
 * No private keys are read or printed.
 */
const fs = require("fs");
const path = require("path");

const CHAIN_ID = "84532";
const ADDRESS = "0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB";
const CREATION_TX = "0x05e4b2e26d2ca21deef582a272a022d9e6dddfd9643bab24be78fe84f10cb52b";
const CONTRACT_ID = "contracts/XLottery.sol:XLottery";
const BUILD_INFO = path.join(
  __dirname,
  "..",
  "artifacts/build-info/a94ccc5b174d49aef020bafce28ca031.json"
);
const API = "https://sourcify.dev/server";
const UA =
  "x-lottery-sourcify-verify/1.0 (Base Sepolia XLottery source verification; contact via project repo)";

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
  const info = JSON.parse(fs.readFileSync(BUILD_INFO, "utf8"));
  if (info.solcLongVersion !== "0.8.20+commit.a1b79de6") {
    throw new Error(`Unexpected solcLongVersion: ${info.solcLongVersion}`);
  }
  const stdJsonInput = {
    language: info.input.language,
    sources: info.input.sources,
    settings: {
      ...info.input.settings,
    },
  };
  // Sourcify does not need compiler outputSelection; keep optimizer/evm settings.
  // outputSelection is harmless if present; leave it to stay closest to compile input.

  const body = {
    stdJsonInput,
    compilerVersion: info.solcLongVersion,
    contractIdentifier: CONTRACT_ID,
    creationTransactionHash: CREATION_TX,
  };

  console.log("compilerVersion:", info.solcLongVersion);
  console.log("contractIdentifier:", CONTRACT_ID);
  console.log("chainId:", CHAIN_ID);
  console.log("address:", ADDRESS);
  console.log("creationTransactionHash:", CREATION_TX);
  console.log("optimizer:", JSON.stringify(stdJsonInput.settings.optimizer));
  console.log("evmVersion:", stdJsonInput.settings.evmVersion);
  console.log("source files:", Object.keys(stdJsonInput.sources).length);

  const postUrl = `${API}/v2/verify/${CHAIN_ID}/${ADDRESS}`;
  console.log("POST", postUrl);
  const posted = await req(postUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  console.log("post_status:", posted.status);
  console.log("post_body:", JSON.stringify(posted.json, null, 2));
  const verificationId = posted.json && posted.json.verificationId;
  if (!verificationId) {
    throw new Error("No verificationId returned from Sourcify v2");
  }

  const statusUrl = `${API}/v2/verify/${verificationId}`;
  let job;
  for (let i = 0; i < 40; i++) {
    const polled = await req(statusUrl);
    job = polled.json;
    console.log(
      `poll ${i} http=${polled.status} isJobCompleted=${job && job.isJobCompleted}`
    );
    if (job && job.isJobCompleted) break;
    await new Promise((r) => setTimeout(r, 3000));
  }
  console.log("job_result:", JSON.stringify(job, null, 2));

  const lookup = await req(`${API}/v2/contract/${CHAIN_ID}/${ADDRESS}`);
  console.log("lookup_status:", lookup.status);
  console.log("lookup_body:", JSON.stringify(lookup.json, null, 2));

  if (!job || !job.isJobCompleted) {
    throw new Error("Sourcify verification job did not complete in time");
  }
  if (job.error) {
    throw new Error(`Sourcify verification failed: ${JSON.stringify(job.error)}`);
  }
  const match = job.contract && (job.contract.match || job.contract.runtimeMatch || job.contract.creationMatch);
  if (!match) {
    throw new Error("Sourcify job completed without a match field; see job_result above");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
