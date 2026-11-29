const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");
const { MerkleTree } = require("merkletreejs");
const keccak256 = require("keccak256");
const { BindingService, FileBindingStore, MemoryBindingStore } = require("./bindings");
const { assessPremiumStatus, createXClient } = require("./xClient");

const LOTTERY_ABI = [
  "function setWinners(uint256 lotteryId, address[] calldata winners) external",
  "function setWinnersWithProofs(uint256 lotteryId, address[] calldata winners, bytes32[][] calldata proofs) external",
  "function submitParticipantsRoot(uint256 lotteryId, bytes32 root) external",
  "function getLottery(uint256 lotteryId) external view returns (tuple(address organizer, string xPostId, uint256 prizeValue, uint256 stakeAmount, address stakeToken, uint256 drawTime, uint8 status, bytes32 participantsRoot, uint256 snapshotTime, address[] winners, uint256 winnerCount, bool prizesDistributed))",
  "function lotteryRandomWord(uint256 lotteryId) external view returns (uint256)",
  "function verifyParticipant(uint256 lotteryId, address participant, bytes32[] calldata proof) external view returns (bool)",
  "event RandomnessRequested(uint256 indexed lotteryId, uint256 requestId)",
  "event RandomnessFulfilled(uint256 indexed lotteryId, uint256 indexed requestId, uint256 randomWord)",
  "event WinnersDrawn(uint256 indexed lotteryId, address[] winners)",
];

const STATUS_DRAWN = 4n;

function normalizeAddress(address) {
  return ethers.getAddress(address);
}

function leafHash(address) {
  const packed = ethers.getBytes(ethers.solidityPacked(["address"], [normalizeAddress(address)]));
  return keccak256(Buffer.from(packed));
}

class LotteryBackend {
  /**
   * @param {object} options
   * @param {import("ethers").Provider} options.provider
   * @param {import("ethers").Signer} options.signer  authorized backend signer
   * @param {string} options.lotteryAddress
   * @param {BindingService} [options.bindings]
   * @param {object} [options.xClient]
   */
  constructor({ provider, signer, lotteryAddress, bindings, xClient, snapshotsPath } = {}) {
    if (!provider) throw new Error("provider is required");
    if (!signer) throw new Error("signer is required");
    if (!lotteryAddress) throw new Error("lotteryAddress is required");

    this.provider = provider;
    this.signer = signer;
    this.lotteryAddress = lotteryAddress;
    this.contract = new ethers.Contract(lotteryAddress, LOTTERY_ABI, signer);
    this.bindings = bindings || new BindingService(new MemoryBindingStore());
    this.xClient = xClient || createXClient({ mode: "mock" });
    this.snapshotsPath = snapshotsPath || null;
    this.snapshots = new Map();
    this._loadSnapshots();
    this._listening = false;
  }

  _loadSnapshots() {
    if (!this.snapshotsPath || !fs.existsSync(this.snapshotsPath)) {
      return;
    }
    const raw = JSON.parse(fs.readFileSync(this.snapshotsPath, "utf8"));
    for (const [lotteryId, record] of Object.entries(raw.snapshots || {})) {
      this.snapshots.set(String(lotteryId), {
        addresses: (record.addresses || []).map(normalizeAddress),
        root: record.root,
      });
    }
  }

