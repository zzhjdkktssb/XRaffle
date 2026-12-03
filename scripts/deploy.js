const { ethers, network } = require("hardhat");
const { getXLotteryFactory } = require("./lib/linkXLottery");

/**
 * Official Base Sepolia Chainlink VRF v2.5 parameters.
 * Source (re-verified 2026-11-28):
 *   https://docs.chain.link/vrf/v2-5/supported-networks
 *
 * XLottery now inherits VRFConsumerBaseV2Plus and requests randomness with
 * VRFV2PlusClient.RandomWordsRequest (uint256 subId + extraArgs.nativePayment).
 * Migration notes: https://docs.chain.link/vrf/v2-5/migration-from-v2
 */
const BASE_SEPOLIA_VRF_V25 = {
  coordinator: "0x5C210eF41CD1a72de73bF76eC39637bB0d3d7BEE",
  // 30 gwei gas lane
  keyHash: "0x9e1344a1247c8a1785d0a4681a27152bffdb43666ae5bf7d14d24a5efd44bf71",
  linkToken: "0xE4aB69C077896252FAFBD49EFD26B5D171A32410",
  chainId: 84532n,
};

const LOCAL_VRF_MOCK = {
  baseFee: ethers.parseEther("0.1"),
  gasPrice: 1_000_000_000n,
  weiPerUnitLink: ethers.parseEther("1"),
  fundAmount: ethers.parseEther("100"),
};

async function createAndFundLocalSubscription(mockVrf, consumerAddress) {
  const tx = await mockVrf.createSubscription();
  const receipt = await tx.wait();
  let subscriptionId;
  for (const log of receipt.logs) {
    try {
      const parsed = mockVrf.interface.parseLog(log);
      if (parsed && parsed.name === "SubscriptionCreated") {
        subscriptionId = parsed.args.subId;
        break;
      }
    } catch {
      // ignore
    }
  }
  if (subscriptionId === undefined) {
    throw new Error("Local mock did not emit SubscriptionCreated");
  }
  await mockVrf.fundSubscription(subscriptionId, LOCAL_VRF_MOCK.fundAmount);
  await mockVrf.addConsumer(subscriptionId, consumerAddress);
  return subscriptionId;
}

