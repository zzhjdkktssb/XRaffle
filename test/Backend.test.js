const { expect } = require("chai");
const { ethers } = require("hardhat");
const { getXLotteryFactory } = require("../scripts/lib/linkXLottery");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { LotteryBackend } = require("../backend/lotteryBackend");
const { BindingService, MemoryBindingStore, FileBindingStore, mockAuthenticatedXUser, buildBindMessage } = require("../backend/bindings");
const { isBlueVerified, assessPremiumStatus, MockXApiClient, LiveXApiClient, DEFAULT_API_BASE } = require("../backend/xClient");

const VRF_MOCK_BASE_FEE = ethers.parseEther("0.1");
const VRF_MOCK_GAS_PRICE = 1_000_000_000n;
const VRF_MOCK_WEI_PER_UNIT_LINK = ethers.parseEther("1");
const VRF_MOCK_FUND = ethers.parseEther("100");
const prize = () => ethers.parseUnits("100", 6);

async function bindAuthenticated(serviceOrBackend, xUserId, signer, extra = {}) {
  const target = serviceOrBackend.bindings || serviceOrBackend;
  target.allowTrustedUserFixture = true;
  const authenticatedUser = mockAuthenticatedXUser(xUserId, {
    subscription_type: extra.subscription_type || "Premium",
    username: extra.username,
  });
  const create = serviceOrBackend.createBindMessage
    ? (args) => serviceOrBackend.createBindMessage(args)
    : (args) => serviceOrBackend.createMessage(args);
  const bind = serviceOrBackend.bindWallet
    ? (args) => serviceOrBackend.bindWallet(args)
    : (args) => serviceOrBackend.bind(args);
  const { message, nonce } = create({ address: signer.address, authenticatedUser });
  const record = await bind({
    message,
    signature: await signer.signMessage(message),
    authenticatedUser,
  });
  return { record, message, nonce, authenticatedUser };
}

async function deployVrfMockAndLottery(owner, backendSigner) {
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

  const XLottery = await getXLotteryFactory();
  const lottery = await XLottery.deploy(await mockVRF.getAddress(), subscriptionId, ethers.ZeroHash);
  await lottery.waitForDeployment();
  await mockVRF.connect(owner).addConsumer(subscriptionId, await lottery.getAddress());
  await lottery.connect(owner).setAuthorizedBackend(backendSigner.address, true);
  return { lottery, mockVRF, subscriptionId };
}

