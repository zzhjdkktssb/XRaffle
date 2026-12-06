const { LotteryBackend } = require("../../backend/lotteryBackend");
const { BindingService, MemoryBindingStore } = require("../../backend/bindings");
const {
  DEMO_POST_ID,
  createDemoXClient,
  getDemoBindableUsers,
  getDemoAuthenticatedUser,
} = require("../../backend/mockParticipants");

const MOCK_VRF_ABI = [
  "function lastRequestId() view returns (uint256)",
  "function fulfillRandomWords(uint256 requestId, address consumer)",
];

const ERC20_ABI = [
  "function approve(address spender, uint256 amount) returns (bool)",
  "function decimals() view returns (uint8)",
];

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

async function ensureAuthorized(lottery, owner, backendAddress) {
  if (!(await lottery.authorizedBackends(backendAddress))) {
    const tx = await lottery.connect(owner).setAuthorizedBackend(backendAddress, true);
    await tx.wait();
  }
}

async function bindDemoUsers(backend, signers) {
  const bound = [];
  for (const user of getDemoBindableUsers()) {
    const signer = signers[user.accountIndex];
    if (!signer) {
      throw new Error(`Local signer #${user.accountIndex} is missing for demo user ${user.id}`);
    }
    const authenticatedUser = getDemoAuthenticatedUser(user);
    const { message } = backend.createBindMessage({
      address: signer.address,
      authenticatedUser,
    });
    await backend.bindWallet({
      message,
      signature: await signer.signMessage(message),
      authenticatedUser,
    });
    bound.push({ xUserId: user.id, username: user.username, address: signer.address });
  }
  return bound;
}

async function warpTo(provider, targetTs) {
  const now = (await provider.getBlock("latest")).timestamp;
  if (targetTs > now) {
    await provider.send("evm_increaseTime", [Number(targetTs) - now]);
    await provider.send("evm_mine", []);
  }
}

async function fulfillVrf(lottery, mockVrf) {
  const requestId = await mockVrf.lastRequestId();
  const tx = await mockVrf.fulfillRandomWords(requestId, await lottery.getAddress());
  await tx.wait();
  return requestId;
}

async function createAndStake({ lottery, organizer, stakeToken, prize, winnerCount, postId, provider }) {
  const now = (await provider.getBlock("latest")).timestamp;
  const drawTime = now + 120;
  const createTx = await lottery
    .connect(organizer)
    .createLottery(postId, prize, stakeToken, drawTime, winnerCount);
  const receipt = await createTx.wait();
  let lotteryId;
  for (const log of receipt.logs) {
    try {
      const parsed = lottery.interface.parseLog(log);
      if (parsed && parsed.name === "LotteryCreated") {
        lotteryId = Number(parsed.args.lotteryId);
        break;
      }
    } catch {
      // ignore
    }
  }
  if (lotteryId === undefined) {
    lotteryId = Number(await lottery.nextLotteryId()) - 1;
  }
  const { Contract } = require("ethers");
  const tokenContract = new Contract(stakeToken, ERC20_ABI, organizer);
  await (await tokenContract.approve(await lottery.getAddress(), prize)).wait();
  await (await lottery.connect(organizer).stakeForLottery(lotteryId)).wait();
  return lotteryId;
}

/**
 * Drive a local lottery through mock OAuth-bound Premium snapshot, time warp, VRF fulfillment,
 * and setWinnersWithProofs. No X API bearer and no live network.
 */
