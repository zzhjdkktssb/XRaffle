const { expect } = require("chai");
const { ethers } = require("hardhat");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { LotteryBackend } = require("../backend/lotteryBackend");
const { BindingService, MemoryBindingStore, mockAuthenticatedXUser } = require("../backend/bindings");

const VRF_MOCK_BASE_FEE = ethers.parseEther("0.1");
const VRF_MOCK_GAS_PRICE = 1_000_000_000n;
const VRF_MOCK_WEI_PER_UNIT_LINK = ethers.parseEther("1");
const VRF_MOCK_FUND = ethers.parseEther("100");

const STATUS = {
  Created: 0,
  Staked: 1,
  SnapshotLocked: 2,
  Drawing: 3,
  Drawn: 4,
  Completed: 5,
  Disputed: 6,
  Compensated: 7,
  Cancelled: 8,
};

async function deployVrfMockAndLottery(owner, options = {}) {
  const { authorizeBackend } = options;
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
  if (subscriptionId === undefined) {
    throw new Error("SubscriptionCreated event not found");
  }

  await mockVRF.connect(owner).fundSubscription(subscriptionId, VRF_MOCK_FUND);

  const XLottery = await ethers.getContractFactory("XLottery");
  const lottery = await XLottery.deploy(await mockVRF.getAddress(), subscriptionId, ethers.ZeroHash);
  await lottery.waitForDeployment();
  await mockVRF.connect(owner).addConsumer(subscriptionId, await lottery.getAddress());

  if (authorizeBackend) {
    await lottery.connect(owner).setAuthorizedBackend(authorizeBackend.address, true);
  }

  return { lottery, mockVRF, subscriptionId };
}