describe("Backend bindings", function () {
  it("binds an X user id to a wallet after verifying the signature and GET /2/users/me", async function () {
    const [user] = await ethers.getSigners();
    const service = new BindingService(new MemoryBindingStore());
    const { record, message, nonce, authenticatedUser } = await bindAuthenticated(service, "42", user);
    expect(message).to.include("XLottery wallet bind v1");
    expect(nonce).to.match(/^0x/);
    expect(authenticatedUser.id).to.equal("42");
    expect(record.address).to.equal(user.address);
    expect(record.xUserId).to.equal("42");
    expect(record.subscriptionSource).to.equal("users_me");
    expect(record.isPremium).to.equal(true);
    expect(service.getAddressForXUser("42")).to.equal(user.address);
  });

  it("rejects a client-supplied xUserId as proof of ownership", async function () {
    const [user] = await ethers.getSigners();
    const service = new BindingService(new MemoryBindingStore());
    expect(() => service.createMessage({ xUserId: "42", address: user.address })).to.throw(
      "Refusing caller-supplied authenticatedUser"
    );

    const raw = buildBindMessage({
      xUserId: "42",
      address: user.address,
      nonce: "0xabc",
      chainId: 31337,
      expiresAt: Math.floor(Date.now() / 1000) + 3600,
    });
    const signature = await user.signMessage(raw);
    await expect(service.bind({ message: raw, signature })).to.be.rejectedWith(/Unknown nonce|Refusing caller-supplied/);

    service.allowTrustedUserFixture = true;
    const other = mockAuthenticatedXUser("99", { subscription_type: "Premium" });
    await expect(service.bind({ message: raw, signature, authenticatedUser: other })).to.be.rejectedWith(
      "Unknown nonce"
    );
  });

  it("rejects a signature from a different wallet and rejects nonce reuse", async function () {
    const [user, other] = await ethers.getSigners();
    const service = new BindingService(new MemoryBindingStore(), { allowTrustedUserFixture: true });
    const authenticatedUser = mockAuthenticatedXUser("7", { subscription_type: "Premium" });
    const { message } = service.createMessage({
      address: user.address,
      authenticatedUser,
    });

    const wrongSig = await other.signMessage(message);
    await expect(service.bind({ message, signature: wrongSig, authenticatedUser })).to.be.rejectedWith(
      "Signature does not match"
    );

    const signature = await user.signMessage(message);
    await service.bind({ message, signature, authenticatedUser });
    await expect(service.bind({ message, signature, authenticatedUser })).to.be.rejectedWith("Bind nonce already used");
  });

  it("persists bindings to a JSON file store", async function () {
    const [user] = await ethers.getSigners();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-lottery-bindings-"));
    const filePath = path.join(dir, "bindings.json");
    const first = new BindingService(new FileBindingStore(filePath), { allowTrustedUserFixture: true });
    const authenticatedUser = mockAuthenticatedXUser("99", { subscription_type: "Premium" });
    const { message } = first.createMessage({ address: user.address, authenticatedUser });
    await first.bind({ message, signature: await user.signMessage(message), authenticatedUser });

    const reloaded = new BindingService(new FileBindingStore(filePath));
    expect(reloaded.getAddressForXUser("99")).to.equal(user.address);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe("Backend Premium eligibility", function () {
  it("keeps only users with a bound wallet and reliable /users/me subscription_type", async function () {
    const [, , , alice, bob, cara, dave] = await ethers.getSigners();
    const bindings = new BindingService(new MemoryBindingStore());

    await bindAuthenticated(bindings, "100", alice, { username: "alice", subscription_type: "Premium" });
    await bindAuthenticated(bindings, "200", bob, { username: "bob", subscription_type: "Basic" });
    await bindAuthenticated(bindings, "300", cara, { username: "cara", subscription_type: "None" });
    // dave never binds, even if the public list shows verified/blue fields

    const xClient = new MockXApiClient({
      "101:retweeted_by": [
        { id: "100", username: "alice", verified: true, verified_type: "blue" },
        { id: "200", username: "bob", verified: true, subscription_type: "Premium" },
        { id: "300", username: "cara", verified: true, verified_type: "business" },
        { id: "400", username: "dave", verified: true, verified_type: "blue", subscription_type: "Premium" },
        { id: "500", username: "erin", verified: false },
      ],
    });

    const backend = new LotteryBackend({
      provider: ethers.provider,
      signer: alice,
      lotteryAddress: "0x0000000000000000000000000000000000000001",
      bindings,
      xClient,
    });

    const collected = await backend.collectEligibleParticipants("101", "retweeted_by");
    const { sortAddresses } = require("../backend/merkle");
    expect(collected.addresses).to.deep.equal(sortAddresses([alice.address, bob.address]));
    const reasons = collected.rejected.map((row) => `${row.xUserId}:${row.reason}`);
    expect(reasons).to.include("300:not_premium");
    expect(reasons).to.include("400:unbound");
    expect(reasons).to.include("500:unbound");
  });

  it("paginates a structured live X API client against a stub HTTP adapter", async function () {
    const calls = [];
    const http = {
      async get(url, opts) {
        calls.push({ url, params: opts.params });
        if (!opts.params.pagination_token) {
          return {
            data: {
              data: [{ id: "1", username: "one", verified: true, verified_type: "blue" }],
              meta: { next_token: "page-2" },
            },
          };
        }
        return {
          data: {
            data: [{ id: "2", username: "two", verified: true, verified_type: "blue" }],
            meta: {},
          },
        };
      },
    };

    const client = new LiveXApiClient({
      bearerToken: "test-token",
      http,
      baseUrl: DEFAULT_API_BASE,
    });
    const users = await client.fetchInteractions("555", "retweeted_by");
    expect(users.users.map((u) => u.id)).to.deep.equal(["1", "2"]);
    expect(users.incomplete).to.equal(false);
    expect(calls).to.have.length(2);
    expect(calls[0].url).to.equal("https://api.x.com/2/tweets/555/retweeted_by");
    expect(calls[1].params.pagination_token).to.equal("page-2");
    expect(client.calls.every((call) => call.method === "GET")).to.equal(true);
  });

  it("does not treat verified or verified_type as X Premium/Blue", function () {
    expect(assessPremiumStatus({ verified: true }).isPremium).to.equal(false);
    expect(assessPremiumStatus({ verified: true }).reliable).to.equal(false);
    expect(assessPremiumStatus({ verified: true, verified_type: "blue" }).isPremium).to.equal(false);
    expect(assessPremiumStatus({ verified: true, verified_type: "blue" }).reliable).to.equal(false);
    expect(
      assessPremiumStatus({ id: "1", subscription_type: "Premium" }).reliable
    ).to.equal(false);
    expect(
      assessPremiumStatus({ id: "1", subscription_type: "Premium" }).isPremium
    ).to.equal(false);

    const selfPremium = assessPremiumStatus(
      { id: "1", subscription_type: "Premium" },
      { authenticatedUserId: "1", source: "users_me" }
    );
    expect(selfPremium.reliable).to.equal(true);
    expect(selfPremium.isPremium).to.equal(true);
    expect(isBlueVerified({ id: "1", subscription_type: "Premium" }, { authenticatedUserId: "1" })).to.equal(true);

    const selfNone = assessPremiumStatus(
      { id: "1", subscription_type: "None", verified: true, verified_type: "blue" },
      { authenticatedUserId: "1" }
    );
    expect(selfNone.reliable).to.equal(true);
    expect(selfNone.isPremium).to.equal(false);
    expect(
      isBlueVerified({ verified: true, verified_type: "blue" })
    ).to.equal(false);
  });
});

describe("Backend VRF finalization", function () {
  let owner, organizer, backendSigner, alice, bob, cara;
  let lottery, mockVRF, mockUSDC, backend, bindings;

  beforeEach(async function () {
    [owner, organizer, backendSigner, alice, bob, cara] = await ethers.getSigners();

    const MockERC20 = await ethers.getContractFactory("MockERC20");
    mockUSDC = await MockERC20.deploy("Mock USDC", "USDC", 6);
    await mockUSDC.waitForDeployment();
    await mockUSDC.mint(organizer.address, ethers.parseUnits("10000", 6));

    ({ lottery, mockVRF } = await deployVrfMockAndLottery(owner, backendSigner));
    await mockUSDC.connect(organizer).approve(await lottery.getAddress(), ethers.MaxUint256);
    await lottery.connect(owner).setStakeTokenAllowed(await mockUSDC.getAddress(), true);

    bindings = new BindingService(new MemoryBindingStore());
    const xClient = new MockXApiClient({
      "99": [
        { id: "alice", username: "alice", verified: true, verified_type: "blue" },
        { id: "bob", username: "bob", verified: true, verified_type: "blue" },
        { id: "cara", username: "cara", verified: false },
      ],
    });

    backend = new LotteryBackend({
      provider: ethers.provider,
      signer: backendSigner,
      lotteryAddress: await lottery.getAddress(),
      bindings,
      xClient,
    });

    await bindAuthenticated(backend, "alice", alice, { username: "alice", subscription_type: "Premium" });
    await bindAuthenticated(backend, "bob", bob, { username: "bob", subscription_type: "Premium" });
    await bindAuthenticated(backend, "cara", cara, { username: "cara", subscription_type: "None" });
  });

  it("binds users, submits a Premium-eligible Merkle root, then sets winners from lotteryRandomWord", async function () {
    const drawTime = (await ethers.provider.getBlock("latest")).timestamp + 100;
    await lottery
      .connect(organizer)
      .createLottery("99", prize(), await mockUSDC.getAddress(), drawTime, 1);
    await lottery.connect(organizer).stakeForLottery(0);
    await ethers.provider.send("evm_increaseTime", [120]);
    await ethers.provider.send("evm_mine");

    const snapshot = await backend.snapshotAndSubmit(0, "99", "retweeted_by");
    expect(snapshot.addresses).to.have.members([alice.address, bob.address]);
    expect(snapshot.addresses).to.not.include(cara.address);
    expect((await lottery.getLottery(0)).participantsRoot).to.equal(snapshot.root);

    const aliceIndex = snapshot.addresses.findIndex((item) => item.toLowerCase() === alice.address.toLowerCase());
    const aliceProof = backend.getProof(snapshot, alice.address);
    expect(await lottery.verifyParticipant(0, aliceIndex, alice.address, aliceProof)).to.equal(true);
    expect(await lottery.verifyParticipant(0, 0, cara.address, [])).to.equal(false);

    await ethers.provider.send("evm_increaseTime", [25 * 3600]);
    await ethers.provider.send("evm_mine");
    await lottery.lockSnapshot(0);

    const finalizeOnceRequested = backend.finalizeDraw(0, { timeoutMs: 15_000, pollMs: 100 });
    await lottery.requestDraw(0);
    const requestId = await mockVRF.lastRequestId();
    const vrfWord = 123456789n;
    await expect(mockVRF.fulfillRandomWordsWithOverride(requestId, await lottery.getAddress(), [vrfWord]))
      .to.emit(lottery, "RandomnessFulfilled")
      .withArgs(0, requestId, vrfWord);

    const result = await finalizeOnceRequested;
    const onChainWord = await lottery.lotteryRandomWord(0);
    expect(onChainWord).to.equal(vrfWord);
    expect(result.randomWord).to.equal(onChainWord);
    expect(result.randomWord).to.not.equal((await ethers.provider.getBlock("latest")).hash);

    const expected = backend.selectWinners(snapshot.addresses, onChainWord, 1);
    expect(result.winners).to.deep.equal(expected);
    expect(await lottery.getWinners(0)).to.deep.equal(expected);
    expect((await lottery.getLottery(0)).status).to.equal(4);
  });
});
