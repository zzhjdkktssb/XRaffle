const fs = require("fs");
const { ethers } = require("ethers");
const { BindingService, FileBindingStore, MemoryBindingStore } = require("./bindings");
const { safeErrorText } = require("./config");
const { readJsonFile, writeJsonAtomic } = require("./persist");
const { assessPremiumStatus } = require("./xClient");
const {
  buildStandardTree,
  proofFor,
  selectWinners,
  rosterContentHash,
  normalizeAddress,
  sortAddresses,
} = require("./merkle");

const LOTTERY_ABI = [
  "function nextLotteryId() view returns (uint256)",
  "function submitParticipantsRoot(uint256 lotteryId, bytes32 root, uint256 participantCount, string rosterURI, bytes32 rosterHash)",
  "function setWinnersWithProofs(uint256 lotteryId, address[] winners, bytes32[][] proofs)",
  "function lockSnapshot(uint256 lotteryId)",
  "function requestDraw(uint256 lotteryId)",
  "function getWinners(uint256 lotteryId) view returns (address[])",
  "function lotteryRandomWord(uint256 lotteryId) view returns (uint256)",
  "function deriveWinningIndices(uint256 randomWord, uint256 participantCount, uint256 winnerCount) pure returns (uint256[])",
  "function verifyParticipant(uint256 lotteryId, uint256 index, address participant, bytes32[] proof) view returns (bool)",
  "function getLottery(uint256 lotteryId) view returns (tuple(address organizer, string xPostId, uint256 prizeValue, uint256 stakeAmount, address stakeToken, uint256 drawTime, uint8 status, bytes32 participantsRoot, uint256 snapshotTime, address[] winners, uint256 winnerCount, bool prizesDistributed, uint256 participantCount, string rosterURI, bytes32 rosterHash, uint256 challengePeriod, uint256 disputeWindow, uint256 disputeBondAmount, uint256 claimPeriod, uint256 resolutionDelay, uint256 winnersSetAt, uint256 prizePerWinner, uint256 remainder, bool rootChallenged))",
  "event RandomnessRequested(uint256 indexed lotteryId, uint256 requestId)",
  "event RandomnessFulfilled(uint256 indexed lotteryId, uint256 indexed requestId, uint256 randomWord)",
  "event WinnersDrawn(uint256 indexed lotteryId, address[] winners)",
];

const STATUS = {
  Created: 0,
  Staked: 1,
  SnapshotLocked: 2,
  Drawing: 3,
  Drawn: 4,
};
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const REPLY_TYPES = new Set(["replies", "replied", "search/recent"]);

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function statusCode(status) {
  const code = Number(status);
  if (!Number.isInteger(code)) throw new Error("Lottery status is not a number");
  return code;
}

function requireLotteryId(lotteryId) {
  if (typeof lotteryId === "bigint") {
    if (lotteryId < 0n) throw new Error("lotteryId must be a non-negative integer");
    return lotteryId;
  }
  if (typeof lotteryId === "number") {
    if (!Number.isSafeInteger(lotteryId) || lotteryId < 0) {
      throw new Error("lotteryId must be a non-negative integer");
    }
    return lotteryId;
  }
  if (typeof lotteryId === "string" && /^\d+$/.test(lotteryId)) return lotteryId;
  throw new Error("lotteryId must be a non-negative integer");
}

function normalizeSnapshotRecord(record, lotteryId) {
  if (!record || !Array.isArray(record.addresses) || record.addresses.length === 0) {
    throw new Error(`Snapshot for lottery ${lotteryId} is missing addresses`);
  }
  let addresses;
  try {
    addresses = sortAddresses(record.addresses);
  } catch {
    throw new Error(`Snapshot for lottery ${lotteryId} has an invalid address`);
  }
  const tree = buildStandardTree(addresses);
  return {
    addresses: tree.addresses,
    root: tree.root,
    rosterURI: typeof record.rosterURI === "string" ? record.rosterURI : `local://lottery/${lotteryId}`,
    rosterHash: rosterContentHash(tree.addresses),
  };
}

