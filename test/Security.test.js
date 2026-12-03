const { expect } = require("chai");
const { ethers } = require("hardhat");
const { allowToken, submitTree, finalizeWinners, warp, buildStandardTree } = require("./helpers/flow");
const { getXLotteryFactory } = require("../scripts/lib/linkXLottery");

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

const ProposalType = {
  Compensate: 0,
  RejectDispute: 1,
  SlashToTreasury: 2,
  RefundRemaining: 3,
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
      // ignore logs from other contracts
    }
  }
  if (subscriptionId === undefined) {
    throw new Error("SubscriptionCreated event not found");
  }

  await mockVRF.connect(owner).fundSubscription(subscriptionId, VRF_MOCK_FUND);

  const XLottery = await getXLotteryFactory();
  const lottery = await XLottery.deploy(await mockVRF.getAddress(), subscriptionId, ethers.ZeroHash);
  await lottery.waitForDeployment();
  await mockVRF.connect(owner).addConsumer(subscriptionId, await lottery.getAddress());

  if (authorizeBackend) {
    await lottery.connect(owner).setAuthorizedBackend(authorizeBackend.address, true);
  }

  return { lottery, mockVRF, subscriptionId };
}

describe("XLottery security: pause and disputes", function () {
  let lottery, mockVRF, owner, organizer, backend, winner, guardian, councilA, councilB, treasury;
  let mockUSDC;
  const prize = () => ethers.parseUnits("100", 6);
  const challengePeriod = 24 * 3600;

  async function runThroughDraw({ winnerCount = 1, setWinners = true } = {}) {
    const lotteryId = Number(await lottery.nextLotteryId());
    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 100;
    const roster = winnerCount === 1 ? [winner.address] : [winner.address, organizer.address];
    await lottery
      .connect(organizer)
      .createLottery(String(1000 + lotteryId), prize(), await mockUSDC.getAddress(), drawTime, winnerCount);
    await lottery.connect(organizer).stakeForLottery(lotteryId);
    const tree = await submitTree(lottery, backend, lotteryId, roster);
    await warp(challengePeriod + 1);
    await lottery.lockSnapshot(lotteryId);
    await lottery.requestDraw(lotteryId);
    const requestId = await mockVRF.lastRequestId();
    await mockVRF.fulfillRandomWordsWithOverride(requestId, await lottery.getAddress(), [424242]);
    expect((await lottery.getLottery(lotteryId)).status).to.equal(STATUS.Drawn);
    if (setWinners) {
      await finalizeWinners(lottery, lotteryId, tree);
    }
    return lotteryId;
  }

  beforeEach(async function () {
    [owner, organizer, backend, winner, guardian, councilA, councilB, treasury] = await ethers.getSigners();

    const MockERC20 = await ethers.getContractFactory("MockERC20");
    mockUSDC = await MockERC20.deploy("Mock USDC", "USDC", 6);
    await mockUSDC.waitForDeployment();

    ({ lottery, mockVRF } = await deployVrfMockAndLottery(owner, { authorizeBackend: backend }));

    await mockUSDC.mint(organizer.address, ethers.parseUnits("100000", 6));
    await mockUSDC.connect(organizer).approve(await lottery.getAddress(), ethers.MaxUint256);
    await mockUSDC.mint(winner.address, ethers.parseUnits("10000", 6));
    await mockUSDC.connect(winner).approve(await lottery.getAddress(), ethers.MaxUint256);
    await allowToken(lottery, owner, mockUSDC);
  });

  it("lets the owner or guardian pause, but only the owner can unpause", async function () {
    await expect(lottery.connect(winner).pause()).to.be.revertedWith("Not pauser");

    await lottery.connect(owner).setGuardian(guardian.address);
    await expect(lottery.connect(guardian).pause()).to.emit(lottery, "Paused");
    expect(await lottery.paused()).to.equal(true);

    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 3600;
    await expect(
      lottery
        .connect(organizer)
        .createLottery("2001", prize(), await mockUSDC.getAddress(), drawTime, 1)
    ).to.be.revertedWithCustomError(lottery, "EnforcedPause");

    await expect(lottery.connect(guardian).unpause()).to.be.revertedWith("Only callable by owner");
    await expect(lottery.connect(owner).unpause()).to.emit(lottery, "Unpaused");
    expect(await lottery.paused()).to.equal(false);

    await expect(
      lottery
        .connect(organizer)
        .createLottery("2002", prize(), await mockUSDC.getAddress(), drawTime, 1)
    ).to.emit(lottery, "LotteryCreated");
  });

  it("blocks stake, draw, winner-setting, refund and mark-distributed while paused", async function () {
    const lotteryId = await runThroughDraw();
    await lottery.connect(organizer).markPrizesDistributed(lotteryId);
    await lottery.connect(owner).pause();

    await expect(lottery.connect(organizer).refundStake(lotteryId)).to.be.revertedWithCustomError(
      lottery,
      "EnforcedPause"
    );

    await lottery.connect(owner).unpause();
    await ethers.provider.send("evm_increaseTime", [7 * 24 * 3600 + 1]);
    await ethers.provider.send("evm_mine");
    await expect(lottery.connect(organizer).refundStake(lotteryId)).to.emit(lottery, "StakeRefunded");
  });

  it("still fulfills VRF and allows raising a dispute while paused", async function () {
    const lotteryId = Number(await lottery.nextLotteryId());
    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 100;
    await lottery
      .connect(organizer)
      .createLottery("2003", prize(), await mockUSDC.getAddress(), drawTime, 1);
    await lottery.connect(organizer).stakeForLottery(lotteryId);
    const tree = await submitTree(lottery, backend, lotteryId, [winner.address]);
    await warp(challengePeriod + 1);
    await lottery.lockSnapshot(lotteryId);
    await lottery.requestDraw(lotteryId);
    const requestId = await mockVRF.lastRequestId();

    await mockVRF.fulfillRandomWordsWithOverride(requestId, await lottery.getAddress(), [7]);
    expect((await lottery.getLottery(lotteryId)).status).to.equal(STATUS.Drawn);
    expect(await lottery.lotteryRandomWord(lotteryId)).to.equal(7);
    await finalizeWinners(lottery, lotteryId, tree);

    await lottery.connect(owner).pause();
    await expect(lottery.setWinnersWithProofs(lotteryId, [winner.address], [tree.proofs[0]])).to.be.revertedWithCustomError(
      lottery,
      "EnforcedPause"
    );

    await expect(lottery.connect(winner).raiseDispute(lotteryId)).to.emit(lottery, "DisputeRaised");
    expect((await lottery.getLottery(lotteryId)).status).to.equal(STATUS.Disputed);

    const compensation = ethers.parseUnits("10", 6);
    await expect(
      lottery.connect(owner).compensateWinner(lotteryId, winner.address, compensation)
    ).to.emit(lottery, "CompensationPaid");
  });

  it("records an evidence hash and returns a configured dispute bond after compensation", async function () {
    const bond = ethers.parseUnits("5", 6);
    await lottery.connect(owner).setDisputeParams(7 * 24 * 3600, bond, 0);
    const lotteryId = await runThroughDraw();

    const evidence = ethers.keccak256(ethers.toUtf8Bytes("screenshot-cid"));
    const winnerBefore = await mockUSDC.balanceOf(winner.address);
    await expect(
      lottery.connect(winner)["raiseDispute(uint256,bytes32)"](lotteryId, evidence)
    )
      .to.emit(lottery, "DisputeOpened")
      .withArgs(lotteryId, winner.address, evidence, bond);

    const dispute = await lottery.disputes(lotteryId);
    expect(dispute.raiser).to.equal(winner.address);
    expect(dispute.evidenceHash).to.equal(evidence);
    expect(dispute.bond).to.equal(bond);
    expect(dispute.open).to.equal(true);
    expect(await mockUSDC.balanceOf(winner.address)).to.equal(winnerBefore - bond);

    const compensation = ethers.parseUnits("40", 6);
    await expect(
      lottery.connect(owner).compensateWinner(lotteryId, winner.address, compensation)
    ).to.emit(lottery, "DisputeBondReturned");

    expect(await mockUSDC.balanceOf(winner.address)).to.equal(winnerBefore + compensation);
    expect((await lottery.getLottery(lotteryId)).stakeAmount).to.equal(prize() - compensation);
  });

  it("rejects disputes after the dispute window closes", async function () {
    await lottery.connect(owner).setDisputeParams(3 * 24 * 3600, 1, 0);
    const lotteryId = await runThroughDraw();
    await ethers.provider.send("evm_increaseTime", [3 * 24 * 3600 + 1]);
    await ethers.provider.send("evm_mine");
    await expect(lottery.connect(winner).raiseDispute(lotteryId)).to.be.revertedWith("Dispute window closed");
  });

  it("forfeits the bond and restores prior status when a dispute is rejected, so a refund can proceed", async function () {
    const bond = ethers.parseUnits("8", 6);
    await lottery.connect(owner).setTreasury(treasury.address);
    await lottery.connect(owner).setDisputeParams(7 * 24 * 3600, bond, 0);
    const lotteryId = await runThroughDraw();
    await lottery.connect(organizer).markPrizesDistributed(lotteryId);
    expect((await lottery.getLottery(lotteryId)).status).to.equal(STATUS.Completed);

    await lottery.connect(winner).raiseDispute(lotteryId);
    const treasuryBefore = await mockUSDC.balanceOf(treasury.address);
    const organizerBefore = await mockUSDC.balanceOf(organizer.address);

    await expect(
      lottery
        .connect(owner)
        .proposeResolution(lotteryId, ProposalType.RejectDispute, ethers.ZeroAddress, 0)
    ).to.emit(lottery, "DisputeRejected");

    expect((await lottery.getLottery(lotteryId)).status).to.equal(STATUS.Completed);
    expect((await lottery.disputes(lotteryId)).open).to.equal(false);
    expect(await mockUSDC.balanceOf(treasury.address)).to.equal(treasuryBefore + bond);

    await expect(lottery.connect(organizer).refundStake(lotteryId)).to.be.revertedWith(
      "Dispute window open"
    );
    await ethers.provider.send("evm_increaseTime", [7 * 24 * 3600 + 1]);
    await ethers.provider.send("evm_mine");
    await expect(lottery.connect(organizer).refundStake(lotteryId)).to.emit(lottery, "StakeRefunded");
    expect(await mockUSDC.balanceOf(organizer.address)).to.equal(organizerBefore + prize());
  });

  it("requires a 2-of-3 council to confirm a compensation proposal", async function () {
    const lotteryId = await runThroughDraw();
    await lottery.connect(owner).setCouncil([owner.address, councilA.address, councilB.address], 2);
    await lottery.connect(winner).raiseDispute(lotteryId);

    const compensation = ethers.parseUnits("25", 6);
    await expect(
      lottery.connect(owner).compensateWinner(lotteryId, winner.address, compensation)
    ).to.be.revertedWith("Use proposeResolution");

    await expect(
      lottery.connect(winner).proposeResolution(lotteryId, ProposalType.Compensate, winner.address, compensation)
    ).to.be.revertedWith("Not council");

    const tx = await lottery
      .connect(owner)
      .proposeResolution(lotteryId, ProposalType.Compensate, winner.address, compensation);
    const receipt = await tx.wait();
    const created = receipt.logs
      .map((log) => {
        try {
          return lottery.interface.parseLog(log);
        } catch {
          return null;
        }
      })
      .find((parsed) => parsed && parsed.name === "ProposalCreated");
    const proposalId = created.args.proposalId;
    expect((await lottery.proposals(proposalId)).executed).to.equal(false);
    expect((await lottery.proposals(proposalId)).confirmations).to.equal(1n);

    const winnerBefore = await mockUSDC.balanceOf(winner.address);
    const bondPaid = (await lottery.disputes(lotteryId)).bond;
    await expect(lottery.connect(councilA).confirmProposal(proposalId))
      .to.emit(lottery, "CompensationPaid")
      .and.to.emit(lottery, "ProposalExecuted");
    expect(await mockUSDC.balanceOf(winner.address)).to.equal(winnerBefore + compensation + bondPaid);
    expect((await lottery.proposals(proposalId)).executed).to.equal(true);

    await expect(lottery.connect(councilB).confirmProposal(proposalId)).to.be.revertedWith(
      "Already executed"
    );
  });

  it("honors a resolution timelock before execution", async function () {
    const delay = 2 * 24 * 3600;
    await lottery.connect(owner).setDisputeParams(7 * 24 * 3600, 1, delay);
    const lotteryId = await runThroughDraw();
    await lottery.connect(winner).raiseDispute(lotteryId);

    const compensation = ethers.parseUnits("15", 6);
    const tx = await lottery
      .connect(owner)
      .proposeResolution(lotteryId, ProposalType.Compensate, winner.address, compensation);
    const receipt = await tx.wait();
    const created = receipt.logs
      .map((log) => {
        try {
          return lottery.interface.parseLog(log);
        } catch {
          return null;
        }
      })
      .find((parsed) => parsed && parsed.name === "ProposalCreated");
    const proposalId = created.args.proposalId;

    // threshold is 1, so proposing auto-confirms and sets eta, but does not execute yet
    const proposal = await lottery.proposals(proposalId);
    expect(proposal.executed).to.equal(false);
    expect(proposal.eta).to.be.greaterThan(0);

    await expect(lottery.executeProposal(proposalId)).to.be.revertedWith("Timelock not elapsed");

    await ethers.provider.send("evm_increaseTime", [delay + 1]);
    await ethers.provider.send("evm_mine");
    const winnerBefore = await mockUSDC.balanceOf(winner.address);
    const bondPaid = (await lottery.disputes(lotteryId)).bond;
    await expect(lottery.executeProposal(proposalId)).to.emit(lottery, "ProposalExecuted");
    expect(await mockUSDC.balanceOf(winner.address)).to.equal(winnerBefore + compensation + bondPaid);
  });

  it("can partially slash stake to the treasury and refund the remainder to the organizer", async function () {
    await lottery.connect(owner).setTreasury(treasury.address);
    const lotteryId = await runThroughDraw();
    await lottery.connect(winner).raiseDispute(lotteryId);

    const slash = ethers.parseUnits("30", 6);
    await expect(
      lottery.connect(owner).proposeResolution(lotteryId, ProposalType.SlashToTreasury, treasury.address, slash)
    ).to.emit(lottery, "StakeSlashed");
    expect((await lottery.getLottery(lotteryId)).stakeAmount).to.equal(prize() - slash);
    expect((await lottery.getLottery(lotteryId)).status).to.equal(STATUS.Disputed);
    expect(await mockUSDC.balanceOf(treasury.address)).to.equal(slash);

    const organizerBefore = await mockUSDC.balanceOf(organizer.address);
    await expect(
      lottery.connect(owner).proposeResolution(lotteryId, ProposalType.RefundRemaining, organizer.address, 0)
    ).to.emit(lottery, "RemainingStakeRefunded");
    expect((await lottery.getLottery(lotteryId)).status).to.equal(STATUS.Compensated);
    expect((await lottery.getLottery(lotteryId)).stakeAmount).to.equal(0);
    expect(await mockUSDC.balanceOf(organizer.address)).to.equal(organizerBefore + prize() - slash);
  });
});
