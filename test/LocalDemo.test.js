const { expect } = require("chai");
const { ethers } = require("hardhat");
const { LotteryBackend } = require("../backend/lotteryBackend");
const { createDemoXClient, getDemoEligibleAddresses, DEMO_POST_ID } = require("../backend/mockParticipants");
const { BindingService, MemoryBindingStore } = require("../backend/bindings");
const { runLocalDemo } = require("../scripts/lib/runLocalDemo");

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
  const XLottery = await ethers.getContractFactory("XLottery");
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
    const { root, proofs } = buildSortedMerkle(addresses);
    expect(root).to.equal(treeData.root);
    expect(proofs[addresses[0]]).to.deep.equal(backend.getProof(treeData.tree, addresses[0]));
    expect(proofs[addresses[1]]).to.deep.equal(backend.getProof(treeData.tree, addresses[1]));
  });
});

/** Mirrors frontend/src/lib/merkle.js so the in-page demo path stays compatible with the contract. */
function buildSortedMerkle(addresses) {
  const unique = [...new Set(addresses.map((a) => ethers.getAddress(a)))].sort();
  const leaf = (address) => ethers.keccak256(ethers.solidityPacked(["address"], [address]));
  const hashPair = (a, b) => {
    const [left, right] = BigInt(a) < BigInt(b) ? [a, b] : [b, a];
    return ethers.keccak256(ethers.concat([left, right]));
  };
  let layer = unique.map(leaf);
  const layers = [layer];
  while (layer.length > 1) {
    const next = [];
    for (let i = 0; i < layer.length; i += 2) {
      if (i + 1 === layer.length) {
        next.push(layer[i]);
      } else {
        next.push(hashPair(layer[i], layer[i + 1]));
      }
    }
    layer = next;
    layers.push(layer);
  }
  const proofs = {};
  for (let leafIndex = 0; leafIndex < unique.length; leafIndex++) {
    const proof = [];
    let index = leafIndex;
    for (let level = 0; level < layers.length - 1; level++) {
      const current = layers[level];
      const pairIndex = index % 2 === 0 ? index + 1 : index - 1;
      if (pairIndex < current.length) {
        proof.push(current[pairIndex]);
      }
      index = Math.floor(index / 2);
    }
    proofs[unique[leafIndex]] = proof;
  }
  return { root: layer[0], proofs, addresses: unique };
}
