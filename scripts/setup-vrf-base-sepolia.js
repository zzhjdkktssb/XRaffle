const { ethers, network } = require("hardhat");
const fs = require("fs");
const path = require("path");

const COORDINATOR_ABI = [
  "function createSubscription() external returns (uint256 subId)",
  "function fundSubscriptionWithNative(uint256 subId) external payable",
  "function getSubscription(uint256 subId) view returns (uint96 balance, uint96 nativeBalance, uint64 reqCount, address owner, address[] consumers)",
  "function addConsumer(uint256 subId, address consumer) external",
  "event SubscriptionCreated(uint256 indexed subId, address owner)",
  "event SubscriptionFundedWithNative(uint256 indexed subId, uint256 oldNativeBalance, uint256 newNativeBalance)",
  "event SubscriptionConsumerAdded(uint256 indexed subId, address consumer)",
];

const FUND_AMOUNT = ethers.parseEther("0.05");
const EXPECTED_COORDINATOR = "0x5C210eF41CD1a72de73bF76eC39637bB0d3d7BEE";

function parseSubId(coordinator, receipt) {
  for (const log of receipt.logs) {
    try {
      const parsed = coordinator.interface.parseLog(log);
      if (parsed && parsed.name === "SubscriptionCreated") {
        return parsed.args.subId;
      }
    } catch {
      // ignore unrelated logs
    }
  }
  throw new Error("SubscriptionCreated event not found in receipt");
}

async function main() {
  const net = await ethers.provider.getNetwork();
  if (net.chainId !== 84532n) {
    throw new Error(`Expected Base Sepolia 84532, got ${net.chainId}`);
  }
  const [deployer] = await ethers.getSigners();
  const coordinatorAddr = process.env.VRF_COORDINATOR || EXPECTED_COORDINATOR;
  if (coordinatorAddr.toLowerCase() !== EXPECTED_COORDINATOR.toLowerCase()) {
    throw new Error(`Refusing unexpected coordinator ${coordinatorAddr}`);
  }

  const before = await ethers.provider.getBalance(deployer.address);
  const nonce = await ethers.provider.getTransactionCount(deployer.address);
  console.log("network:", network.name, "chainId:", net.chainId.toString());
  console.log("deployer:", deployer.address);
  console.log("balance_before_eth:", ethers.formatEther(before));
  console.log("nonce_before:", nonce);
  console.log("coordinator:", coordinatorAddr);
  console.log("fund_amount_eth:", ethers.formatEther(FUND_AMOUNT));

  if (before < FUND_AMOUNT + ethers.parseEther("0.06")) {
    throw new Error(
      `Balance ${ethers.formatEther(before)} ETH is too low to fund 0.05 and keep a gas reserve`
    );
  }

  const coordinator = new ethers.Contract(coordinatorAddr, COORDINATOR_ABI, deployer);

  console.log("\nCreating VRF v2.5 subscription...");
  const createTx = await coordinator.createSubscription();
  console.log("create_tx:", createTx.hash);
  const createReceipt = await createTx.wait(2);
  if (createReceipt.status !== 1n && createReceipt.status !== 1) {
    throw new Error(`createSubscription failed, status=${createReceipt.status} tx=${createTx.hash}`);
  }
  const subId = parseSubId(coordinator, createReceipt);
  console.log("subscription_id:", subId.toString());
  console.log("create_block:", createReceipt.blockNumber);
  console.log("create_gas_used:", createReceipt.gasUsed.toString());

  const subAfterCreate = await coordinator.getSubscription(subId);
  console.log("sub_owner:", subAfterCreate.owner);
  if (subAfterCreate.owner.toLowerCase() !== deployer.address.toLowerCase()) {
    throw new Error("Subscription owner is not the deployer");
  }

  console.log("\nFunding subscription with native ETH...");
  const fundTx = await coordinator.fundSubscriptionWithNative(subId, { value: FUND_AMOUNT });
  console.log("fund_tx:", fundTx.hash);
  const fundReceipt = await fundTx.wait(2);
  if (fundReceipt.status !== 1n && fundReceipt.status !== 1) {
    throw new Error(`fundSubscriptionWithNative failed, status=${fundReceipt.status} tx=${fundTx.hash}`);
  }
  console.log("fund_block:", fundReceipt.blockNumber);
  console.log("fund_gas_used:", fundReceipt.gasUsed.toString());

  const sub = await coordinator.getSubscription(subId);
  const after = await ethers.provider.getBalance(deployer.address);
  console.log("\n=== VRF subscription ready ===");
  console.log("subscription_id:", subId.toString());
  console.log("create_tx:", createTx.hash);
  console.log("fund_tx:", fundTx.hash);
  console.log("sub_owner:", sub.owner);
  console.log("sub_link_balance:", sub.balance.toString());
  console.log("sub_native_balance_eth:", ethers.formatEther(sub.nativeBalance));
  console.log("sub_req_count:", sub.reqCount.toString());
  console.log("sub_consumers:", JSON.stringify(sub.consumers));
  console.log("deployer_balance_after_eth:", ethers.formatEther(after));

  // Local record only. Gitignored. Do not commit. Copy subscriptionId into SUBSCRIPTION_ID.
  // Owner address and balances stay on stdout; they are not written to the file.
  const out = {
    subscriptionId: subId.toString(),
    createTx: createTx.hash,
    fundTx: fundTx.hash,
    coordinator: coordinatorAddr,
  };
  const outPath = path.join(__dirname, "..", "vrf-subscription-base-sepolia.json");
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + "\n");
  console.log("wrote:", outPath);
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