describe("XLottery audit hardening", function () {
  let lottery, mockVRF, owner, organizer, backend, winner, stranger, secondWinner;
  let mockUSDC;
  const prize = () => ethers.parseUnits("100", 6);
  const challengePeriod = 24 * 3600;

  async function runThroughDraw({ winnerCount = 1, setWinners = true, participants } = {}) {
    const lotteryId = Number(await lottery.nextLotteryId());
    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 100;
    await lottery
      .connect(organizer)
      .createLottery("audit", prize(), await mockUSDC.getAddress(), drawTime, winnerCount);

    const helper = new LotteryBackend({
      provider: ethers.provider,
      signer: backend,
      lotteryAddress: await lottery.getAddress(),
    });
    const addresses = participants || (winnerCount === 1 ? [winner.address] : [winner.address, secondWinner.address]);
    const treeData = helper.generateMerkleTree(addresses);

    await lottery.connect(organizer).stakeForLottery(lotteryId);
    await lottery.connect(backend).submitParticipantsRoot(lotteryId, treeData.root);
    await ethers.provider.send("evm_increaseTime", [challengePeriod + 1]);
    await ethers.provider.send("evm_mine");
    await lottery.lockSnapshot(lotteryId);
    await lottery.requestDraw(lotteryId);
    const requestId = await mockVRF.lastRequestId();
    await mockVRF.fulfillRandomWordsWithOverride(requestId, await lottery.getAddress(), [99]);
    if (setWinners) {
      const chosen = addresses.slice(0, winnerCount);
      await lottery.connect(backend).setWinners(lotteryId, chosen);
    }
    return { lotteryId, treeData, addresses, helper };
  }

  beforeEach(async function () {
    [owner, organizer, backend, winner, stranger, secondWinner] = await ethers.getSigners();

    const MockERC20 = await ethers.getContractFactory("MockERC20");
    mockUSDC = await MockERC20.deploy("Mock USDC", "USDC", 6);
    await mockUSDC.waitForDeployment();

    ({ lottery, mockVRF } = await deployVrfMockAndLottery(owner, { authorizeBackend: backend }));

    await mockUSDC.mint(organizer.address, ethers.parseUnits("100000", 6));
    await mockUSDC.connect(organizer).approve(await lottery.getAddress(), ethers.MaxUint256);
    await mockUSDC.mint(winner.address, ethers.parseUnits("10000", 6));
    await mockUSDC.connect(winner).approve(await lottery.getAddress(), ethers.MaxUint256);
    await mockUSDC.mint(stranger.address, ethers.parseUnits("10000", 6));
    await mockUSDC.connect(stranger).approve(await lottery.getAddress(), ethers.MaxUint256);
  });

  it("keeps the stake locked until the dispute window closes after prizes are marked distributed", async function () {
    const { lotteryId } = await runThroughDraw();
    await lottery.connect(organizer).markPrizesDistributed(lotteryId);

    await expect(lottery.connect(organizer).refundStake(lotteryId)).to.be.revertedWith(
      "Dispute window open"
    );
    expect((await lottery.getLottery(lotteryId)).stakeAmount).to.equal(prize());
    expect(await mockUSDC.balanceOf(await lottery.getAddress())).to.equal(prize());

    await ethers.provider.send("evm_increaseTime", [7 * 24 * 3600 + 1]);
    await ethers.provider.send("evm_mine");
    await expect(lottery.connect(organizer).refundStake(lotteryId)).to.emit(lottery, "StakeRefunded");
    expect((await lottery.getLottery(lotteryId)).stakeAmount).to.equal(0);
  });

  it("does not allow a listed winner list to be overwritten", async function () {
    const { lotteryId } = await runThroughDraw();
    await expect(lottery.connect(backend).setWinners(lotteryId, [stranger.address])).to.be.revertedWith(
      "Winners already set"
    );
    expect(await lottery.getWinners(lotteryId)).to.deep.equal([winner.address]);
  });

  it("rejects setWinnersWithProofs for an address that is not in the Merkle snapshot", async function () {
    const { lotteryId, treeData, helper } = await runThroughDraw({ setWinners: false });
    const bogusProof = helper.getProof(treeData.tree, winner.address);
    await expect(
      lottery.connect(backend).setWinnersWithProofs(lotteryId, [stranger.address], [bogusProof])
    ).to.be.revertedWith("Winner not in snapshot");

    const goodProof = helper.getProof(treeData.tree, winner.address);
    await expect(
      lottery.connect(backend).setWinnersWithProofs(lotteryId, [winner.address], [goodProof])
    ).to.emit(lottery, "WinnersDrawn");
    expect(await lottery.getWinners(lotteryId)).to.deep.equal([winner.address]);
  });

  it("blocks proof-less setWinners once requireWinnerProofs is enabled", async function () {
    await lottery.connect(owner).setRequireWinnerProofs(true);
    const { lotteryId, treeData, helper } = await runThroughDraw({ setWinners: false });
    await expect(lottery.connect(backend).setWinners(lotteryId, [winner.address])).to.be.revertedWith(
      "Proofs required"
    );
    const proof = helper.getProof(treeData.tree, winner.address);
    await lottery.connect(backend).setWinnersWithProofs(lotteryId, [winner.address], [proof]);
    expect(await lottery.getWinners(lotteryId)).to.deep.equal([winner.address]);
  });

  it("debits stake when distributing a crypto prize and rejects payouts to a non-winner", async function () {
    const { lotteryId } = await runThroughDraw();
    const payout = ethers.parseUnits("40", 6);

    await expect(
      lottery.connect(stranger).distributeCryptoPrize(lotteryId, winner.address, payout)
    ).to.be.revertedWith("Not authorized");
    await expect(
      lottery.connect(organizer).distributeCryptoPrize(lotteryId, stranger.address, payout)
    ).to.be.revertedWith("Not a listed winner");

    const winnerBefore = await mockUSDC.balanceOf(winner.address);
    await lottery.connect(organizer).distributeCryptoPrize(lotteryId, winner.address, payout);
    expect(await mockUSDC.balanceOf(winner.address)).to.equal(winnerBefore + payout);
    expect((await lottery.getLottery(lotteryId)).stakeAmount).to.equal(prize() - payout);

    await expect(
      lottery.connect(organizer).distributeCryptoPrize(lotteryId, winner.address, prize())
    ).to.be.revertedWith("Insufficient stake");
  });

  it("rejects a zero-bond dispute from a stranger, but allows one after a bond is configured", async function () {
    const { lotteryId } = await runThroughDraw();
    await expect(lottery.connect(stranger).raiseDispute(lotteryId)).to.be.revertedWith(
      "Not eligible to dispute"
    );

    const bond = ethers.parseUnits("3", 6);
    await lottery.connect(owner).setDisputeParams(7 * 24 * 3600, bond, 0);
    await expect(lottery.connect(stranger).raiseDispute(lotteryId)).to.emit(lottery, "DisputeRaised");
    expect((await lottery.disputes(lotteryId)).raiser).to.equal(stranger.address);
    expect((await lottery.disputes(lotteryId)).bond).to.equal(bond);
  });

  it("lets the organizer cancel before the draw and recover the stake", async function () {
    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 3600;
    await lottery
      .connect(organizer)
      .createLottery("cancel-me", prize(), await mockUSDC.getAddress(), drawTime, 1);
    await lottery.connect(organizer).stakeForLottery(0);
    const before = await mockUSDC.balanceOf(organizer.address);

    await expect(lottery.connect(stranger).cancelLottery(0)).to.be.revertedWith("Not authorized");
    await expect(lottery.connect(organizer).cancelLottery(0)).to.emit(lottery, "LotteryCancelled");
    expect((await lottery.getLottery(0)).status).to.equal(STATUS.Cancelled);
    expect(await mockUSDC.balanceOf(organizer.address)).to.equal(before + prize());
  });

  it("cannot cancel after a successful draw, but can cancel a Drawing lottery after the VRF timeout", async function () {
    const { lotteryId } = await runThroughDraw();
    await expect(lottery.connect(organizer).cancelLottery(lotteryId)).to.be.revertedWith("Cannot cancel");

    const stuckId = Number(await lottery.nextLotteryId());
    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 100;
    await lottery
      .connect(organizer)
      .createLottery("stuck", prize(), await mockUSDC.getAddress(), drawTime, 1);
    await lottery.connect(organizer).stakeForLottery(stuckId);
    await lottery.connect(backend).submitParticipantsRoot(stuckId, ethers.keccak256(ethers.toUtf8Bytes("root")));
    await ethers.provider.send("evm_increaseTime", [challengePeriod + 1]);
    await ethers.provider.send("evm_mine");
    await lottery.lockSnapshot(stuckId);
    await lottery.requestDraw(stuckId);
    expect((await lottery.getLottery(stuckId)).status).to.equal(STATUS.Drawing);

    await expect(lottery.connect(organizer).cancelLottery(stuckId)).to.be.revertedWith(
      "VRF timeout not reached"
    );
    await ethers.provider.send("evm_increaseTime", [7 * 24 * 3600 + 1]);
    await ethers.provider.send("evm_mine");
    const before = await mockUSDC.balanceOf(organizer.address);
    await expect(lottery.connect(organizer).cancelLottery(stuckId)).to.emit(lottery, "LotteryCancelled");
    expect((await lottery.getLottery(stuckId)).status).to.equal(STATUS.Cancelled);
    expect(await mockUSDC.balanceOf(organizer.address)).to.equal(before + prize());
  });

  it("rejects staking with a fee-on-transfer token so the 100% collateral is actually received", async function () {
    const FeeToken = await ethers.getContractFactory("FeeOnTransferERC20");
    const feeToken = await FeeToken.deploy(100); // 1%
    await feeToken.waitForDeployment();
    await feeToken.mint(organizer.address, ethers.parseUnits("10000", 6));
    await feeToken.connect(organizer).approve(await lottery.getAddress(), ethers.MaxUint256);

    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 3600;
    await lottery
      .connect(organizer)
      .createLottery("fee", prize(), await feeToken.getAddress(), drawTime, 1);
    await expect(lottery.connect(organizer).stakeForLottery(0)).to.be.revertedWith(
      "Fee-on-transfer tokens not supported"
    );
    expect((await lottery.getLottery(0)).status).to.equal(STATUS.Created);
    expect((await lottery.getLottery(0)).stakeAmount).to.equal(0);
  });

  it("lets the authorized backend overwrite the participants root before lock and reset the challenge clock", async function () {
    // Documented trust-model behavior, not a bug to "fix" without a product change:
    // submitParticipantsRoot does not change status, so a trusted backend can replace the tree
    // and snapshotTime until someone calls lockSnapshot.
    const lotteryId = Number(await lottery.nextLotteryId());
    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 100;
    await lottery
      .connect(organizer)
      .createLottery("root-overwrite", prize(), await mockUSDC.getAddress(), drawTime, 1);
    await lottery.connect(organizer).stakeForLottery(lotteryId);

    const helper = new LotteryBackend({
      provider: ethers.provider,
      signer: backend,
      lotteryAddress: await lottery.getAddress(),
    });
    const first = helper.generateMerkleTree([winner.address]);
    await lottery.connect(backend).submitParticipantsRoot(lotteryId, first.root);
    const firstTime = (await lottery.getLottery(lotteryId)).snapshotTime;

    await ethers.provider.send("evm_increaseTime", [60]);
    await ethers.provider.send("evm_mine");

    const second = helper.generateMerkleTree([secondWinner.address]);
    await lottery.connect(backend).submitParticipantsRoot(lotteryId, second.root);
    const after = await lottery.getLottery(lotteryId);
    expect(after.participantsRoot).to.equal(second.root);
    expect(after.snapshotTime).to.be.greaterThan(firstTime);
    expect(after.status).to.equal(STATUS.Staked);
  });

});

