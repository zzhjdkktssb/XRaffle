const { expect } = require("chai");
const { ethers } = require("hardhat");
const { allowToken, submitTree, finalizeWinners, warp, buildStandardTree } = require("./helpers/flow");
const { getXLotteryFactory } = require("../scripts/lib/linkXLottery");

/** Official VRFCoordinatorV2_5Mock constructor parameters (local units, not mainnet fees). */
const VRF_MOCK_BASE_FEE = ethers.parseEther("0.1");
const VRF_MOCK_GAS_PRICE = 1_000_000_000n;
const VRF_MOCK_WEI_PER_UNIT_LINK = ethers.parseEther("1");
const VRF_MOCK_FUND = ethers.parseEther("100");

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

describe("XLottery", function () {
  let lottery, owner, organizer, backend, user;
  let mockUSDC;

  beforeEach(async function () {
    [owner, organizer, backend, user] = await ethers.getSigners();

    const MockERC20 = await ethers.getContractFactory("MockERC20");
    mockUSDC = await MockERC20.deploy("Mock USDC", "USDC", 6);
    await mockUSDC.waitForDeployment();

    const dummyVRF = "0x0000000000000000000000000000000000000001";
    const XLottery = await getXLotteryFactory();
    lottery = await XLottery.deploy(dummyVRF, 1, ethers.ZeroHash);
    await lottery.waitForDeployment();

    await mockUSDC.mint(organizer.address, ethers.parseUnits("10000", 6));
    await mockUSDC.connect(organizer).approve(await lottery.getAddress(), ethers.MaxUint256);
    await allowToken(lottery, owner, mockUSDC);
  });

  it("Should create a lottery", async function () {
    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 3600;
    await expect(
      lottery.connect(organizer).createLottery("123", ethers.parseUnits("100", 6), await mockUSDC.getAddress(), drawTime, 1)
    ).to.emit(lottery, "LotteryCreated");
  });

  it("Should stake and activate", async function () {
    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 3600;
    await lottery.connect(organizer).createLottery("123", ethers.parseUnits("100", 6), await mockUSDC.getAddress(), drawTime, 1);
    await lottery.connect(organizer).stakeForLottery(0);
    const lot = await lottery.getLottery(0);
    expect(lot.status).to.equal(1);
  });
});

describe("XLottery VRF Flow", function () {
  let lottery, mockVRF, owner, organizer, backend;
  let mockUSDC;

  beforeEach(async function () {
    [owner, organizer, backend] = await ethers.getSigners();

    const MockERC20 = await ethers.getContractFactory("MockERC20");
    mockUSDC = await MockERC20.deploy("Mock USDC", "USDC", 6);
    await mockUSDC.waitForDeployment();

    ({ lottery, mockVRF } = await deployVrfMockAndLottery(owner, { authorizeBackend: backend }));

    await mockUSDC.mint(organizer.address, ethers.parseUnits("10000", 6));
    await mockUSDC.connect(organizer).approve(await lottery.getAddress(), ethers.MaxUint256);
    await allowToken(lottery, owner, mockUSDC);
  });

  it("Should request VRF, receive callback, and set winners", async function () {
    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 100;
    await lottery.connect(organizer).createLottery(
      "8675309",
      ethers.parseUnits("100", 6),
      await mockUSDC.getAddress(),
      drawTime,
      2
    );
    await lottery.connect(organizer).stakeForLottery(0);

    const tree = await submitTree(lottery, backend, 0, [organizer.address, backend.address]);
    await warp(25 * 3600);
    await lottery.lockSnapshot(0);

    await lottery.requestDraw(0);
    const requestId = await mockVRF.lastRequestId();

    const randomWords = [123456789];
    await mockVRF.fulfillRandomWordsWithOverride(requestId, await lottery.getAddress(), randomWords);

    let lot = await lottery.getLottery(0);
    expect(lot.status).to.equal(4); // Drawn
    expect(await lottery.lotteryRandomWord(0)).to.equal(123456789);

    const winners = await finalizeWinners(lottery, 0, tree);
    const storedWinners = await lottery.getWinners(0);
    expect(storedWinners).to.deep.equal(winners);
    expect(storedWinners.length).to.equal(2);
    const again = tree.proofs.map(() => [...tree.proofs[0]]);
    await expect(lottery.setWinnersWithProofs(0, [...storedWinners], again)).to.be.revertedWith("Winners already set");
  });
});