/**
 * Retry chain reads and broadcasts that fail because the RPC blipped.
 * A contract revert is not retried: repeating it will fail the same way.
 */
function isTransientRpcError(err) {
  if (!err) return false;
  const transientCodes = new Set([
    "NETWORK_ERROR",
    "SERVER_ERROR",
    "TIMEOUT",
    "NONCE_EXPIRED",
    "REPLACEMENT_UNDERPRICED",
    "UNKNOWN_ERROR",
  ]);
  if (err.code && transientCodes.has(err.code)) return true;
  const message = String(err.shortMessage || err.message || "");
  if (/revert|execution reverted|invalid argument|CALL_EXCEPTION/i.test(message)) return false;
  return /timeout|timed out|ECONNRESET|ETIMEDOUT|ENETUNREACH|EAI_AGAIN|socket hang up|nonce too low|already known|replacement transaction underpriced|insufficient funds for gas/i.test(
    message
  );
}

class LotteryBackend {
  constructor({
    provider,
    signer,
    lotteryAddress,
    bindings,
    xClient,
    snapshotsPath,
    premiumTtlSeconds,
  } = {}) {
    if (!provider) throw new Error("provider is required");
    if (!signer) throw new Error("signer is required");
    if (!ethers.isAddress(lotteryAddress) || ethers.getAddress(lotteryAddress) === ethers.ZeroAddress) {
      throw new Error("lotteryAddress must be a non-zero Ethereum address");
    }
    this.provider = provider;
    this.signer = signer;
    this.lotteryAddress = ethers.getAddress(lotteryAddress);
    this.contract = new ethers.Contract(lotteryAddress, LOTTERY_ABI, signer);
    this.bindings = bindings || new BindingService(new MemoryBindingStore());
    this.xClient = xClient || null;
    this.snapshotsPath = snapshotsPath || null;
    this.premiumTtlSeconds = premiumTtlSeconds !== undefined ? Number(premiumTtlSeconds) : 24 * 60 * 60;
    this.snapshots = new Map();
    this._loadSnapshots();
    this._listening = false;
  }

  _loadSnapshots() {
    if (!this.snapshotsPath || !fs.existsSync(this.snapshotsPath)) return;
    const raw = readJsonFile(this.snapshotsPath, "snapshot file");
    const entries = raw.snapshots;
    if (!entries || typeof entries !== "object" || Array.isArray(entries)) {
      throw new Error("Snapshot file is missing a snapshots object");
    }
    for (const [lotteryId, record] of Object.entries(entries)) {
      if (!/^\d+$/.test(String(lotteryId))) {
        throw new Error(`Snapshot file has an invalid lottery id "${lotteryId}"`);
      }
      this.snapshots.set(String(lotteryId), normalizeSnapshotRecord(record, lotteryId));
    }
  }

  _persistSnapshots() {
    if (!this.snapshotsPath) return;
    const snapshots = {};
    for (const [lotteryId, record] of this.snapshots.entries()) snapshots[lotteryId] = record;
    writeJsonAtomic(this.snapshotsPath, { snapshots });
  }

  createBindMessage(args) {
    return this.bindings.createMessage(args);
  }

  bindWallet(args) {
    return this.bindings.bind(args);
  }

  generateMerkleTree(participants) {
    const tree = buildStandardTree(participants);
    // `tree` is included so older callers can pass either the flat result or `{ tree }`.
    return { ...tree, tree };
  }

  getProof(tree, address) {
    const source = tree.proofs ? tree : tree.tree;
    return proofFor(source, address);
  }

  _requireXClient() {
    if (!this.xClient) {
      throw new Error("xClient is required. Refusing to read interactions without an explicit X client.");
    }
  }

