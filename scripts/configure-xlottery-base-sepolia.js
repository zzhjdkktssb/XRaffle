const { ethers, network } = require("hardhat");

const COORDINATOR_ABI = [
  "function addConsumer(uint256 subId, address consumer) external",
  "function getSubscription(uint256 subId) view returns (uint96 balance, uint96 nativeBalance, uint64 reqCount, address owner, address[] consumers)",
  "event SubscriptionConsumerAdded(uint256 indexed subId, address consumer)",
];

const LOTTERY = "0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB";
const EXPECTED_COORDINATOR = "0x5C210eF41CD1a72de73bF76eC39637bB0d3d7BEE";
const EXPECTED_KEYHASH = "0x9e1344a1247c8a1785d0a4681a27152bffdb43666ae5bf7d14d24a5efd44bf71";
const SUB_ID = process.env.SUBSCRIPTION_ID;

async function main() {
  const net = await ethers.provider.getNetwork();
  if (net.chainId !== 84532n) {
    throw new Error(`Expected Base Sepolia 84532, got ${net.chainId}`);
  }
  const [deployer] = await ethers.getSigners();
  console.log("network:", network.name, "chainId:", net.chainId.toString());
  console.log("deployer:", deployer.address);
  console.log("lottery:", LOTTERY);
  console.log("subscription_id:", SUB_ID);

  const code = await ethers.provider.getCode(LOTTERY);
  if (!code || code === "0x" || code === "0x0") {
    throw new Error("XLottery has no bytecode at the expected address");
  }
  console.log("bytecode_bytes:", (code.length - 2) / 2);

  const lottery = await ethers.getContractAt("XLottery", LOTTERY, deployer);
  const owner = await lottery.owner();
  const coordinator = await lottery.s_vrfCoordinator();
  const keyHash = await lottery.keyHash();
  const subId = await lottery.subscriptionId();
  const nativeBefore = await lottery.nativePayment();
  console.log("owner:", owner);
  console.log("s_vrfCoordinator:", coordinator);
  console.log("keyHash:", keyHash);
  console.log("subscriptionId:", subId.toString());
  console.log("nativePayment_before:", nativeBefore);

  if (owner.toLowerCase() !== deployer.address.toLowerCase()) {
    throw new Error("Owner is not the deployer");
  }
  if (coordinator.toLowerCase() !== EXPECTED_COORDINATOR.toLowerCase()) {
    throw new Error("Coordinator mismatch");
  }
  if (keyHash.toLowerCase() !== EXPECTED_KEYHASH.toLowerCase()) {
    throw new Error("Key hash mismatch");
  }
  if (subId.toString() !== SUB_ID) {
    throw new Error("Subscription ID on contract does not match env");
  }

  const vrf = new ethers.Contract(EXPECTED_COORDINATOR, COORDINATOR_ABI, deployer);

  console.log("\nAdding XLottery as VRF consumer...");
  const addTx = await vrf.addConsumer(SUB_ID, LOTTERY);
  console.log("add_consumer_tx:", addTx.hash);
  const addReceipt = await addTx.wait(2);
  if (addReceipt.status !== 1n && addReceipt.status !== 1) {
    throw new Error(`addConsumer failed, status=${addReceipt.status} tx=${addTx.hash}`);
  }
  console.log("add_consumer_block:", addReceipt.blockNumber);
  console.log("add_consumer_gas_used:", addReceipt.gasUsed.toString());

  const sub = await vrf.getSubscription(SUB_ID);
  console.log("sub_owner:", sub.owner);
  console.log("sub_native_balance_eth:", ethers.formatEther(sub.nativeBalance));
  console.log("sub_consumers:", JSON.stringify(sub.consumers));
  const added = sub.consumers.some((c) => c.toLowerCase() === LOTTERY.toLowerCase());
  if (!added) {
    throw new Error("Consumer was not present on subscription after addConsumer");
  }

  let setNativeTxHash = null;
  if (nativeBefore === true) {
    console.log("\nnativePayment already true; skipping setNativePayment");
  } else {
    console.log("\nCalling setNativePayment(true)...");
    const setTx = await lottery.setNativePayment(true);
    console.log("set_native_payment_tx:", setTx.hash);
    const setReceipt = await setTx.wait(2);
    if (setReceipt.status !== 1n && setReceipt.status !== 1) {
      throw new Error(`setNativePayment failed, status=${setReceipt.status} tx=${setTx.hash}`);
    }
    setNativeTxHash = setTx.hash;
    console.log("set_native_payment_block:", setReceipt.blockNumber);
    console.log("set_native_payment_gas_used:", setReceipt.gasUsed.toString());
  }

  const nativeAfter = await lottery.nativePayment();
  const after = await ethers.provider.getBalance(deployer.address);
  console.log("\n=== Configure complete ===");
  console.log("lottery:", LOTTERY);
  console.log("add_consumer_tx:", addTx.hash);
  console.log("set_native_payment_tx:", setNativeTxHash);
  console.log("nativePayment:", nativeAfter);
  console.log("deployer_balance_after_eth:", ethers.formatEther(after));
  if (nativeAfter !== true) {
    throw new Error("nativePayment is not true after configuration");
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
