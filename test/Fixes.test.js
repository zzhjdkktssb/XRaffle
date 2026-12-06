const { expect } = require("chai");
const { ethers } = require("hardhat");
const path = require("path");
const { pathToFileURL } = require("url");
const {
  allowToken,
  submitTree,
  finalizeWinners,
  warp,
  buildStandardTree,
  selectWinners,
} = require("./helpers/flow");
const { getXLotteryFactory } = require("../scripts/lib/linkXLottery");
const { deriveWinningIndices, rosterContentHash } = require("../backend/merkle");
const { createXClient, encodePathId } = require("../backend/xClient");
const {
  BindingService,
  MemoryBindingStore,
  parseBindMessage,
  buildBindMessage,
  mockAuthenticatedXUser,
} = require("../backend/bindings");
const { LotteryBackend } = require("../backend/lotteryBackend");

const VRF_MOCK_BASE_FEE = ethers.parseEther("0.1");
const VRF_MOCK_GAS_PRICE = 1_000_000_000n;
const VRF_MOCK_WEI_PER_UNIT_LINK = ethers.parseEther("1");
const VRF_MOCK_FUND = ethers.parseEther("100");

async function deployStack() {
  const signers = await ethers.getSigners();
  const [owner, organizer, backend, alice, bob, cara, treasury] = signers;
  const MockVRF = await ethers.getContractFactory("MockVRFCoordinator");
  const mockVRF = await MockVRF.deploy(VRF_MOCK_BASE_FEE, VRF_MOCK_GAS_PRICE, VRF_MOCK_WEI_PER_UNIT_LINK);
  await mockVRF.waitForDeployment();
  const subTx = await mockVRF.connect(owner).createSubscription();
  const subReceipt = await subTx.wait();
  let subscriptionId;
  for (const log of subReceipt.logs) {
    try {
      const parsed = mockVRF.interface.parseLog(log);
      if (parsed && parsed.name === "SubscriptionCreated") subscriptionId = parsed.args.subId;
    } catch {
      // ignore
    }
  }
  await mockVRF.connect(owner).fundSubscription(subscriptionId, VRF_MOCK_FUND);
  const Factory = await getXLotteryFactory();
  const lottery = await Factory.deploy(await mockVRF.getAddress(), subscriptionId, ethers.ZeroHash);
  await lottery.waitForDeployment();
  await mockVRF.connect(owner).addConsumer(subscriptionId, await lottery.getAddress());
  await lottery.connect(owner).setAuthorizedBackend(backend.address, true);
  await lottery.connect(owner).setTreasury(treasury.address);
  const MockERC20 = await ethers.getContractFactory("MockERC20");
  const token = await MockERC20.deploy("Mock USDC", "USDC", 6);
  await token.waitForDeployment();
  await allowToken(lottery, owner, token);
  for (const account of [organizer, alice, bob, cara]) {
    await token.mint(account.address, ethers.parseUnits("10000", 6));
    await token.connect(account).approve(await lottery.getAddress(), ethers.MaxUint256);
  }
  return { owner, organizer, backend, alice, bob, cara, treasury, mockVRF, lottery, token };
}

async function drawLottery(ctx, { winnerCount = 1, roster, postId = "8675319", prize = ethers.parseUnits("100", 6) } = {}) {
  const { lottery, organizer, backend, mockVRF, token, alice, bob, cara } = ctx;
  const addresses = roster || [alice.address, bob.address, cara.address].slice(0, Math.max(winnerCount, 1));
  const id = Number(await lottery.nextLotteryId());
  const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 100;
  await lottery.connect(organizer).createLottery(postId, prize, await token.getAddress(), drawTime, winnerCount);
  await lottery.connect(organizer).stakeForLottery(id);
  const tree = await submitTree(lottery, backend, id, addresses);
  const snap = await lottery.getLottery(id);
  await warp(Number(snap.challengePeriod) + 1);
  await lottery.lockSnapshot(id);
  await lottery.requestDraw(id);
  const requestId = await mockVRF.lastRequestId();
  await mockVRF.fulfillRandomWordsWithOverride(requestId, await lottery.getAddress(), [987654321]);
  return { id, tree, requestId };
}

