/**
 * Base Sepolia same-day demo flow for the already-deployed XLottery.
 * Uses mock Blue-V participants (no live X API). Never prints private keys.
 */
const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");
const { MerkleTree } = require("merkletreejs");
const keccak256 = require("keccak256");
const { walletAddress } = require("./lib/walletAddress");

const LOTTERY = "0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB";
// Personal wallet. Set USER_WALLET or pass --user-wallet 0x... See .env.example.
const USER_WALLET = walletAddress({ envName: "USER_WALLET", flag: "--user-wallet" });
const OFFICIAL_USDC = "0x036CbD53842c5426634e7929541eC2318f3dCF7e";

// Testnet-only window settings. Production defaults are 24h / 7d / proofs off.
const TESTNET_CHALLENGE_PERIOD = 30; // seconds
const TESTNET_DISPUTE_WINDOW = 60 * 60; // 1 hour
const DRAW_DELAY_SEC = 120;
const VRF_WAIT_MS = 10 * 60 * 1000;
const VRF_POLL_MS = 10_000;

const PRIZE = 100n * 10n ** 6n; // 100 mock USDC (6 decimals)
const MINT_DEPLOYER = 1_000_000n * 10n ** 6n;
const MINT_USER = 10_000n * 10n ** 6n;
const WINNER_COUNT = 1n;

const OUT_PATH = path.join(__dirname, "..", "data", "base-sepolia-demo-flow.json");

function leafHash(address) {
  const packed = ethers.getBytes(ethers.solidityPacked(["address"], [ethers.getAddress(address)]));
  return keccak256(Buffer.from(packed));
}

function buildTree(participants) {
  const unique = [...new Set(participants.map((a) => ethers.getAddress(a)))].sort();
  const leaves = unique.map(leafHash);
  const tree = new MerkleTree(leaves, keccak256, { sortPairs: true });
  return { addresses: unique, root: tree.getHexRoot(), tree };
}

function selectWinners(participants, randomSeed, winnerCount) {
  const unique = [...new Set(participants.map((a) => ethers.getAddress(a)))];
  const seed = BigInt(randomSeed);
  const ranked = [...unique].sort((a, b) => {
    const hashA = ethers.keccak256(ethers.solidityPacked(["address", "uint256"], [a, seed]));
    const hashB = ethers.keccak256(ethers.solidityPacked(["address", "uint256"], [b, seed]));
    return hashA < hashB ? -1 : hashA > hashB ? 1 : 0;
  });
  return ranked.slice(0, Number(winnerCount));
}

function getProofs(tree, winners) {
  return winners.map((address) => tree.getHexProof(leafHash(address)));
}

async function waitUntil(provider, unixTs, label) {
  const target = Number(unixTs);
  for (;;) {
    const latest = await provider.getBlock("latest");
    const now = Number(latest.timestamp);
    const remain = target - now;
    console.log(`${label}: block=${latest.number} ts=${now} remain_s=${remain}`);
    if (now >= target) return latest;
    const sleepMs = Math.min(Math.max(remain * 1000 + 1500, 2000), 15_000);
    await new Promise((r) => setTimeout(r, sleepMs));
  }
}

