/**
 * Finish lottery 0 after VRF fulfillment. Uses the already-submitted mock snapshot.
 * Never prints private keys.
 */
const fs = require("fs");
const path = require("path");
const { ethers } = require("hardhat");
const { MerkleTree } = require("merkletreejs");
const keccak256 = require("keccak256");
const { walletAddress } = require("./lib/walletAddress");

const LOTTERY = "0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB";
const OUT_PATH = path.join(__dirname, "..", "data", "base-sepolia-demo-flow.json");
// Deployer address: set DEPLOYER_ADDRESS or pass --deployer-address 0x... See .env.example.
const DEPLOYER_ADDRESS = walletAddress({
  envName: "DEPLOYER_ADDRESS",
  flag: "--deployer-address",
});
const PARTICIPANTS = [
  "0x47E2F1b3F665bd8C6fDE65d9ac02169852fD1D0e",
  DEPLOYER_ADDRESS,
  "0xf0b671938EED70085A6bF3FF9f345d7B97859893",
];
const ROOT = "0x185d77bb88880a92c3e19460f75e2ed097e55e3025f33af3ee9096a6195268a2";

function leafHash(address) {
  const packed = ethers.getBytes(ethers.solidityPacked(["address"], [ethers.getAddress(address)]));
  return keccak256(Buffer.from(packed));
}

function buildTree(participants) {
  const unique = [...new Set(participants.map((a) => ethers.getAddress(a)))].sort();
  const tree = new MerkleTree(unique.map(leafHash), keccak256, { sortPairs: true });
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

async function main() {
  throw new Error(
    "Refusing to run. This script targeted the pre-fix Base Sepolia deployment and the old address-only Merkle tree. " +
      "Winners are now the VRF-derived indexes with StandardMerkleTree proofs, and prizes are claimed by the winners."
  );
  const net = await ethers.provider.getNetwork();
  if (net.chainId !== 84532n) throw new Error(`wrong chain ${net.chainId}`);
  const [deployer] = await ethers.getSigners();
  const lottery = await ethers.getContractAt("XLottery", LOTTERY, deployer);
  const id = 0n;
  const lot = await lottery.getLottery(id);
  if (lot.status !== 4n) throw new Error(`expected Drawn (4), got ${lot.status}`);
  if (lot.participantsRoot.toLowerCase() !== ROOT.toLowerCase()) {
    throw new Error(`root mismatch on-chain=${lot.participantsRoot}`);
  }
  const word = await lottery.lotteryRandomWord(id);
  const { addresses, root, tree } = buildTree(PARTICIPANTS);
  if (root.toLowerCase() !== ROOT.toLowerCase()) throw new Error(`rebuilt root mismatch ${root}`);
  const winners = selectWinners(addresses, word, lot.winnerCount);
  const proofs = winners.map((a) => tree.getHexProof(leafHash(a)));
  for (let i = 0; i < winners.length; i++) {
    const ok = await lottery.verifyParticipant(id, winners[i], proofs[i]);
    if (!ok) throw new Error(`proof failed for ${winners[i]}`);
  }
  console.log("randomWord:", word.toString());
  console.log("winners:", winners);

  // Find fulfillment tx via event query if possible
  const fulfilledFilter = lottery.filters.RandomnessFulfilled(id);
  let fulfillTx = null;
  const current = await ethers.provider.getBlockNumber();
  // requestDraw was around block 64904848+; search a safe range
  const fromBlock = 64904000;
  try {
    const evs = await lottery.queryFilter(fulfilledFilter, fromBlock, current);
    if (evs.length) {
      fulfillTx = evs[evs.length - 1].transactionHash;
      console.log("fulfill_tx:", fulfillTx, "block:", evs[evs.length - 1].blockNumber);
      console.log("fulfill_requestId:", evs[evs.length - 1].args.requestId.toString());
    }
  } catch (e) {
    console.log("event_query_note:", e.message || String(e));
  }

  const existing = await lottery.getWinners(id);
  let winTxHash = null;
  if (existing.length > 0) {
    console.log("winners already set:", existing);
  } else {
    const tx = await lottery.setWinnersWithProofs(id, winners, proofs);
    console.log("setWinnersWithProofs_tx:", tx.hash);
    const rcpt = await tx.wait(2);
    if (rcpt.status !== 1n && rcpt.status !== 1) throw new Error("setWinners failed");
    winTxHash = tx.hash;
    console.log("setWinners_block:", rcpt.blockNumber);
  }
  const afterWinners = await lottery.getWinners(id);
  const after = await ethers.provider.getBalance(deployer.address);
  const nonce = await ethers.provider.getTransactionCount(deployer.address);
  console.log("onchain_winners:", afterWinners);
  console.log("deployer_balance_eth:", ethers.formatEther(after));
  console.log("deployer_nonce:", nonce);

  let record = {};
  if (fs.existsSync(OUT_PATH)) record = JSON.parse(fs.readFileSync(OUT_PATH, "utf8"));
  record.randomWord = word.toString();
  record.winners = afterWinners;
  record.txs = record.txs || {};
  if (fulfillTx) record.txs.vrfFulfillment = fulfillTx;
  if (winTxHash) record.txs.setWinnersWithProofs = winTxHash;
  record.flowStoppedAt = "setWinnersWithProofs completed (status Drawn, winners set)";
  record.nextSteps = [
    "Optional: organizer can markPrizesDistributed, then wait the 1-hour testnet disputeWindow before refundStake.",
    "Optional: a listed winner / organizer / council may raiseDispute during the shortened 1-hour window.",
  ];
  record.deployerBalanceAfterEth = ethers.formatEther(after);
  record.deployerNonceAfter = nonce;
  fs.writeFileSync(OUT_PATH, JSON.stringify(record, null, 2) + "\n");
  console.log("updated:", OUT_PATH);
}

main().then(()=>process.exit(0)).catch((e)=>{console.error(e);process.exit(1);});