async function runLocalDemo({
  ethers,
  provider,
  signers,
  lottery,
  mockVrf,
  lotteryId,
  stakeToken,
  createIfNeeded = true,
  forceCreate = false,
  postId = DEMO_POST_ID,
  prize,
  winnerCount = 1,
} = {}) {
  if (!provider) throw new Error("provider is required");
  if (!signers || signers.length < 4) throw new Error("Need at least 4 local signers");
  if (!lottery) throw new Error("lottery is required");

  const amount = prize ?? ethers.parseUnits("100", 6);
  const owner = signers[0];
  const organizer = signers[0];
  const backendSigner = signers[0];
  await ensureAuthorized(lottery, owner, backendSigner.address);

  const coordinator =
    mockVrf ||
    new ethers.Contract(await lottery.s_vrfCoordinator(), MOCK_VRF_ABI, backendSigner);
  const bindings = new BindingService(new MemoryBindingStore(), {
    chainId: 31337,
    allowTrustedUserFixture: true,
  });
  const backend = new LotteryBackend({
    provider,
    signer: backendSigner,
    lotteryAddress: await lottery.getAddress(),
    bindings,
    xClient: createDemoXClient(postId),
  });

  const bound = await bindDemoUsers(backend, signers);
  const steps = [];

  let id = lotteryId === 0 || lotteryId ? Number(lotteryId) : undefined;
  if (forceCreate) {
    id = undefined;
  }
  if (id === undefined) {
    const nextId = Number(await lottery.nextLotteryId());
    if (nextId > 0) {
      const latest = nextId - 1;
      const lot = await lottery.getLottery(latest);
      const status = Number(lot.status);
      const winners = await lottery.getWinners(latest);
      if (status === STATUS.Cancelled) {
        // fall through to create
      } else if (status < STATUS.Drawn || (status === STATUS.Drawn && winners.length === 0)) {
        id = latest;
        steps.push(`Continuing existing lottery #${id}`);
      } else {
        steps.push(`Existing lottery #${latest} already drawn; creating a new one`);
      }
    }
  }

  if (id === undefined) {
    if (!createIfNeeded) {
      throw new Error("No lottery to advance. Pass lotteryId or allow createIfNeeded.");
    }
    let token = stakeToken;
    if (!token) {
      const nextId = Number(await lottery.nextLotteryId());
      if (nextId > 0) {
        token = (await lottery.getLottery(0)).stakeToken;
      }
    }
    if (!token) {
      throw new Error("stakeToken is required to create a demo lottery");
    }
    if (!(await lottery.allowedStakeTokens(token))) {
      await (await lottery.connect(owner).setStakeTokenAllowed(token, true)).wait();
    }
    id = await createAndStake({
      lottery,
      organizer,
      stakeToken: token,
      prize: amount,
      winnerCount,
      postId,
      provider,
    });
    steps.push(`Created and staked lottery #${id}`);
  }

  let lot = await lottery.getLottery(id);
  let status = Number(lot.status);

  if (status === STATUS.Created) {
    const token = lot.stakeToken;
    const tokenContract = new ethers.Contract(token, ERC20_ABI, organizer);
    await (await tokenContract.approve(await lottery.getAddress(), lot.prizeValue)).wait();
    await (await lottery.connect(organizer).stakeForLottery(id)).wait();
    steps.push("Completed 100% stake");
    lot = await lottery.getLottery(id);
    status = Number(lot.status);
  }

  if (status === STATUS.Cancelled || status >= STATUS.Completed) {
    throw new Error(`Lottery #${id} is already in status ${status} and cannot be advanced`);
  }

  let collected;
  if (status === STATUS.Staked && (!lot.participantsRoot || /^0x0+$/.test(lot.participantsRoot))) {
    await warpTo(provider, Number(lot.drawTime));
    collected = await backend.snapshotAndSubmit(id, postId, "retweeted_by");
    steps.push(`Submitted mock Premium Merkle root (${collected.addresses.length} eligible from mock /users/me)`);
    lot = await lottery.getLottery(id);
  } else {
    collected = await backend.collectEligibleParticipants(postId, "retweeted_by");
    if (collected.addresses.length > 0 && !backend.snapshots.get(String(id))) {
      const treeData = backend.generateMerkleTree(collected.addresses);
      backend.snapshots.set(String(id), { addresses: treeData.addresses, root: treeData.root });
    }
  }

  lot = await lottery.getLottery(id);
  status = Number(lot.status);
  if (status === STATUS.Staked) {
    const challengePeriod = Number(await lottery.challengePeriod());
    const snapshotTime = Number(lot.snapshotTime);
    const drawTime = Number(lot.drawTime);
    await warpTo(provider, Math.max(snapshotTime + challengePeriod + 1, drawTime));
    await (await lottery.lockSnapshot(id)).wait();
    steps.push("Advanced challenge period and locked snapshot");
    lot = await lottery.getLottery(id);
    status = Number(lot.status);
  }

  if (status === STATUS.SnapshotLocked) {
    const drawTime = Number((await lottery.getLottery(id)).drawTime);
    await warpTo(provider, drawTime);
    await (await lottery.requestDraw(id)).wait();
    steps.push("Requested draw (mock VRF)");
    lot = await lottery.getLottery(id);
    status = Number(lot.status);
  }

  if (status === STATUS.Drawing) {
    const requestId = await fulfillVrf(lottery, coordinator);
    steps.push(`Fulfilled mock VRF (requestId ${requestId.toString()})`);
    lot = await lottery.getLottery(id);
    status = Number(lot.status);
  }

  let winners = await lottery.getWinners(id);
  let randomWord = await lottery.lotteryRandomWord(id);
  if (status === STATUS.Drawn && winners.length === 0) {
    const result = await backend.finalizeDraw(id, { timeoutMs: 10_000, pollMs: 100 });
    winners = result.winners;
    randomWord = result.randomWord;
    steps.push(`Published winners from on-chain randomness (${winners.length})`);
  } else if (winners.length > 0) {
    steps.push("Winners already on chain; skipping setWinners");
  }

  return {
    lotteryId: id,
    winners,
    randomWord,
    bound,
    eligible: collected ? collected.addresses : [],
    rejected: collected ? collected.rejected : [],
    steps,
  };
}

module.exports = {
  STATUS,
  MOCK_VRF_ABI,
  ensureAuthorized,
  bindDemoUsers,
  warpTo,
  fulfillVrf,
  runLocalDemo,
};
