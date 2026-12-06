const { expect } = require("chai");
const { ethers } = require("hardhat");
const fs = require("fs");
const os = require("os");
const path = require("path");

const { LotteryBackend, isTransientRpcError, requireLotteryId } = require("../backend/lotteryBackend");
const { BindingService, MemoryBindingStore, FileBindingStore, parseBindMessage, buildBindMessage } = require("../backend/bindings");
const { loadBackendFromEnv } = require("../backend-index");
const { redactSecrets, safeErrorText, parseBackendEnv, loadEnvFile } = require("../backend/config");
const { MockXApiClient, LiveXApiClient, XOAuth2PkceClient, createXClient } = require("../backend/xClient");
const { buildStandardTree } = require("../backend/merkle");

const CURRENT_LOTTERY = "0x46C04AfDCbae97645B56Cf71EC71aa7E8b20fAa1";
const TEST_KEY = `0x${"ab".repeat(32)}`;

describe("Backend config and safety", function () {
  it("defaults Base Sepolia scripts and the backend example to the current XLottery", function () {
    const { ADDRESSES } = require("../scripts/lib/baseSepolia");
    const example = fs.readFileSync(path.join(__dirname, "..", "backend", "base-sepolia.env.example"), "utf8");
    const line = example.split(/\n/).find((item) => item.startsWith("LOTTERY_ADDRESS="));
    expect(line).to.equal(`LOTTERY_ADDRESS=${ADDRESSES.xLottery}`);
    expect(ADDRESSES.deprecatedXLottery.toLowerCase()).to.not.equal(ADDRESSES.xLottery.toLowerCase());
    const runner = fs.readFileSync(path.join(__dirname, "..", "scripts", "run-backend-base-sepolia.js"), "utf8");
    expect(runner).to.include("main()");
    expect(runner).to.not.include(ADDRESSES.deprecatedXLottery);
    expect(fs.existsSync(path.join(__dirname, "..", "scripts", "testnet-flow-base-sepolia.js"))).to.equal(false);
    expect(fs.existsSync(path.join(__dirname, "..", "scripts", "read-lottery-state.js"))).to.equal(true);
  });

  it("redacts bearer tokens and labeled secrets, and refuses a half-set environment", function () {
    const leaked = "Bearer super-secret-token private_key=0x" + "11".repeat(32);
    expect(redactSecrets(leaked)).to.not.include("super-secret-token");
    expect(redactSecrets(leaked)).to.not.include("11".repeat(32));
    expect(redactSecrets("https://user:hunter2@example.com/rpc?apikey=abc")).to.not.include("hunter2");
    expect(redactSecrets("https://user:hunter2@example.com/rpc?apikey=abc")).to.not.include("abc");
    expect(safeErrorText({ shortMessage: "execution reverted", message: "Bearer abc" })).to.equal("execution reverted");

    expect(parseBackendEnv({})).to.equal(null);
    expect(() => parseBackendEnv({ BACKEND_PRIVATE_KEY: TEST_KEY })).to.throw(/both BACKEND_PRIVATE_KEY and LOTTERY_ADDRESS/);
    expect(() =>
      parseBackendEnv({ BACKEND_PRIVATE_KEY: "not-a-key", LOTTERY_ADDRESS: CURRENT_LOTTERY })
    ).to.throw(/32-byte hex/);
    try {
      parseBackendEnv({ BACKEND_PRIVATE_KEY: "not-a-key", LOTTERY_ADDRESS: CURRENT_LOTTERY });
      expect.fail("expected invalid key");
    } catch (err) {
      expect(err.message).to.not.include("not-a-key");
    }
    expect(() =>
      parseBackendEnv({ BACKEND_PRIVATE_KEY: TEST_KEY, LOTTERY_ADDRESS: ethers.ZeroAddress, X_CLIENT_MODE: "mock" })
    ).to.throw(/non-zero/);
    expect(() =>
      parseBackendEnv({
        BACKEND_PRIVATE_KEY: TEST_KEY,
        LOTTERY_ADDRESS: CURRENT_LOTTERY,
        RPC_URL: "file:///tmp/rpc",
        X_CLIENT_MODE: "mock",
      })
    ).to.throw(/http or https/);

    const cfg = parseBackendEnv({
      BACKEND_PRIVATE_KEY: TEST_KEY.slice(2),
      LOTTERY_ADDRESS: CURRENT_LOTTERY.toLowerCase(),
      BIND_CHAIN_ID: "84532",
      X_CLIENT_MODE: "mock",
      NODE_ENV: "test",
    });
    expect(cfg.privateKey).to.equal(TEST_KEY);
    expect(cfg.lotteryAddress).to.equal(CURRENT_LOTTERY);
    expect(cfg.chainId).to.equal(84532);
  });

  it("ignores blank env-file values so they cannot wipe a key", function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-lottery-env-"));
    const filePath = path.join(dir, "backend.env");
    fs.writeFileSync(filePath, "BACKEND_PRIVATE_KEY=\nLOTTERY_ADDRESS=0x0000000000000000000000000000000000000001\n");
    const previousKey = process.env.BACKEND_PRIVATE_KEY;
    const previousLottery = process.env.LOTTERY_ADDRESS;
    process.env.BACKEND_PRIVATE_KEY = TEST_KEY;
    delete process.env.LOTTERY_ADDRESS;
    try {
      loadEnvFile(filePath, { override: true });
      expect(process.env.BACKEND_PRIVATE_KEY).to.equal(TEST_KEY);
      expect(process.env.LOTTERY_ADDRESS).to.equal("0x0000000000000000000000000000000000000001");
    } finally {
      if (previousKey === undefined) delete process.env.BACKEND_PRIVATE_KEY;
      else process.env.BACKEND_PRIVATE_KEY = previousKey;
      if (previousLottery === undefined) delete process.env.LOTTERY_ADDRESS;
      else process.env.LOTTERY_ADDRESS = previousLottery;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("builds a mock-mode backend from env without printing the key", function () {
    const backend = loadBackendFromEnv({
      BACKEND_PRIVATE_KEY: TEST_KEY,
      LOTTERY_ADDRESS: CURRENT_LOTTERY,
      X_CLIENT_MODE: "mock",
      NODE_ENV: "test",
      RPC_URL: "http://127.0.0.1:1",
      BIND_CHAIN_ID: "84532",
    });
    try {
      expect(backend).to.be.instanceOf(LotteryBackend);
      expect(backend.lotteryAddress).to.equal(CURRENT_LOTTERY);
      expect(backend.xClient).to.be.instanceOf(MockXApiClient);
      expect(loadBackendFromEnv({})).to.equal(null);
    } finally {
      backend.provider.destroy();
    }
  });

  it("rejects a corrupt snapshot file and rebuilds the root from addresses", async function () {
    const [signer] = await ethers.getSigners();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-lottery-snap-"));
    const snapPath = path.join(dir, "snapshots.json");
    const lotteryAddress = "0x0000000000000000000000000000000000000001";
    fs.writeFileSync(snapPath, "{");
    expect(
      () =>
        new LotteryBackend({
          provider: ethers.provider,
          signer,
          lotteryAddress,
          snapshotsPath: snapPath,
        })
    ).to.throw(/not valid JSON/);

    const addresses = [signer.address, "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"];
    const tree = buildStandardTree(addresses);
    fs.writeFileSync(
      snapPath,
      JSON.stringify({
        snapshots: {
          0: { addresses: tree.addresses, root: ethers.ZeroHash, rosterURI: "local://lottery/0" },
        },
      })
    );
    const backend = new LotteryBackend({
      provider: ethers.provider,
      signer,
      lotteryAddress,
      snapshotsPath: snapPath,
    });
    const loaded = backend.snapshots.get("0");
    expect(loaded.addresses).to.deep.equal(tree.addresses);
    expect(loaded.root).to.equal(tree.root);
    expect(loaded.root).to.not.equal(ethers.ZeroHash);
    backend._persistSnapshots();
    expect(fs.statSync(snapPath).mode & 0o777).to.equal(0o600);

    fs.writeFileSync(
      snapPath,
      JSON.stringify({ snapshots: { 0: { addresses: ["not-an-address"] } } })
    );
    expect(
      () =>
        new LotteryBackend({
          provider: ethers.provider,
          signer,
          lotteryAddress,
          snapshotsPath: snapPath,
        })
    ).to.throw(/invalid address/);
    expect(() => requireLotteryId(-1)).to.throw(/non-negative/);
    expect(requireLotteryId(0n)).to.equal(0n);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("binds with a user access token without the test fixture flag", async function () {
    const [user] = await ethers.getSigners();
    const oauth = {
      async getMe(token) {
        expect(token).to.equal("user-token");
        return { id: "42", username: "alice", subscription_type: "Premium" };
      },
    };
    const service = new BindingService(new MemoryBindingStore(), {
      chainId: 31337,
      oauthClient: oauth,
      allowTrustedUserFixture: true,
    });
    const { message } = service.createMessage({
      address: user.address,
      authenticatedUser: { id: "42", username: "alice", subscription_type: "Premium" },
    });
    service.allowTrustedUserFixture = false;
    const record = await service.bindWithUserAccessToken({
      message,
      signature: await user.signMessage(message),
      accessToken: "user-token",
    });
    expect(record.xUserId).to.equal("42");
    expect(record.address).to.equal(user.address);
    expect(record.isPremium).to.equal(true);

    await expect(service.bindWithUserAccessToken({ message, signature: "0x", accessToken: "" })).to.be.rejectedWith(
      /access token/
    );
  });

  it("rejects a bind message with a non-numeric expiry and a too-long lifetime", function () {
    const lines = buildBindMessage({
      xUserId: "1",
      address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
      nonce: "abc",
      chainId: 31337,
      expiresAt: 4_000_000_000,
    }).split("\n");
    lines[5] = "expiresAt: never";
    expect(() => parseBindMessage(lines.join("\n"))).to.throw(/expiresAt/);

    const service = new BindingService(new MemoryBindingStore(), { allowTrustedUserFixture: true, ttlSeconds: 60 });
    expect(() =>
      service.createMessage({
        address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
        authenticatedUser: { id: "1", subscription_type: "Premium" },
        expiresAt: Math.floor(Date.now() / 1000) + 10_000,
      })
    ).to.throw(/lifetime/);
  });

  it("retries only transient RPC failures", function () {
    expect(isTransientRpcError({ code: "NETWORK_ERROR", message: "socket hang up" })).to.equal(true);
    expect(isTransientRpcError(new Error("Timed out waiting for VRF fulfillment of lottery 1"))).to.equal(true);
    expect(isTransientRpcError(new Error("execution reverted: Not enough participants"))).to.equal(false);
    expect(isTransientRpcError(new Error("No participant snapshot stored for lottery 1"))).to.equal(false);
  });

  it("keeps mock mode and hides live credentials from JSON", async function () {
    const mock = createXClient({ mode: "mock", nodeEnv: "test", mockInteractions: { "7:retweeted_by": [{ id: "1" }] } });
    const users = await mock.fetchInteractions("7", "retweeted_by");
    expect(users.users.map((user) => user.id)).to.deep.equal(["1"]);
    await expect(mock.fetchInteractions("7", "quoted_by")).to.be.rejectedWith(/Unsupported official interaction type/);

    const live = new LiveXApiClient({ bearerToken: "super-secret-token" });
    expect(live.bearerToken).to.equal("super-secret-token");
    expect(JSON.stringify(live)).to.not.include("super-secret-token");

    const oauth = new XOAuth2PkceClient({
      clientId: "client-id",
      clientSecret: "client-secret-value",
      redirectUri: "https://example.com/callback",
      tokenUrl: "https://api.x.com/2/users/1/likes",
      http: { async request() { throw new Error("network should not be called"); } },
    });
    expect(JSON.stringify(oauth)).to.not.include("client-secret-value");
    await expect(oauth.exchangeAuthorizationCode({ code: "c", codeVerifier: "v" })).to.be.rejectedWith(/write\/automation/);
  });

  it("writes the binding file so only the owner can read it", async function () {
    const [user] = await ethers.getSigners();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "x-lottery-bind-"));
    const filePath = path.join(dir, "bindings.json");
    const service = new BindingService(new FileBindingStore(filePath), { allowTrustedUserFixture: true });
    const authenticatedUser = { id: "9", username: "nina", subscription_type: "Basic" };
    const { message } = service.createMessage({ address: user.address, authenticatedUser });
    await service.bind({ message, signature: await user.signMessage(message), authenticatedUser });
    expect(fs.statSync(filePath).mode & 0o777).to.equal(0o600);
    fs.writeFileSync(filePath, "not-json");
    expect(() => new FileBindingStore(filePath)).to.throw(/not valid JSON/);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