describe("XLottery full local flow", function () {
  let lottery, mockVRF, owner, organizer, backend, winner2;
  let mockUSDC;
  const prize = () => ethers.parseUnits("100", 6);
  const challengePeriod = 24 * 3600;

  async function deployAll() {
    [owner, organizer, backend, winner2] = await ethers.getSigners();

    const MockERC20 = await ethers.getContractFactory("MockERC20");
    mockUSDC = await MockERC20.deploy("Mock USDC", "USDC", 6);
    await mockUSDC.waitForDeployment();

    ({ lottery, mockVRF } = await deployVrfMockAndLottery(owner, { authorizeBackend: backend }));

    await mockUSDC.mint(organizer.address, ethers.parseUnits("10000", 6));
    await mockUSDC.connect(organizer).approve(await lottery.getAddress(), ethers.MaxUint256);
    await mockUSDC.mint(winner2.address, ethers.parseUnits("1000", 6));
    await mockUSDC.connect(winner2).approve(await lottery.getAddress(), ethers.MaxUint256);
    await allowToken(lottery, owner, mockUSDC);
  }

  async function runThroughDraw({ winnerCount = 1, extraTimeBeforeDraw = 0 } = {}) {
    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 100;
    await lottery
      .connect(organizer)
      .createLottery("8675310", prize(), await mockUSDC.getAddress(), drawTime, winnerCount);

    const organizerBefore = await mockUSDC.balanceOf(organizer.address);
    await lottery.connect(organizer).stakeForLottery(0);
    const lot = await lottery.getLottery(0);
    expect(lot.status).to.equal(1); // Staked
    expect(lot.stakeAmount).to.equal(prize());
    expect(lot.prizeValue).to.equal(prize());
    expect(await mockUSDC.balanceOf(await lottery.getAddress())).to.equal(prize());
    expect(organizerBefore - (await mockUSDC.balanceOf(organizer.address))).to.equal(prize());

    await submitTree(lottery, backend, 0, [winner2.address]);
    await warp(challengePeriod + 1);
    await lottery.lockSnapshot(0);
    expect((await lottery.getLottery(0)).status).to.equal(2); // SnapshotLocked

    if (extraTimeBeforeDraw) {
      await warp(extraTimeBeforeDraw);
    }

    await lottery.requestDraw(0);
    expect((await lottery.getLottery(0)).status).to.equal(3); // Drawing

    const requestId = await mockVRF.lastRequestId();
    await mockVRF.fulfillRandomWordsWithOverride(requestId, await lottery.getAddress(), [987654321]);
    expect((await lottery.getLottery(0)).status).to.equal(4); // Drawn
    expect(await lottery.lotteryRandomWord(0)).to.equal(987654321);
  }

  beforeEach(async function () {
    await deployAll();
  });

  it("stakes 100% of prizeValue, then refunds after prizes are marked distributed", async function () {
    await runThroughDraw({ winnerCount: 1, extraTimeBeforeDraw: 0 });

    const tree = buildStandardTree([winner2.address]);
    await finalizeWinners(lottery, 0, tree);
    const stored = await lottery.getWinners(0);
    expect(stored).to.deep.equal([winner2.address]);

    const organizerBefore = await mockUSDC.balanceOf(organizer.address);
    await expect(lottery.connect(organizer).markPrizesDistributed(0)).to.emit(
      lottery,
      "PrizesMarkedDistributed"
    );
    expect((await lottery.getLottery(0)).status).to.equal(5); // Completed

    await expect(lottery.connect(organizer).refundStake(0)).to.be.revertedWith("Dispute window open");
    await ethers.provider.send("evm_increaseTime", [7 * 24 * 3600 + 1]);
    await ethers.provider.send("evm_mine");
    await expect(lottery.connect(organizer).refundStake(0)).to.emit(lottery, "StakeRefunded");
    expect(await mockUSDC.balanceOf(organizer.address)).to.equal(organizerBefore + prize());
    expect(await mockUSDC.balanceOf(await lottery.getAddress())).to.equal(0);
    expect((await lottery.getLottery(0)).stakeAmount).to.equal(0);
  });

  it("pays compensation from the 100% stake after a dispute", async function () {
    await runThroughDraw({ winnerCount: 1 });
    await finalizeWinners(lottery, 0, buildStandardTree([winner2.address]));

    await expect(lottery.connect(winner2).raiseDispute(0)).to.emit(lottery, "DisputeRaised");
    expect((await lottery.getLottery(0)).status).to.equal(6); // Disputed

    const compensation = ethers.parseUnits("40", 6);
    const bond = (await lottery.disputes(0)).bond;
    const winnerBefore = await mockUSDC.balanceOf(winner2.address);
    await expect(
      lottery.connect(owner).compensateWinner(0, winner2.address, compensation)
    ).to.emit(lottery, "CompensationPaid");

    expect(await mockUSDC.balanceOf(winner2.address)).to.equal(winnerBefore + compensation + bond);
    expect((await lottery.getLottery(0)).stakeAmount).to.equal(prize() - compensation);
    expect(await mockUSDC.balanceOf(await lottery.getAddress())).to.equal(prize() - compensation);
  });

  it("rejects unauthorized or out-of-order steps", async function () {
    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 48 * 3600;
    await lottery
      .connect(organizer)
      .createLottery("8675311", prize(), await mockUSDC.getAddress(), drawTime, 1);

    await expect(lottery.connect(winner2).stakeForLottery(0)).to.be.revertedWith("Not organizer");
    await lottery.connect(organizer).stakeForLottery(0);
    const root = ethers.keccak256(ethers.toUtf8Bytes("root"));
    const rosterHash = ethers.keccak256(ethers.toUtf8Bytes("roster"));
    await expect(
      lottery.connect(winner2).submitParticipantsRoot(0, root, 1, "ipfs://roster", rosterHash)
    ).to.be.revertedWith("Not authorized backend");
    await expect(
      lottery.connect(backend).submitParticipantsRoot(0, root, 1, "ipfs://roster", rosterHash)
    ).to.be.revertedWith("Registration still open");

    await warp(48 * 3600 + 1);
    await lottery.connect(backend).submitParticipantsRoot(0, root, 1, "ipfs://roster", rosterHash);
    await expect(lottery.lockSnapshot(0)).to.be.revertedWith("Challenge period not ended");
    await warp(challengePeriod + 1);
    await lottery.lockSnapshot(0);
    await lottery.requestDraw(0);
    expect((await lottery.getLottery(0)).status).to.equal(3);
  });
});