async function main() {
  const signers = await ethers.getSigners();
  if (signers.length === 0) {
    throw new Error(
      "No deployer account. Create a .env from .env.example and set PRIVATE_KEY, then retry."
    );
  }

  const [deployer] = signers;
  const net = await ethers.provider.getNetwork();
  const isLocal = net.chainId === 31337n;

  console.log("Network:", network.name, "chainId:", net.chainId.toString());
  console.log("Deploying with account:", deployer.address);
  console.log("Account balance:", (await ethers.provider.getBalance(deployer.address)).toString());

  let vrfCoordinator = process.env.VRF_COORDINATOR;
  let subscriptionId = process.env.SUBSCRIPTION_ID;
  let keyHash = process.env.KEY_HASH;
  let mockVrfAddress;
  let mockUsdcAddress;
  let mockVrf;

  if (isLocal) {
    const MockVRF = await ethers.getContractFactory("MockVRFCoordinator");
    mockVrf = await MockVRF.deploy(
      LOCAL_VRF_MOCK.baseFee,
      LOCAL_VRF_MOCK.gasPrice,
      LOCAL_VRF_MOCK.weiPerUnitLink
    );
    await mockVrf.waitForDeployment();
    mockVrfAddress = await mockVrf.getAddress();
    vrfCoordinator = mockVrfAddress;
    keyHash = keyHash || ethers.ZeroHash;
    // Subscription is created after XLottery is deployed so the consumer can be added.
    subscriptionId = subscriptionId || "1";
    console.log("\n[Local] MockVRFCoordinator (VRF v2.5 mock) deployed to:", mockVrfAddress);

    const MockERC20 = await ethers.getContractFactory("MockERC20");
    const mockUsdc = await MockERC20.deploy("Mock USDC", "USDC", 6);
    await mockUsdc.waitForDeployment();
    mockUsdcAddress = await mockUsdc.getAddress();
    console.log("[Local] Mock USDC deployed to:", mockUsdcAddress);
  } else {
    if (net.chainId === BASE_SEPOLIA_VRF_V25.chainId) {
      vrfCoordinator = vrfCoordinator || BASE_SEPOLIA_VRF_V25.coordinator;
      keyHash = keyHash || BASE_SEPOLIA_VRF_V25.keyHash;
      console.log("\nUsing official Base Sepolia VRF v2.5 coordinator/keyHash defaults.");
      console.log("LINK token (for funding a v2.5 subscription):", BASE_SEPOLIA_VRF_V25.linkToken);
    }
    if (!vrfCoordinator || !keyHash || !subscriptionId) {
      throw new Error(
        "Missing VRF_COORDINATOR, KEY_HASH, or SUBSCRIPTION_ID. " +
          "For Base Sepolia, create a VRF v2.5 subscription at https://vrf.chain.link/base-sepolia " +
          "and set SUBSCRIPTION_ID (coordinator and keyHash can fall back to the official v2.5 values)."
      );
    }
  }

  console.log("\nVRF Config:");
  console.log("  Coordinator:", vrfCoordinator);
  console.log("  Subscription ID (pre-deploy):", subscriptionId);
  console.log("  Key Hash:", keyHash);
  console.log("  Request style: VRF v2.5 RandomWordsRequest (nativePayment default: false / LINK)");

  const XLottery = await getXLotteryFactory();
  console.log("XLotteryLogic:", XLottery.logicAddress);
  const lottery = await XLottery.deploy(vrfCoordinator, subscriptionId, keyHash);
  await lottery.waitForDeployment();
  const lotteryAddress = await lottery.getAddress();
  const deployTx = lottery.deploymentTransaction();

  if (isLocal && mockVrf) {
    const localSubId = await createAndFundLocalSubscription(mockVrf, lotteryAddress);
    await lottery.setSubscriptionId(localSubId);
    subscriptionId = localSubId.toString();
    console.log("[Local] Created and funded mock subscription:", subscriptionId);
    console.log("[Local] Added XLottery as consumer and updated subscriptionId.");
    if (mockUsdcAddress) {
      await (await lottery.setStakeTokenAllowed(mockUsdcAddress, true)).wait();
      console.log("[Local] Allowed mock USDC as a stake token.");
    }
  }

  console.log("\n=== Deployment Summary ===");
  console.log("Network Chain ID:", net.chainId.toString());
  console.log("XLottery:", lotteryAddress);
  if (deployTx && deployTx.hash) {
    console.log("Deploy tx:", deployTx.hash);
  }
  console.log("Deployer:", deployer.address);
  console.log("VRF version: v2.5 (VRFConsumerBaseV2Plus)");
  console.log("Subscription ID:", subscriptionId);
  if (mockVrfAddress) console.log("MockVRFCoordinator:", mockVrfAddress);
  if (mockUsdcAddress) console.log("MockUSDC:", mockUsdcAddress);

  if (!isLocal) {
    console.log("\nNext steps (testnet):");
    console.log("1. Open https://vrf.chain.link/base-sepolia and add this contract as a Consumer.");
    console.log("2. Fund the VRF subscription with test LINK (https://faucets.chain.link/base-sepolia).");
    console.log("   To pay with test ETH instead, fund the native balance and call setNativePayment(true).");
    console.log("3. Call setAuthorizedBackend(backendAddress, true) from the deployer.");
    console.log("4. For a short test, consider setChallengePeriod(...) — default is 24 hours.");
  } else {
    console.log("\nNext steps (local): after requestDraw, call mock fulfillRandomWordsWithOverride.");
    console.log("Run the test suite with: npx hardhat test");
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