describe("Review fixes", function () {
  it("derives winner indexes on-chain and rejects any other order or proof", async function () {
    const ctx = await deployStack();
    const { lottery } = ctx;
    const { id, tree } = await drawLottery(ctx, { winnerCount: 2, roster: [ctx.alice.address, ctx.bob.address, ctx.cara.address] });
    const word = await lottery.lotteryRandomWord(id);
    const lot = await lottery.getLottery(id);
    const onChain = await lottery.deriveWinningIndices(word, lot.participantCount, lot.winnerCount);
    const local = deriveWinningIndices(word, Number(lot.participantCount), Number(lot.winnerCount));
    expect(onChain.map((value) => value.toString())).to.deep.equal(local.map((value) => value.toString()));
    const winners = selectWinners(tree.addresses, word, 2);
    expect(winners).to.deep.equal(local.map((index) => tree.addresses[Number(index)]));
    const proofs = winners.map((address) => tree.proofs[tree.addresses.findIndex((item) => item === address)]);
    await expect(lottery.connect(ctx.cara).setWinnersWithProofs(id, [...winners].reverse(), [...proofs].reverse())).to.be.revertedWith(
      "Bad winner proof"
    );
    await expect(lottery.connect(ctx.cara).setWinnersWithProofs(id, winners, proofs))
      .to.emit(lottery, "WinnersDrawn");
    for (let i = 0; i < winners.length; i += 1) {
      const index = tree.addresses.findIndex((item) => item === winners[i]);
      expect(await lottery.verifyParticipant(id, index, winners[i], proofs[i])).to.equal(true);
    }
  });

  it("pays a fixed share plus the remainder to the first derived winner and blocks a second claim", async function () {
    const ctx = await deployStack();
    const prize = 100_000_001n;
    const { lottery, token, alice, bob, cara, organizer } = ctx;
    const drawn = await drawLottery(ctx, { winnerCount: 2, prize, roster: [alice.address, bob.address, cara.address] });
    await finalizeWinners(lottery, drawn.id, drawn.tree);
    const lot = await lottery.getLottery(drawn.id);
    expect(lot.prizePerWinner).to.equal(prize / 2n);
    expect(lot.remainder).to.equal(prize % 2n);
    const first = lot.winners[0];
    const firstSigner = [alice, bob, cara].find((signer) => signer.address === first);
    const before = await token.balanceOf(first);
    await lottery.connect(firstSigner).claim(drawn.id);
    expect(await token.balanceOf(first)).to.equal(before + lot.prizePerWinner + lot.remainder);
    expect(await lottery.hasClaimed(drawn.id, first)).to.equal(true);
    await expect(lottery.connect(firstSigner).claim(drawn.id)).to.be.revertedWith("Already claimed");
    expect(await lottery.claimableAmount(drawn.id, first)).to.equal(0);
    await expect(lottery.connect(organizer).refundUnclaimed(drawn.id)).to.be.revertedWith("Dispute window open");
  });

  it("returns unclaimed stake only after both deadlines and only the unclaimed balance", async function () {
    const ctx = await deployStack();
    const { lottery, owner, token, organizer, alice } = ctx;
    await lottery.connect(owner).setDisputeParams(72 * 3600, 1, 0);
    await lottery.connect(owner).setClaimPeriod(7 * 24 * 3600);
    const drawn = await drawLottery(ctx, { winnerCount: 1, roster: [alice.address] });
    await finalizeWinners(lottery, drawn.id, drawn.tree);
    await warp(72 * 3600 + 10);
    await expect(lottery.connect(organizer).refundUnclaimed(drawn.id)).to.be.revertedWith("Claim period open");
    const share = (await lottery.getLottery(drawn.id)).prizePerWinner;
    await lottery.connect(alice).claim(drawn.id);
    await warp(7 * 24 * 3600);
    await expect(lottery.connect(organizer).refundUnclaimed(drawn.id)).to.be.revertedWith("No stake");
    expect(await token.balanceOf(await lottery.getAddress())).to.equal(0);
    expect(share).to.equal(ethers.parseUnits("100", 6));
  });

  it("returns or forfeits the dispute bond on every resolution path", async function () {
    const ctx = await deployStack();
    const { lottery, owner, token, alice, bob, organizer, treasury } = ctx;
    const bond = ethers.parseUnits("5", 6);
    await lottery.connect(owner).setDisputeParams(7 * 24 * 3600, bond, 0);

    const partial = await drawLottery(ctx, { winnerCount: 1, roster: [alice.address], postId: "8101" });
    await finalizeWinners(lottery, partial.id, partial.tree);
    await lottery.connect(alice).raiseDispute(partial.id);
    const slash = ethers.parseUnits("10", 6);
    const aliceBefore = await token.balanceOf(alice.address);
    await lottery.connect(owner).proposeResolution(partial.id, 2, treasury.address, slash);
    expect(await token.balanceOf(alice.address)).to.equal(aliceBefore + bond);
    expect((await lottery.disputes(partial.id)).open).to.equal(true);
    expect((await lottery.disputes(partial.id)).bond).to.equal(0);

    const full = await drawLottery(ctx, { winnerCount: 1, roster: [alice.address], postId: "8102" });
    await finalizeWinners(lottery, full.id, full.tree);
    await lottery.connect(alice).raiseDispute(full.id);
    const fullStake = (await lottery.getLottery(full.id)).stakeAmount;
    await lottery.connect(owner).proposeResolution(full.id, 2, treasury.address, fullStake);
    expect((await lottery.disputes(full.id)).open).to.equal(false);
    expect(await token.balanceOf(treasury.address)).to.be.greaterThan(slash);

    const rejected = await drawLottery(ctx, { winnerCount: 1, roster: [bob.address], postId: "8103" });
    await finalizeWinners(lottery, rejected.id, rejected.tree);
    const treasuryBefore = await token.balanceOf(treasury.address);
    await lottery.connect(bob).raiseDispute(rejected.id);
    await lottery.connect(owner).proposeResolution(rejected.id, 1, ethers.ZeroAddress, 0);
    expect(await token.balanceOf(treasury.address)).to.equal(treasuryBefore + bond);
    expect((await lottery.disputes(rejected.id)).open).to.equal(false);
    expect((await lottery.getLottery(rejected.id)).status).to.equal(4);

    const refunded = await drawLottery(ctx, { winnerCount: 1, roster: [alice.address], postId: "8104" });
    await finalizeWinners(lottery, refunded.id, refunded.tree);
    await lottery.connect(alice).raiseDispute(refunded.id);
    const organizerBefore = await token.balanceOf(organizer.address);
    const aliceRefundBefore = await token.balanceOf(alice.address);
    const remaining = (await lottery.getLottery(refunded.id)).stakeAmount;
    await lottery.connect(owner).proposeResolution(refunded.id, 3, ethers.ZeroAddress, 0);
    expect(await token.balanceOf(alice.address)).to.equal(aliceRefundBefore + bond);
    expect(await token.balanceOf(organizer.address)).to.equal(organizerBefore + remaining);
    expect((await lottery.disputes(refunded.id)).open).to.equal(false);
  });

  it("pauses the snapshot while a bonded root challenge is open", async function () {
    const ctx = await deployStack();
    const { lottery, owner, organizer, backend, alice, bob, token, treasury } = ctx;
    const bond = ethers.parseUnits("2", 6);
    await lottery.connect(owner).setDisputeParams(7 * 24 * 3600, bond, 0);
    const id = Number(await lottery.nextLotteryId());
    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 50;
    await lottery.connect(organizer).createLottery("8201", ethers.parseUnits("100", 6), await token.getAddress(), drawTime, 1);
    await lottery.connect(organizer).stakeForLottery(id);
    const first = await submitTree(lottery, backend, id, [alice.address]);
    await expect(lottery.connect(organizer).challengeRoot(id, ethers.id("reason"))).to.be.revertedWith(
      "Organizer cannot challenge"
    );
    const challengerBefore = await token.balanceOf(bob.address);
    await lottery.connect(bob).challengeRoot(id, ethers.id("reason"));
    expect(await token.balanceOf(bob.address)).to.equal(challengerBefore - bond);
    await warp(Number((await lottery.getLottery(id)).challengePeriod) + 1);
    await expect(lottery.lockSnapshot(id)).to.be.revertedWith("Root challenged");
    const replacement = buildStandardTree([bob.address]);
    await lottery.connect(owner).resolveRootChallenge(
      id,
      true,
      replacement.root,
      1,
      "ipfs://replacement",
      rosterContentHash(replacement.addresses)
    );
    expect(await token.balanceOf(bob.address)).to.equal(challengerBefore);
    await expect(lottery.lockSnapshot(id)).to.be.revertedWith("Challenge period not ended");
    await warp(Number((await lottery.getLottery(id)).challengePeriod) + 1);
    await lottery.lockSnapshot(id);

    const other = Number(await lottery.nextLotteryId());
    const later = (await ethers.provider.getBlock("latest")).timestamp + 50;
    await lottery.connect(organizer).createLottery("8202", ethers.parseUnits("100", 6), await token.getAddress(), later, 1);
    await lottery.connect(organizer).stakeForLottery(other);
    await submitTree(lottery, backend, other, [alice.address]);
    await lottery.connect(alice).challengeRoot(other, ethers.id("other"));
    const treasuryBefore = await token.balanceOf(treasury.address);
    await lottery.connect(owner).resolveRootChallenge(other, false, ethers.ZeroHash, 0, "", ethers.ZeroHash);
    expect(await token.balanceOf(treasury.address)).to.equal(treasuryBefore + bond);
    expect((await lottery.getLottery(other)).rootChallenged).to.equal(false);
    await warp(Number((await lottery.getLottery(other)).challengePeriod) + 1);
    await lottery.lockSnapshot(other);
    expect(first.root).to.not.equal(ethers.ZeroHash);
  });

  it("refuses organizer cancellation after a snapshot and still allows a pre-snapshot cancel", async function () {
    const ctx = await deployStack();
    const { lottery, organizer, backend, alice, token } = ctx;
    const early = Number(await lottery.nextLotteryId());
    const soon = (await ethers.provider.getBlock("latest")).timestamp + 3600;
    await lottery.connect(organizer).createLottery("8301", ethers.parseUnits("10", 6), await token.getAddress(), soon, 1);
    await lottery.connect(organizer).stakeForLottery(early);
    const before = await token.balanceOf(organizer.address);
    await lottery.connect(organizer).cancelLottery(early);
    expect(await token.balanceOf(organizer.address)).to.equal(before + ethers.parseUnits("10", 6));

    const id = Number(await lottery.nextLotteryId());
    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 50;
    await lottery.connect(organizer).createLottery("8302", ethers.parseUnits("10", 6), await token.getAddress(), drawTime, 1);
    await lottery.connect(organizer).stakeForLottery(id);
    await submitTree(lottery, backend, id, [alice.address]);
    await expect(lottery.connect(organizer).cancelLottery(id)).to.be.revertedWith("Cannot cancel");
    await expect(lottery.connect(ctx.owner).cancelLottery(id)).to.be.revertedWith("Cannot cancel");
  });

  it("snapshots timing parameters, whitelists tokens, and validates post ids and bounds", async function () {
    const ctx = await deployStack();
    const { lottery, owner, organizer, token } = ctx;
    await lottery.connect(owner).setDisputeParams(72 * 3600, 7, 0);
    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 100;
    await lottery.connect(organizer).createLottery("1", ethers.parseUnits("10", 6), await token.getAddress(), drawTime, 1);
    await lottery.connect(owner).setDisputeParams(7 * 24 * 3600, ethers.parseUnits("9", 6), 0);
    expect((await lottery.getLottery(0)).disputeWindow).to.equal(72 * 3600);
    expect((await lottery.getLottery(0)).disputeBondAmount).to.equal(7);

    const fresh = await (await ethers.getContractFactory("MockERC20")).deploy("Other", "OTH", 6);
    await expect(
      lottery.connect(organizer).createLottery("2", 1, await fresh.getAddress(), drawTime + 10, 1)
    ).to.be.revertedWith("Stake token not allowed");
    await expect(lottery.connect(organizer).createLottery("abc", 1, await token.getAddress(), drawTime + 10, 1)).to.be.revertedWith(
      "Bad post id"
    );
    await expect(
      lottery.connect(organizer).createLottery("12345678901234567890", 1, await token.getAddress(), drawTime + 10, 1)
    ).to.be.revertedWith("Bad post id");
    await expect(lottery.connect(organizer).createLottery("3", 1, await token.getAddress(), drawTime + 10, 101)).to.be.revertedWith(
      "Invalid winner count"
    );
    await expect(lottery.connect(owner).setCallbackGasLimit(99_999)).to.be.revertedWith("Bad callback gas");
    await expect(lottery.connect(owner).setCallbackGasLimit(2_500_001)).to.be.revertedWith("Bad callback gas");
    await lottery.connect(owner).setCallbackGasLimit(100_000);

    await token.connect(organizer).approve(await lottery.getAddress(), ethers.parseUnits("10", 6));
    const next = await lottery.nextLotteryId();
    await lottery.connect(organizer).createAndStake("4", ethers.parseUnits("10", 6), await token.getAddress(), drawTime + 20, 1);
    expect((await lottery.getLottery(next)).status).to.equal(1);
  });

  it("ignores a second VRF fulfillment and locks VRF settings while a request is pending", async function () {
    const ctx = await deployStack();
    const { lottery, owner, organizer, backend, token, alice, mockVRF } = ctx;
    const id = Number(await lottery.nextLotteryId());
    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 30;
    await lottery.connect(organizer).createLottery("8401", ethers.parseUnits("10", 6), await token.getAddress(), drawTime, 1);
    await lottery.connect(organizer).stakeForLottery(id);
    await submitTree(lottery, backend, id, [alice.address]);
    await warp(Number((await lottery.getLottery(id)).challengePeriod) + 1);
    await lottery.lockSnapshot(id);
    await lottery.requestDraw(id);
    await expect(lottery.connect(owner).setKeyHash(ethers.id("other"))).to.be.revertedWith("VRF requests pending");
    const requestId = await mockVRF.lastRequestId();
    await mockVRF.fulfillRandomWordsWithOverride(requestId, await lottery.getAddress(), [987654321]);
    const coordinator = await mockVRF.getAddress();
    await ethers.provider.send("hardhat_impersonateAccount", [coordinator]);
    await ethers.provider.send("hardhat_setBalance", [coordinator, "0x1000000000000000000"]);
    const coordinatorSigner = await ethers.getSigner(coordinator);
    await expect(lottery.connect(coordinatorSigner).rawFulfillRandomWords(requestId, [2])).to.not.be.reverted;
    await expect(lottery.connect(coordinatorSigner).rawFulfillRandomWords(999, [1])).to.not.be.reverted;
    expect(await lottery.lotteryRandomWord(id)).to.equal(987654321);
    expect((await lottery.getLottery(id)).status).to.equal(4);
    expect(await lottery.pendingVrfRequests()).to.equal(0);
  });

  it("stops organizer self-disputes and repeated disputes", async function () {
    const ctx = await deployStack();
    const { lottery, owner, organizer, alice, bob, cara, token } = ctx;
    const extra = (await ethers.getSigners())[7];
    await token.mint(extra.address, ethers.parseUnits("1000", 6));
    await token.connect(extra).approve(await lottery.getAddress(), ethers.MaxUint256);
    const roster = [alice.address, bob.address, cara.address, extra.address];
    const drawn = await drawLottery(ctx, { winnerCount: 1, roster, postId: "8501" });
    await finalizeWinners(lottery, drawn.id, drawn.tree);
    await expect(lottery.connect(organizer).raiseDispute(drawn.id)).to.be.revertedWith("Organizer cannot dispute");
    const people = [alice, bob, cara, extra];
    const winner = (await lottery.getLottery(drawn.id)).winners[0];
    const winnerSigner = people.find((signer) => signer.address === winner);
    await lottery.connect(winnerSigner).raiseDispute(drawn.id);
    await lottery.connect(owner).proposeResolution(drawn.id, 1, ethers.ZeroAddress, 0);
    await expect(lottery.connect(winnerSigner).raiseDispute(drawn.id)).to.be.revertedWith("Already disputed");
    const others = people.filter((signer) => signer.address !== winner);
    for (const signer of others.slice(0, 2)) {
      const index = drawn.tree.addresses.findIndex((item) => item.toLowerCase() === signer.address.toLowerCase());
      await lottery.connect(signer).raiseDisputeWithProof(drawn.id, ethers.ZeroHash, index, drawn.tree.proofs[index]);
      await lottery.connect(owner).proposeResolution(drawn.id, 1, ethers.ZeroAddress, 0);
    }
    const last = others[2];
    const lastIndex = drawn.tree.addresses.findIndex((item) => item.toLowerCase() === last.address.toLowerCase());
    await expect(
      lottery.connect(last).raiseDisputeWithProof(drawn.id, ethers.ZeroHash, lastIndex, drawn.tree.proofs[lastIndex])
    ).to.be.revertedWith("Too many disputes");
  });

  it("fails closed, filters interactions, and hardens wallet binding", async function () {
    expect(() => createXClient({})).to.throw(/X_CLIENT_MODE is unset/);
    expect(() => createXClient({ mode: "mock", nodeEnv: "production" })).to.throw(/refused when NODE_ENV=production/);
    const mock = createXClient({ mode: "mock", nodeEnv: "test", mockInteractions: { "7": [{ id: "1" }] } });
    await expect(mock.fetchInteractions("not-a-post", "retweeted_by")).to.be.rejectedWith(/1–19 digits|1-19 digits/);
    expect(encodePathId("a b/c")).to.equal("a%20b%2Fc");

    const user = (await ethers.getSigners())[0];
    const raw = buildBindMessage({
      xUserId: "1",
      address: user.address,
      nonce: "0x11",
      chainId: 31337,
      expiresAt: 4_000_000_000,
    });
    expect(() => parseBindMessage(`${raw}\naddress: ${user.address}`)).to.throw(/Unexpected bind message lines/);
    const lines = raw.split("\n");
    lines[2] = "address-without-space";
    expect(() => parseBindMessage(lines.join("\n"))).to.throw(/Duplicate or malformed/);

    const oauth = {
      createLoginSession() {
        return {
          authUrl: "https://x.com/i/oauth2/authorize?state=abc",
          state: "abc",
          codeVerifier: "server-verifier",
          redirectUri: "http://127.0.0.1/callback",
        };
      },
      async exchangeAuthorizationCode({ codeVerifier }) {
        if (codeVerifier !== "server-verifier") throw new Error("verifier mismatch");
        return { access_token: "token-42" };
      },
      async getMe() {
        return { id: "42", username: "alice", subscription_type: "Premium" };
      },
    };
    const service = new BindingService(new MemoryBindingStore(), { chainId: 31337, oauthClient: oauth });
    const started = service.beginXLogin();
    expect(started.codeVerifier).to.equal(undefined);
    expect(started.state).to.equal("abc");
    await expect(service.completeXLogin({ code: "code", state: "nope" })).to.be.rejectedWith(/not issued/);
    const completed = await service.completeXLogin({ code: "code", state: "abc" });
    expect(completed.authenticatedUser.id).to.equal("42");
    expect(() => service.createMessage({ address: user.address, nonce: "0xclient", sessionId: completed.sessionId })).to.throw(
      /Client-supplied nonce/
    );
    const issued = service.createMessage({ address: user.address, sessionId: completed.sessionId });
    const issuedSignature = await user.signMessage(issued.message);
    await expect(
      service.bind({ message: issued.message, signature: issuedSignature, authenticatedUser: mockAuthenticatedXUser("1") })
    ).to.be.rejectedWith(/Refusing caller-supplied authenticatedUser/);

    const bindings = new BindingService(new MemoryBindingStore(), { allowTrustedUserFixture: true });
    const authenticatedUser = mockAuthenticatedXUser("7", { subscription_type: "Premium" });
    const { message } = bindings.createMessage({ address: user.address, authenticatedUser });
    await bindings.bind({ message, signature: await user.signMessage(message), authenticatedUser });
    const stored = bindings.store.getByAddress(user.address);
    stored.subscriptionCheckedAt = 1;
    const xClient = {
      async fetchInteractions(_postId, type) {
        if (type === "retweeted_by") {
          return {
            users: [
              { id: "7", username: "alice" },
              { id: "8", username: "bob" },
            ],
            incomplete: false,
            capReached: false,
          };
        }
        return { users: [{ id: "7", username: "alice" }], incomplete: false, capReached: false };
      },
      async checkConnectionStatus() {
        return { reliable: true, following: true };
      },
    };
    const backend = new LotteryBackend({
      provider: ethers.provider,
      signer: user,
      lotteryAddress: "0x0000000000000000000000000000000000000001",
      bindings,
      xClient,
    });
    const stale = await backend.collectEligibleParticipants("7", "retweeted_by", { requirePremium: true });
    expect(stale.rejected.map((row) => row.reason)).to.include("stale_premium");
    stored.subscriptionCheckedAt = Math.floor(Date.now() / 1000);
    const both = await backend.collectEligibleParticipants("7", ["retweeted_by", "liking_users"]);
    expect(both.addresses).to.deep.equal([user.address]);
    const followed = await backend.collectEligibleParticipants("7", "retweeted_by", {
      requireFollow: true,
      organizerXUserId: "99",
      accessTokens: { 7: "token" },
    });
    expect(followed.eligible).to.have.length(1);
    xClient.fetchInteractions = async () => ({ users: [{ id: "7" }], incomplete: true, capReached: true });
    await expect(backend.snapshotAndSubmit(0, "7", "retweeted_by")).to.be.rejectedWith(/incomplete/);
    await expect(backend.collectEligibleParticipants("7", "replies")).to.be.rejectedWith(/campaignStartedAt/);
    await expect(
      backend.collectEligibleParticipants("7", "replies", { campaignStartedAt: Date.now() - 8 * 24 * 3600 * 1000 })
    ).to.be.rejectedWith(/older than 7 days/);
  });

  it("reconciles a staked snapshot into lockSnapshot and requestDraw", async function () {
    const ctx = await deployStack();
    const { lottery, organizer, backend, token, alice } = ctx;
    const id = Number(await lottery.nextLotteryId());
    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 30;
    await lottery.connect(organizer).createLottery("8701", ethers.parseUnits("10", 6), await token.getAddress(), drawTime, 1);
    await lottery.connect(organizer).stakeForLottery(id);
    await submitTree(lottery, backend, id, [alice.address]);
    await warp(Number((await lottery.getLottery(id)).challengePeriod) + 1);
    const helper = new LotteryBackend({
      provider: ethers.provider,
      signer: backend,
      lotteryAddress: await lottery.getAddress(),
    });
    const locked = await helper.reconcilePending();
    expect(locked.some((row) => row.action === "lockSnapshot")).to.equal(true);
    expect((await lottery.getLottery(id)).status).to.equal(2);
    const requested = await helper.reconcilePending();
    expect(requested.some((row) => row.action === "requestDraw")).to.equal(true);
    expect((await lottery.getLottery(id)).status).to.equal(3);
  });

  it("matches the frontend Merkle tree to the contract", async function () {
    const frontend = await import(pathToFileURL(path.join(__dirname, "../frontend/src/lib/merkle.ts")).href);
    const ctx = await deployStack();
    const accounts = [ctx.alice.address, ctx.cara.address, ctx.bob.address];
    const jsTree = buildStandardTree(accounts);
    const uiTree = frontend.buildStandardTree(accounts);
    expect(uiTree.root.toLowerCase()).to.equal(jsTree.root.toLowerCase());
    expect(uiTree.accounts).to.deep.equal(jsTree.addresses);
    expect(uiTree.proofs.map((proof) => proof.map((item) => item.toLowerCase()))).to.deep.equal(
      jsTree.proofs.map((proof) => proof.map((item) => item.toLowerCase()))
    );
    const word = 424242n;
    const indexes = await ctx.lottery.deriveWinningIndices(word, accounts.length, 2);
    expect(frontend.deriveWinningIndices(word, accounts.length, 2).map((value) => value.toString())).to.deep.equal(
      indexes.map((value) => value.toString())
    );
    const id = Number(await ctx.lottery.nextLotteryId());
    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 20;
    await ctx.lottery.connect(ctx.organizer).createLottery("8601", ethers.parseUnits("10", 6), await ctx.token.getAddress(), drawTime, 1);
    await ctx.lottery.connect(ctx.organizer).stakeForLottery(id);
    await submitTree(ctx.lottery, ctx.backend, id, accounts);
    for (let index = 0; index < uiTree.accounts.length; index += 1) {
      expect(await ctx.lottery.participantLeaf(index, uiTree.accounts[index])).to.equal(
        frontend.participantLeaf(index, uiTree.accounts[index])
      );
      expect(await ctx.lottery.verifyParticipant(id, index, uiTree.accounts[index], uiTree.proofs[index])).to.equal(true);
    }
  });
});