  _persistSnapshots() {
    if (!this.snapshotsPath) {
      return;
    }
    const dir = path.dirname(this.snapshotsPath);
    fs.mkdirSync(dir, { recursive: true });
    const snapshots = {};
    for (const [lotteryId, record] of this.snapshots.entries()) {
      snapshots[lotteryId] = record;
    }
    const tmp = `${this.snapshotsPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ snapshots }, null, 2));
    fs.renameSync(tmp, this.snapshotsPath);
  }

  createBindMessage({ xUserId, address, nonce, authenticatedUser }) {
    return this.bindings.createMessage({ xUserId, address, nonce, authenticatedUser });
  }

  bindWallet({ message, signature, authenticatedUser, accessToken }) {
    if (accessToken && !authenticatedUser && this.bindings.bindWithUserAccessToken) {
      return this.bindings.bindWithUserAccessToken({ message, signature, accessToken });
    }
    return this.bindings.bind({ message, signature, authenticatedUser });
  }

  generateMerkleTree(participants) {
    const unique = [...new Set(participants.map(normalizeAddress))].sort();
    const leaves = unique.map(leafHash);
    const tree = new MerkleTree(leaves, keccak256, { sortPairs: true });
    return { addresses: unique, root: tree.getHexRoot(), tree };
  }

  generateMerkleRoot(participants) {
    const { root, tree, addresses } = this.generateMerkleTree(participants);
    return { root, tree, addresses };
  }

  getProof(tree, address) {
    return tree.getHexProof(leafHash(address));
  }

  /**
   * Fetch official interactions, keep users who bound a wallet after GET /2/users/me,
   * and (by default) whose Premium status was read from that user-context response.
   * List fields such as `verified` or `verified_type` are never treated as Premium.
   * Unbound or non-premium users are dropped (listed in the return value for visibility).
   */
  async collectEligibleParticipants(postId, interactionType = "retweeted_by", { requirePremium = true } = {}) {
    const fetched = await this.xClient.fetchInteractions(postId, interactionType);
    const users = Array.isArray(fetched) ? fetched : fetched.users || [];
    const rejected = [];
    const eligible = [];
    const seen = new Set();

    for (const user of users) {
      const xUserId = String(user.id);
      const binding = this.bindings.getBindingForXUser
        ? this.bindings.getBindingForXUser(xUserId)
        : null;
      const address = binding ? binding.address : this.bindings.getAddressForXUser(xUserId);
      if (!address) {
        rejected.push({ xUserId, reason: "unbound" });
        continue;
      }
      if (requirePremium) {
        const assessment = assessPremiumStatus(
          {
            id: xUserId,
            subscription_type: binding ? binding.subscriptionType : undefined,
          },
          {
            source: binding && binding.subscriptionSource,
            authenticatedUserId:
              binding && binding.subscriptionSource === "users_me" ? xUserId : undefined,
          }
        );
        if (!assessment.reliable || !assessment.isPremium) {
          rejected.push({
            xUserId,
            address,
            reason: "not_premium",
            detail: assessment.reason,
          });
          continue;
        }
      }
      if (seen.has(address)) {
        rejected.push({ xUserId, address, reason: "duplicate_wallet" });
        continue;
      }
      seen.add(address);
      eligible.push({
        xUserId,
        address,
        username: (binding && binding.username) || user.username,
      });
    }

    return { users, eligible, rejected, addresses: eligible.map((row) => row.address) };
  }

  async submitParticipants(lotteryId, participants) {
    const { root, tree, addresses } = this.generateMerkleTree(participants);
    if (addresses.length === 0) {
      throw new Error("No eligible participants to submit");
    }
    const tx = await this.contract.submitParticipantsRoot(lotteryId, root);
    const receipt = await tx.wait();
    this.snapshots.set(String(lotteryId), { addresses, root });
    this._persistSnapshots();
    return { root, tree, addresses, txHash: receipt.hash };
  }

  /**
   * Collect bound (and, by default, Premium-eligible) wallets for a post and submit the Merkle root.
   */
  async snapshotAndSubmit(lotteryId, postId, interactionType = "retweeted_by", options = {}) {
    const collected = await this.collectEligibleParticipants(postId, interactionType, options);
    const submitted = await this.submitParticipants(lotteryId, collected.addresses);
    return { ...collected, ...submitted };
  }

  /**
   * Wait until the contract has stored the VRF word. Uses RandomnessFulfilled
   * when available, and polls lottery status / lotteryRandomWord as a fallback.
   * Does not use a block-hash stand-in.
   */
  async waitForRandomness(lotteryId, { timeoutMs = 60_000, pollMs = 200 } = {}) {
    const id = BigInt(lotteryId);

    const readIfReady = async () => {
      const lot = await this.contract.getLottery(lotteryId);
      if (lot.status === STATUS_DRAWN || Number(lot.status) === 4) {
        return await this.contract.lotteryRandomWord(lotteryId);
      }
      return null;
    };

    const already = await readIfReady();
    if (already !== null) {
      return already;
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const cleanup = () => {
        if (timer) clearTimeout(timer);
        if (poller) clearInterval(poller);
        this.contract.off("RandomnessFulfilled", onFulfilled);
      };
      const finish = (value, error) => {
        if (settled) return;
        settled = true;
        cleanup();
        if (error) reject(error);
        else resolve(value);
      };

      const onFulfilled = (eventLotteryId, _requestId, randomWord) => {
        if (BigInt(eventLotteryId) === id) {
          finish(randomWord);
        }
      };

      this.contract.on("RandomnessFulfilled", onFulfilled);

      const poller = setInterval(() => {
        readIfReady()
          .then((word) => {
            if (word !== null) finish(word);
          })
          .catch((err) => finish(undefined, err));
      }, pollMs);

      const timer = setTimeout(() => {
        finish(undefined, new Error(`Timed out waiting for VRF fulfillment of lottery ${lotteryId}`));
      }, timeoutMs);
    });
  }

  /**
   * Deterministic winner selection from the on-chain VRF word and snapshot addresses.
   */
  selectWinners(participants, randomSeed, winnerCount) {
    if (winnerCount < 1) {
      throw new Error("winnerCount must be positive");
    }
    const unique = [...new Set(participants.map(normalizeAddress))];
    if (unique.length < winnerCount) {
      throw new Error("Not enough participants to fill winnerCount");
    }
    const seed = BigInt(randomSeed);
    const ranked = [...unique].sort((a, b) => {
      const hashA = ethers.keccak256(ethers.solidityPacked(["address", "uint256"], [a, seed]));
      const hashB = ethers.keccak256(ethers.solidityPacked(["address", "uint256"], [b, seed]));
      return hashA < hashB ? -1 : hashA > hashB ? 1 : 0;
    });
    return ranked.slice(0, winnerCount);
  }

  async setWinners(lotteryId, winners, options = {}) {
    const tree = options.tree || (options.participants
      ? this.generateMerkleTree(options.participants).tree
      : null);
    let tx;
    if (tree) {
      const proofs = winners.map((address) => this.getProof(tree, address));
      tx = await this.contract.setWinnersWithProofs(lotteryId, winners, proofs);
    } else {
      tx = await this.contract.setWinners(lotteryId, winners);
    }
    const receipt = await tx.wait();
    return { winners, txHash: receipt.hash };
  }

  /**
   * After VRF fulfillment, read lotteryRandomWord from the contract, pick winners, setWinners.
   */
  async finalizeDraw(lotteryId, { timeoutMs, pollMs } = {}) {
    const randomWord = await this.waitForRandomness(lotteryId, { timeoutMs, pollMs });
    const lot = await this.contract.getLottery(lotteryId);
    const snapshot = this.snapshots.get(String(lotteryId));
    if (!snapshot || snapshot.addresses.length === 0) {
      throw new Error(`No participant snapshot stored for lottery ${lotteryId}`);
    }
    const { tree } = this.generateMerkleTree(snapshot.addresses);
    const winners = this.selectWinners(snapshot.addresses, randomWord, Number(lot.winnerCount));
    const result = await this.setWinners(lotteryId, winners, { tree, participants: snapshot.addresses });
    return { randomWord, winners: result.winners, txHash: result.txHash };
  }

  startListening({ timeoutMs, pollMs } = {}) {
    if (this._listening) {
      return;
    }
    this._listening = true;
    this.contract.on("RandomnessRequested", async (lotteryId) => {
      try {
        await this.finalizeDraw(lotteryId, { timeoutMs, pollMs });
      } catch (err) {
        console.error(`Failed to finalize lottery ${lotteryId}:`, err.message || err);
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
  leafHash,
  createFileBindings,
};