  _assertReplyWindow(types, options) {
    if (!types.some((type) => REPLY_TYPES.has(type))) return;
    const started = options.campaignStartedAt ?? options.postCreatedAt;
    if (started === undefined || started === null || started === "") {
      throw new Error("Reply eligibility requires campaignStartedAt because search/recent only covers 7 days");
    }
    const startedMs = Number(started) < 1e12 ? Number(started) * 1000 : Number(started);
    const age = (options.nowMs ?? Date.now()) - startedMs;
    if (age > SEVEN_DAYS_MS && !options.allowFullArchive) {
      throw new Error(
        "Campaign is older than 7 days; search/recent cannot prove reply eligibility. Use search/all (allowFullArchive) or refuse the snapshot."
      );
    }
  }

  async _fetchDetailed(postId, interactionType, options) {
    const useArchive = REPLY_TYPES.has(interactionType) && options.allowFullArchive;
    const type = useArchive ? "search/all" : interactionType;
    const fetched = await this.xClient.fetchInteractions(postId, type);
    if (Array.isArray(fetched)) {
      return { users: fetched, incomplete: false, capReached: false };
    }
    return {
      users: fetched.users || [],
      incomplete: Boolean(fetched.incomplete),
      capReached: Boolean(fetched.capReached),
    };
  }

  async collectEligibleParticipants(postId, interactionType = "retweeted_by", options = {}) {
    this._requireXClient();
    const types = options.interactionTypes || (Array.isArray(interactionType) ? interactionType : [interactionType]);
    this._assertReplyWindow(types, options);
    let merged = null;
    let incomplete = false;
    let capReached = false;
    for (const type of types) {
      const detailed = await this._fetchDetailed(postId, type, options);
      incomplete = incomplete || detailed.incomplete;
      capReached = capReached || detailed.capReached;
      const page = new Map(detailed.users.map((user) => [String(user.id), user]));
      if (!merged) {
        merged = page;
      } else {
        for (const id of [...merged.keys()]) {
          if (!page.has(id)) merged.delete(id);
        }
      }
    }
    if ((incomplete || capReached) && !options.allowIncomplete) {
      const error = new Error("Interaction dataset is incomplete; refusing to submit snapshot");
      error.incomplete = incomplete;
      error.capReached = capReached;
      throw error;
    }
    const users = [...(merged ? merged.values() : [])];
    const rejected = [];
    const eligible = [];
    const seen = new Set();
    const nowSec = options.nowSec ?? Math.floor(Date.now() / 1000);
    for (const user of users) {
      const xUserId = String(user.id);
      const binding = this.bindings.getBindingForXUser ? this.bindings.getBindingForXUser(xUserId) : null;
      const address = binding ? binding.address : this.bindings.getAddressForXUser(xUserId);
      if (!address) {
        rejected.push({ xUserId, reason: "unbound" });
        continue;
      }
      if (options.requirePremium !== false) {
        let current = binding;
        const fresh =
          current &&
          current.subscriptionCheckedAt &&
          nowSec - Number(current.subscriptionCheckedAt) <= this.premiumTtlSeconds;
        if (!fresh) {
          const token = options.accessTokens && options.accessTokens[xUserId];
          if (token && this.bindings.refreshPremium) {
            current = await this.bindings.refreshPremium(xUserId, token);
          } else {
            rejected.push({ xUserId, address, reason: "stale_premium" });
            continue;
          }
        }
        const assessment = assessPremiumStatus(
          { id: xUserId, subscription_type: current.subscriptionType },
          { source: current.subscriptionSource, authenticatedUserId: xUserId }
        );
        if (!assessment.reliable || !assessment.isPremium) {
          rejected.push({ xUserId, address, reason: "not_premium", detail: assessment.reason });
          continue;
        }
      }
      if (options.requireFollow) {
        const token = options.accessTokens && options.accessTokens[xUserId];
        if (!token || !options.organizerXUserId || !this.xClient.checkConnectionStatus) {
          rejected.push({ xUserId, address, reason: "follow_unverified" });
          continue;
        }
        const connection = await this.xClient.checkConnectionStatus(options.organizerXUserId, token);
        if (!connection.reliable || !connection.following) {
          rejected.push({ xUserId, address, reason: "not_following" });
          continue;
        }
      }
      if (seen.has(address)) {
        rejected.push({ xUserId, address, reason: "duplicate_wallet" });
        continue;
      }
      seen.add(address);
      eligible.push({ xUserId, address, username: (binding && binding.username) || user.username });
    }
    return {
      users,
      eligible,
      rejected,
      addresses: sortAddresses(eligible.map((row) => row.address)),
      incomplete,
      capReached,
    };
  }