describe("Backend audit hardening", function () {
  it("rejects a bind message signed for a different chain or after expiry", async function () {
    const [user] = await ethers.getSigners();
    const local = new BindingService(new MemoryBindingStore(), { chainId: 31337 });
    const userOne = mockAuthenticatedXUser("1", { subscription_type: "Premium" });
    const { message } = local.createMessage({ address: user.address, authenticatedUser: userOne });
    expect(message).to.match(/chainId: 31337/);
    const signature = await user.signMessage(message);
    expect(local.bind({ message, signature, authenticatedUser: userOne }).xUserId).to.equal("1");

    const foreign = new BindingService(new MemoryBindingStore(), { chainId: 84532 });
    const userTwo = mockAuthenticatedXUser("2", { subscription_type: "Premium" });
    const { message: otherMsg } = foreign.createMessage({
      address: user.address,
      authenticatedUser: userTwo,
    });
    const otherSig = await user.signMessage(otherMsg);
    expect(() => local.bind({ message: otherMsg, signature: otherSig, authenticatedUser: userTwo })).to.throw(
      "Bind message chainId mismatch"
    );

    const expired = new BindingService(new MemoryBindingStore(), { chainId: 31337 });
    const userThree = mockAuthenticatedXUser("3", { subscription_type: "Premium" });
    const { message: oldMsg } = expired.createMessage({
      address: user.address,
      authenticatedUser: userThree,
      expiresAt: Math.floor(Date.now() / 1000) - 10,
    });
    const oldSig = await user.signMessage(oldMsg);
    expect(() => expired.bind({ message: oldMsg, signature: oldSig, authenticatedUser: userThree })).to.throw(
      "Bind message expired"
    );
  });

  it("can finalize winners from a persisted snapshot after the backend process is recreated", async function () {
    const [owner, organizer, backendSigner, alice, bob] = await ethers.getSigners();
    const MockERC20 = await ethers.getContractFactory("MockERC20");
    const mockUSDC = await MockERC20.deploy("Mock USDC", "USDC", 6);
    await mockUSDC.waitForDeployment();
    await mockUSDC.mint(organizer.address, ethers.parseUnits("10000", 6));

    const { lottery, mockVRF } = await deployVrfMockAndLottery(owner, {
      authorizeBackend: backendSigner,
    });
    await mockUSDC.connect(organizer).approve(await lottery.getAddress(), ethers.MaxUint256);

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-lottery-snap-"));
    const snapPath = path.join(dir, "snapshots.json");
    const bindings = new BindingService(new MemoryBindingStore(), { chainId: 31337 });
    const xClient = {
      async fetchInteractions() {
        return [
          { id: "alice", username: "alice", verified: true, verified_type: "blue" },
          { id: "bob", username: "bob", verified: true, verified_type: "blue" },
        ];
      },
    };

    for (const [xUserId, signer] of [
      ["alice", alice],
      ["bob", bob],
    ]) {
      const authenticatedUser = mockAuthenticatedXUser(xUserId, { subscription_type: "Premium", username: xUserId });
      const { message } = bindings.createMessage({ address: signer.address, authenticatedUser });
      bindings.bind({ message, signature: await signer.signMessage(message), authenticatedUser });
    }

    const first = new LotteryBackend({
      provider: ethers.provider,
      signer: backendSigner,
      lotteryAddress: await lottery.getAddress(),
      bindings,
      xClient,
      snapshotsPath: snapPath,
    });

    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 100;
    await lottery
      .connect(organizer)
      .createLottery("persist", ethers.parseUnits("100", 6), await mockUSDC.getAddress(), drawTime, 1);
    await lottery.connect(organizer).stakeForLottery(0);
    await first.snapshotAndSubmit(0, "persist", "retweeted_by");

    await ethers.provider.send("evm_increaseTime", [25 * 3600]);
    await ethers.provider.send("evm_mine");
    await lottery.lockSnapshot(0);
    await lottery.requestDraw(0);
    const requestId = await mockVRF.lastRequestId();
    await mockVRF.fulfillRandomWordsWithOverride(requestId, await lottery.getAddress(), [777n]);

    // Recreate the backend as if the process had restarted; only the snapshot file remains.
    const restarted = new LotteryBackend({
      provider: ethers.provider,
      signer: backendSigner,
      lotteryAddress: await lottery.getAddress(),
      bindings,
      xClient,
      snapshotsPath: snapPath,
    });
    expect(restarted.snapshots.size).to.equal(1);
    expect(restarted.snapshots.get("0").addresses).to.have.members([alice.address, bob.address]);

    const result = await restarted.finalizeDraw(0, { timeoutMs: 5_000, pollMs: 100 });
    const word = await lottery.lotteryRandomWord(0);
    expect(result.randomWord).to.equal(word);
    const expected = restarted.selectWinners(
      [alice.address, bob.address],
      word,
      1
    );
    expect(await lottery.getWinners(0)).to.deep.equal(expected);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
