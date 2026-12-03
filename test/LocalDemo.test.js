const { expect } = require("chai");
const { ethers } = require("hardhat");
const { buildStandardTree } = require("../backend/merkle");
const { LotteryBackend } = require("../backend/lotteryBackend");
const { createDemoXClient, getDemoEligibleAddresses, DEMO_POST_ID } = require("../backend/mockParticipants");
const { BindingService, MemoryBindingStore } = require("../backend/bindings");
const { runLocalDemo } = require("../scripts/lib/runLocalDemo");
const { getXLotteryFactory } = require("../scripts/lib/linkXLottery");

const VRF_MOCK_BASE_FEE = ethers.parseEther("0.1");
const VRF_MOCK_GAS_PRICE = 1_000_000_000n;
const VRF_MOCK_WEI_PER_UNIT_LINK = ethers.parseEther("1");
const VRF_MOCK_FUND = ethers.parseEther("100");

async function deployStack(owner, backendSigner) {
  const MockVRF = await ethers.getContractFactory("MockVRFCoordinator");
  const mockVRF = await MockVRF.deploy(VRF_MOCK_BASE_FEE, VRF_MOCK_GAS_PRICE, VRF_MOCK_WEI_PER_UNIT_LINK);
  await mockVRF.waitForDeployment();
  const subTx = await mockVRF.connect(owner).createSubscription();
  const subReceipt = await subTx.wait();
  let subscriptionId;
  for (const log of subReceipt.logs) {
    try {
      const parsed = mockVRF.interface.parseLog(log);
      if (parsed && parsed.name === "SubscriptionCreated") {
        subscriptionId = parsed.args.subId;
        break;
      }
    } catch {
      // ignore
    }
  }
  await mockVRF.connect(owner).fundSubscription(subscriptionId, VRF_MOCK_FUND);
  const XLottery = await getXLotteryFactory();
  const lottery = await XLottery.deploy(await mockVRF.getAddress(), subscriptionId, ethers.ZeroHash);
  await lottery.waitForDeployment();
  await mockVRF.connect(owner).addConsumer(subscriptionId, await lottery.getAddress());
  await lottery.connect(owner).setAuthorizedBackend(backendSigner.address, true);
  return { lottery, mockVRF };
}

describe("Local mock X demo path", function () {
  it("filters mock Premium users from /users/me binds and finishes a draw without an X bearer token", async function () {
    const signers = await ethers.getSigners();
    const [owner, , ,] = signers;
    const MockERC20 = await ethers.getContractFactory("MockERC20");
    const mockUSDC = await MockERC20.deploy("Mock USDC", "USDC", 6);
    await mockUSDC.waitForDeployment();
    await mockUSDC.mint(owner.address, ethers.parseUnits("10000", 6));

    const { lottery, mockVRF } = await deployStack(owner, owner);
    await mockUSDC.connect(owner).approve(await lottery.getAddress(), ethers.MaxUint256);

    const result = await runLocalDemo({
      ethers,
      provider: ethers.provider,
      signers,
      lottery,
      mockVrf: mockVRF,
      stakeToken: await mockUSDC.getAddress(),
      createIfNeeded: true,
      postId: DEMO_POST_ID,
    });

    expect(result.eligible).to.have.members(getDemoEligibleAddresses());
    expect(result.eligible).to.have.length(2);
    expect(result.rejected.map((row) => `${row.xUserId}:${row.reason}`)).to.include("cara:not_premium");
    expect(result.rejected.map((row) => `${row.xUserId}:${row.reason}`)).to.include("dave:unbound");
    expect(result.winners).to.have.length(1);
    expect(getDemoEligibleAddresses()).to.include(result.winners[0]);
    expect((await lottery.getLottery(result.lotteryId)).status).to.equal(4);
    expect(await lottery.getWinners(result.lotteryId)).to.deep.equal(result.winners);
    expect(await lottery.lotteryRandomWord(result.lotteryId)).to.equal(result.randomWord);
  });

  it("builds the same Merkle root and proofs as the backend helper", async function () {
    const addresses = getDemoEligibleAddresses();
    const backend = new LotteryBackend({
      provider: ethers.provider,
      signer: (await ethers.getSigners())[0],
      lotteryAddress: "0x0000000000000000000000000000000000000001",
      bindings: new BindingService(new MemoryBindingStore(), { chainId: 31337 }),
      xClient: createDemoXClient(),
    });
    const treeData = backend.generateMerkleTree(addresses);
    const again = buildStandardTree(addresses);
    expect(again.root).to.equal(treeData.root);
    expect(again.proofs[0]).to.deep.equal(backend.getProof(treeData, again.addresses[0]));
    expect(again.proofs[1]).to.deep.equal(backend.getProof(treeData, again.addresses[1]));
  });
});