  async submitParticipants(lotteryId, participants, { rosterURI } = {}) {
    requireLotteryId(lotteryId);
    const tree = buildStandardTree(participants);
    const uri = rosterURI || `local://lottery/${lotteryId}`;
    const rosterHash = rosterContentHash(tree.addresses);
    const tx = await this.contract.submitParticipantsRoot(lotteryId, tree.root, tree.addresses.length, uri, rosterHash);
    const receipt = await tx.wait();
    const record = {
      addresses: tree.addresses,
      root: tree.root,
      rosterURI: uri,
      rosterHash,
    };
    this.snapshots.set(String(lotteryId), record);
    this._persistSnapshots();
    return { ...tree, tree, rosterURI: uri, rosterHash, txHash: receipt.hash };
  }

  async snapshotAndSubmit(lotteryId, postId, interactionType = "retweeted_by", options = {}) {
    requireLotteryId(lotteryId);
    const collected = await this.collectEligibleParticipants(postId, interactionType, options);
    if (collected.incomplete || collected.capReached) {
      throw new Error("Interaction dataset is incomplete; refusing to submit snapshot");
    }
    const submitted = await this.submitParticipants(lotteryId, collected.addresses, options);
    return { ...collected, ...submitted };
  }

  async waitForRandomness(lotteryId, { timeoutMs = 60_000, pollMs = 200 } = {}) {
    requireLotteryId(lotteryId);
    const id = BigInt(lotteryId);
    const readIfReady = async () => {
      const lot = await this.contract.getLottery(lotteryId);
      if (statusCode(lot.status) === STATUS.Drawn) {
        return await this.contract.lotteryRandomWord(lotteryId);
      }
      return null;
    };
    const already = await readIfReady();
    if (already !== null) return already;
    let timer;
    let poller;
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (value, error) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearInterval(poller);
        this.contract.off("RandomnessFulfilled", onFulfilled);
        if (error) reject(error);
        else resolve(value);
      };
      const onFulfilled = (eventLotteryId, _requestId, randomWord) => {
        if (BigInt(eventLotteryId) === id) finish(randomWord);
      };
      this.contract.on("RandomnessFulfilled", onFulfilled);
      poller = setInterval(() => {
        readIfReady()
          .then((word) => {
            if (word !== null) finish(word);
          })
          .catch((err) => finish(undefined, err));
      }, pollMs);
      timer = setTimeout(() => {
        finish(undefined, new Error(`Timed out waiting for VRF fulfillment of lottery ${lotteryId}`));
      }, timeoutMs);
    });
  }

  selectWinners(participants, randomSeed, winnerCount) {
    return selectWinners(participants, randomSeed, winnerCount);
  }

  async setWinners(lotteryId, winners, options = {}) {
    requireLotteryId(lotteryId);
    if (!Array.isArray(winners) || winners.length === 0) {
      throw new Error("winners must be a non-empty address list");
    }
    const participants = options.participants || (this.snapshots.get(String(lotteryId)) || {}).addresses;
    if (!participants || participants.length === 0) {
      throw new Error("Winner proofs are mandatory and require the participant snapshot");
    }
    const tree = options.tree && options.tree.proofs ? options.tree : buildStandardTree(participants);
    const onChain = await this.contract.getLottery(lotteryId);
    if (String(onChain.participantsRoot).toLowerCase() !== String(tree.root).toLowerCase()) {
      throw new Error("Local snapshot root does not match the on-chain participants root");
    }
    const proofs = winners.map((address) => proofFor(tree, address));
    const tx = await this.contract.setWinnersWithProofs(lotteryId, winners, proofs);
    const receipt = await tx.wait();
    return { winners, txHash: receipt.hash };
  }

  async finalizeDraw(lotteryId, { timeoutMs, pollMs } = {}) {
    requireLotteryId(lotteryId);
    const randomWord = await this.waitForRandomness(lotteryId, { timeoutMs, pollMs });
    const lot = await this.contract.getLottery(lotteryId);
    const snapshot = this.snapshots.get(String(lotteryId));
    if (!snapshot || snapshot.addresses.length === 0) {
      throw new Error(`No participant snapshot stored for lottery ${lotteryId}`);
    }
    const winners = this.selectWinners(snapshot.addresses, randomWord, Number(lot.winnerCount));
    const result = await this.setWinners(lotteryId, winners, { participants: snapshot.addresses });
    return { randomWord, winners: result.winners, txHash: result.txHash };
  }

  async _retry(fn, { attempts = 5, baseMs = 200 } = {}) {
    let last;
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        return await fn();
      } catch (err) {
        last = err;
        const more = attempt + 1 < attempts;
        if (!more || !isTransientRpcError(err)) throw err;
        await sleep(baseMs * 2 ** attempt);
      }
    }
    throw last;
  }

  async reconcilePending(options = {}) {
    const nextRaw = await this.contract.nextLotteryId();
    const next = Number(nextRaw);
    if (!Number.isSafeInteger(next) || next < 0) {
      throw new Error("nextLotteryId is too large to reconcile in this process");
    }
    const report = [];
    for (let id = 0; id < next; id += 1) {
      try {
        const lot = await this.contract.getLottery(id);
        const status = statusCode(lot.status);
        const now = (await this.provider.getBlock("latest")).timestamp;
        if (status === STATUS.Staked && lot.participantsRoot !== ethers.ZeroHash && !lot.rootChallenged) {
          if (now >= Number(lot.snapshotTime) + Number(lot.challengePeriod)) {
            await this._retry(() => this.contract.lockSnapshot(id).then((tx) => tx.wait()));
            report.push({ id, action: "lockSnapshot" });
          }
        } else if (status === STATUS.SnapshotLocked && now >= Number(lot.drawTime)) {
          await this._retry(() => this.contract.requestDraw(id).then((tx) => tx.wait()));
          report.push({ id, action: "requestDraw" });
        } else if (status === STATUS.Drawn && (!lot.winners || lot.winners.length === 0)) {
          await this._retry(() => this.finalizeDraw(id, options));
          report.push({ id, action: "finalizeDraw" });
        }
      } catch (err) {
        report.push({ id, error: err.message || String(err) });
      }
    }
    return report;
  }

  startListening(options = {}) {
    if (this._listening) return;
    this._listening = true;
    this.reconcilePending(options).catch((err) => {
      console.error("Startup reconciliation failed:", safeErrorText(err));
    });
    this.contract.on("RandomnessRequested", async (lotteryId) => {
      try {
        await this._retry(() => this.finalizeDraw(lotteryId, options));
      } catch (err) {
        console.error(`Failed to finalize lottery ${lotteryId}:`, safeErrorText(err));
      }
    });
  }
}

function createFileBindings(filePath, options = {}) {
  return new BindingService(new FileBindingStore(filePath), options);
}

module.exports = {
  LOTTERY_ABI,
  LotteryBackend,
  leafHash: require("./merkle").participantLeaf,
  createFileBindings,
  normalizeAddress,
  isTransientRpcError,
  requireLotteryId,
};