async function main() {
  throw new Error(
    "Refusing to run. This historical Base Sepolia demo used a 30-second challenge, a zero dispute bond, a non-numeric post id, and the old Merkle layout. " +
      "New deployments use scripts/deploy.js. Safe owner settings live in launch-defaults.example.json."
  );
  const net = await ethers.provider.getNetwork();
  if (net.chainId !== 84532n) {
    throw new Error(`Expected Base Sepolia 84532, got ${net.chainId}`);
  }
  const [deployer] = await ethers.getSigners();
  const record = {
    network: network.name,
    chainId: net.chainId.toString(),
    lottery: LOTTERY,
    deployer: deployer.address,
    authorizedBackend: deployer.address,
    officialUsdc: OFFICIAL_USDC,
    mockParticipantsNote:
      "Mock eligible Blue-V wallets for this demo only. Not live X API data. No X bearer was used.",
    txs: {},
    settings: {},
  };

  const before = await ethers.provider.getBalance(deployer.address);
  console.log("network:", network.name, "chainId:", net.chainId.toString());
  console.log("deployer:", deployer.address);
  console.log("balance_before_eth:", ethers.formatEther(before));
  if (before < ethers.parseEther("0.04")) {
    throw new Error("Deployer ETH reserve would drop below 0.04; aborting");
  }

  const officialUsdc = await ethers.getContractAt("IERC20", OFFICIAL_USDC);
  const officialBal = await officialUsdc.balanceOf(deployer.address);
  record.officialUsdcDeployerBalance = officialBal.toString();
  console.log("official_usdc_deployer_balance:", officialBal.toString());
  console.log("Official USDC is not minted here; deploying MockERC20 for the demo.");

  const Mock = await ethers.getContractFactory("MockERC20");
  const token = await Mock.deploy("Mock USDC (Base Sepolia demo)", "mUSDC", 6);
  await token.waitForDeployment();
  const tokenAddr = await token.getAddress();
  const tokenDeployTx = token.deploymentTransaction();
  record.mockUsdc = tokenAddr;
  record.txs.deployMockUsdc = tokenDeployTx.hash;
  console.log("mock_usdc:", tokenAddr);
  console.log("deploy_mock_tx:", tokenDeployTx.hash);
  await tokenDeployTx.wait(2);

  const mint1 = await token.mint(deployer.address, MINT_DEPLOYER);
  console.log("mint_deployer_tx:", mint1.hash);
  await mint1.wait(2);
  record.txs.mintDeployer = mint1.hash;
  const mint2 = await token.mint(USER_WALLET, MINT_USER);
  console.log("mint_user_tx:", mint2.hash);
  await mint2.wait(2);
  record.txs.mintUser = mint2.hash;
  record.minted = {
    deployer: MINT_DEPLOYER.toString(),
    user: MINT_USER.toString(),
    userWallet: USER_WALLET,
  };

  const lottery = await ethers.getContractAt("XLottery", LOTTERY, deployer);

  const alreadyBackend = await lottery.authorizedBackends(deployer.address);
  if (alreadyBackend) {
    console.log("authorized backend already set for deployer");
  } else {
    const authTx = await lottery.setAuthorizedBackend(deployer.address, true);
    console.log("setAuthorizedBackend_tx:", authTx.hash);
    await authTx.wait(2);
    record.txs.setAuthorizedBackend = authTx.hash;
  }
  record.authorizedBackendIsDeployer = true;
  record.settings.authorizedBackend = deployer.address;

  // Read defaults before changing.
  const beforeSettings = {
    challengePeriod: (await lottery.challengePeriod()).toString(),
    disputeWindow: (await lottery.disputeWindow()).toString(),
    disputeBondAmount: (await lottery.disputeBondAmount()).toString(),
    resolutionDelay: (await lottery.resolutionDelay()).toString(),
    requireWinnerProofs: await lottery.requireWinnerProofs(),
    vrfFulfillmentTimeout: (await lottery.vrfFulfillmentTimeout()).toString(),
    nativePayment: await lottery.nativePayment(),
    callbackGasLimit: (await lottery.callbackGasLimit()).toString(),
    requestConfirmations: (await lottery.requestConfirmations()).toString(),
    guardian: await lottery.guardian(),
    treasury: await lottery.treasury(),
    councilThreshold: (await lottery.councilThreshold()).toString(),
    council: await lottery.getCouncil(),
  };
  record.settings.before = beforeSettings;
  console.log("settings_before:", JSON.stringify(beforeSettings));

  const chTx = await lottery.setChallengePeriod(TESTNET_CHALLENGE_PERIOD);
  console.log("setChallengePeriod_tx:", chTx.hash);
  await chTx.wait(2);
  record.txs.setChallengePeriod = chTx.hash;

  const dpTx = await lottery.setDisputeParams(TESTNET_DISPUTE_WINDOW, 0, 0);
  console.log("setDisputeParams_tx:", dpTx.hash);
  await dpTx.wait(2);
  record.txs.setDisputeParams = dpTx.hash;

  const proofsOn = await lottery.requireWinnerProofs();
  if (!proofsOn) {
    const pfTx = await lottery.setRequireWinnerProofs(true);
    console.log("setRequireWinnerProofs_tx:", pfTx.hash);
    await pfTx.wait(2);
    record.txs.setRequireWinnerProofs = pfTx.hash;
  }
  record.settings.after = {
    challengePeriodSec: TESTNET_CHALLENGE_PERIOD,
    disputeWindowSec: TESTNET_DISPUTE_WINDOW,
    disputeBondAmount: "0",
    resolutionDelay: "0",
    requireWinnerProofs: true,
    note: "TESTNET-ONLY. Production defaults were challengePeriod=24h, disputeWindow=7d, requireWinnerProofs=false, bond=0, resolutionDelay=0. These shortened windows and enabled proofs are for this Base Sepolia demo and must not be treated as production-ready settings.",
  };

  // Mock participants: deployer plus two freshly generated addresses. Keys are not saved.
  const p2 = ethers.Wallet.createRandom().address;
  const p3 = ethers.Wallet.createRandom().address;
  const participants = [deployer.address, p2, p3];
  const { addresses, root, tree } = buildTree(participants);
  record.mockParticipants = {
    source: "generated-for-demo",
    notLiveXApi: true,
    eligibleBlueV: [
      { label: "mock-alice (deployer wallet, treated as bound Blue-V)", address: ethers.getAddress(deployer.address) },
      { label: "mock-bob (fresh address, treated as bound Blue-V)", address: p2 },
      { label: "mock-cara (fresh address, treated as bound Blue-V)", address: p3 },
    ],
    merkleRoot: root,
    treeAddresses: addresses,
  };
  console.log("merkle_root:", root);
  console.log("participants:", addresses);

  const latest = await ethers.provider.getBlock("latest");
  const drawTime = Number(latest.timestamp) + DRAW_DELAY_SEC;
  const postId = "demo-post-base-sepolia-no-x-api";
  const createTx = await lottery.createLottery(postId, PRIZE, tokenAddr, drawTime, WINNER_COUNT);
  console.log("createLottery_tx:", createTx.hash);
  const createRcpt = await createTx.wait(2);
  record.txs.createLottery = createTx.hash;
  record.drawTime = drawTime;
  record.xPostId = postId;
  record.prizeValue = PRIZE.toString();

  let lotteryId;
  for (const log of createRcpt.logs) {
    try {
      const parsed = lottery.interface.parseLog(log);
      if (parsed && parsed.name === "LotteryCreated") {
        lotteryId = parsed.args.lotteryId;
        break;
      }
    } catch {
      // ignore
    }
  }
  if (lotteryId === undefined) {
    lotteryId = (await lottery.nextLotteryId()) - 1n;
  }
  record.lotteryId = lotteryId.toString();
  console.log("lotteryId:", lotteryId.toString(), "drawTime:", drawTime);

  const approveTx = await token.approve(LOTTERY, PRIZE);
  console.log("approve_tx:", approveTx.hash);
  await approveTx.wait(2);
  record.txs.approve = approveTx.hash;

  const stakeTx = await lottery.stakeForLottery(lotteryId);
  console.log("stake_tx:", stakeTx.hash);
  await stakeTx.wait(2);
  record.txs.stake = stakeTx.hash;

  const rootTx = await lottery.submitParticipantsRoot(lotteryId, root);
  console.log("submitParticipantsRoot_tx:", rootTx.hash);
  const rootRcpt = await rootTx.wait(2);
  record.txs.submitParticipantsRoot = rootTx.hash;
  const lotAfterRoot = await lottery.getLottery(lotteryId);
  const unlockAt = Number(lotAfterRoot.snapshotTime) + TESTNET_CHALLENGE_PERIOD;
  record.snapshotTime = lotAfterRoot.snapshotTime.toString();
  record.challengeUnlockAt = unlockAt;
  console.log("snapshotTime:", lotAfterRoot.snapshotTime.toString(), "unlockAt:", unlockAt);

  fs.mkdirSync(path.dirname(OUT_PATH), { recursive: true });
  fs.writeFileSync(OUT_PATH, JSON.stringify(record, null, 2) + "\n");

  await waitUntil(ethers.provider, unlockAt + 1, "wait_challenge");
  const lockTx = await lottery.lockSnapshot(lotteryId);
  console.log("lockSnapshot_tx:", lockTx.hash);
  await lockTx.wait(2);
  record.txs.lockSnapshot = lockTx.hash;
  fs.writeFileSync(OUT_PATH, JSON.stringify(record, null, 2) + "\n");

  await waitUntil(ethers.provider, drawTime + 1, "wait_drawTime");
  const drawTx = await lottery.requestDraw(lotteryId);
  console.log("requestDraw_tx:", drawTx.hash);
  const drawRcpt = await drawTx.wait(2);
  record.txs.requestDraw = drawTx.hash;
  let requestId;
  for (const log of drawRcpt.logs) {
    try {
      const parsed = lottery.interface.parseLog(log);
      if (parsed && parsed.name === "RandomnessRequested") {
        requestId = parsed.args.requestId;
        break;
      }
    } catch {
      // ignore
    }
  }
  record.vrfRequestId = requestId ? requestId.toString() : null;
  console.log("vrfRequestId:", record.vrfRequestId);
  fs.writeFileSync(OUT_PATH, JSON.stringify(record, null, 2) + "\n");

  const started = Date.now();
  let randomWord = null;
  let status = 0n;
  while (Date.now() - started < VRF_WAIT_MS) {
    const lot = await lottery.getLottery(lotteryId);
    status = lot.status;
    const word = await lottery.lotteryRandomWord(lotteryId);
    console.log(
      `vrf_poll status=${status} word=${word.toString()} elapsed_s=${Math.round((Date.now() - started) / 1000)}`
    );
    if (status === 4n && word !== 0n) {
      randomWord = word;
      break;
    }
    await new Promise((r) => setTimeout(r, VRF_POLL_MS));
  }

  record.lotteryStatusAfterVrfWait = status.toString();
  if (randomWord === null) {
    record.flowStoppedAt = "waiting for Chainlink VRF fulfillment (status Drawing)";
    record.nextSteps = [
      "Wait until lottery status is Drawn (4) and lotteryRandomWord(lotteryId) is non-zero.",
      "Then call setWinnersWithProofs with the merkle tree in this record (requireWinnerProofs=true).",
      "Do not call proof-less setWinners.",
    ];
    const after = await ethers.provider.getBalance(deployer.address);
    record.deployerBalanceAfterEth = ethers.formatEther(after);
    fs.writeFileSync(OUT_PATH, JSON.stringify(record, null, 2) + "\n");
    console.log("VRF not fulfilled yet. Flow stopped at wait. Record written to", OUT_PATH);
    return;
  }

  record.randomWord = randomWord.toString();
  const winners = selectWinners(addresses, randomWord, WINNER_COUNT);
  const proofs = getProofs(tree, winners);
  record.winners = winners;
  console.log("winners:", winners);

  const winTx = await lottery.setWinnersWithProofs(lotteryId, winners, proofs);
  console.log("setWinnersWithProofs_tx:", winTx.hash);
  await winTx.wait(2);
  record.txs.setWinnersWithProofs = winTx.hash;
  record.flowStoppedAt = "setWinnersWithProofs completed (status Drawn, winners set)";
  record.nextSteps = [
    "Optional: organizer can markPrizesDistributed, then wait the 1-hour testnet disputeWindow before refundStake.",
    "Optional: a listed winner / organizer / council may raiseDispute during the shortened 1-hour window.",
  ];

  const after = await ethers.provider.getBalance(deployer.address);
  record.deployerBalanceAfterEth = ethers.formatEther(after);
  record.deployerNonceAfter = await ethers.provider.getTransactionCount(deployer.address);
  fs.writeFileSync(OUT_PATH, JSON.stringify(record, null, 2) + "\n");
  console.log("=== flow complete ===");
  console.log("lotteryId:", lotteryId.toString());
  console.log("mock_usdc:", tokenAddr);
  console.log("winners:", winners);
  console.log("deployer_balance_after_eth:", ethers.formatEther(after));
  console.log("record:", OUT_PATH);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
