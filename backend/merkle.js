const { ethers } = require("ethers");

const MAX_WINNERS = 100;

function normalizeAddress(address) {
  return ethers.getAddress(address);
}

function sortAddresses(addresses) {
  return [...new Set(addresses.map(normalizeAddress))].sort((a, b) =>
    a.toLowerCase() < b.toLowerCase() ? -1 : a.toLowerCase() > b.toLowerCase() ? 1 : 0
  );
}

function participantLeaf(index, address) {
  const encoded = ethers.AbiCoder.defaultAbiCoder().encode(
    ["uint256", "address"],
    [BigInt(index), normalizeAddress(address)]
  );
  return ethers.keccak256(ethers.keccak256(encoded));
}

function hashPair(left, right) {
  const [first, second] =
    left.toLowerCase() < right.toLowerCase() ? [left, right] : [right, left];
  return ethers.keccak256(ethers.concat([first, second]));
}

/**
 * OpenZeppelin StandardMerkleTree layout: double-hash abi.encode(index, address),
 * sort leaves, then sort each pair while hashing.
 */
function buildStandardTree(addresses) {
  const ordered = sortAddresses(addresses);
  if (ordered.length === 0) {
    throw new Error("No eligible participants to submit");
  }
  const entries = ordered.map((address, index) => ({
    index,
    address,
    leaf: participantLeaf(index, address),
  }));
  const sorted = [...entries].sort((a, b) =>
    a.leaf.toLowerCase() < b.leaf.toLowerCase() ? -1 : a.leaf.toLowerCase() > b.leaf.toLowerCase() ? 1 : 0
  );
  const layers = [sorted.map((entry) => entry.leaf)];
  while (layers[layers.length - 1].length > 1) {
    const previous = layers[layers.length - 1];
    const next = [];
    for (let i = 0; i < previous.length; i += 2) {
      next.push(i + 1 < previous.length ? hashPair(previous[i], previous[i + 1]) : previous[i]);
    }
    layers.push(next);
  }
  const proofs = ordered.map((address) => {
    const leaf = participantLeaf(ordered.indexOf(address), address);
    let cursor = sorted.findIndex((entry) => entry.leaf.toLowerCase() === leaf.toLowerCase());
    const proof = [];
    for (let level = 0; level < layers.length - 1; level += 1) {
      const layer = layers[level];
      const sibling = cursor ^ 1;
      if (sibling < layer.length) proof.push(layer[sibling]);
      cursor = Math.floor(cursor / 2);
    }
    return proof;
  });
  return {
    addresses: ordered,
    entries,
    root: layers[layers.length - 1][0],
    proofs,
  };
}

function proofFor(tree, address) {
  const normalized = normalizeAddress(address);
  const index = tree.addresses.findIndex((item) => item.toLowerCase() === normalized.toLowerCase());
  if (index < 0) throw new Error("Address is not in the snapshot");
  return tree.proofs[index];
}

/**
 * Same hash-and-probe as XLotteryLogic.deriveWinningIndices.
 */
function deriveWinningIndices(randomWord, participantCount, winnerCount) {
  const count = Number(winnerCount);
  const n = BigInt(participantCount);
  if (count < 1 || count > MAX_WINNERS) throw new Error("Invalid winner count");
  if (n < BigInt(count)) throw new Error("Not enough participants");
  const seed = BigInt(randomWord);
  const indices = [];
  for (let i = 0; i < count; i += 1) {
    let salt = 0n;
    let idx;
    while (true) {
      const hashed = ethers.keccak256(
        ethers.AbiCoder.defaultAbiCoder().encode(["uint256", "uint256", "uint256"], [seed, BigInt(i), salt])
      );
      idx = BigInt(hashed) % n;
      if (!indices.some((existing) => existing === idx)) break;
      salt += 1n;
      if (salt > n) throw new Error("Probe failed");
    }
    indices.push(idx);
  }
  return indices;
}

function selectWinners(addresses, randomWord, winnerCount) {
  const ordered = sortAddresses(addresses);
  const indices = deriveWinningIndices(randomWord, ordered.length, winnerCount);
  return indices.map((index) => ordered[Number(index)]);
}

function rosterContentHash(addresses) {
  const ordered = sortAddresses(addresses);
  return ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(["address[]"], [ordered]));
}

module.exports = {
  MAX_WINNERS,
  normalizeAddress,
  sortAddresses,
  participantLeaf,
  hashPair,
  buildStandardTree,
  proofFor,
  deriveWinningIndices,
  selectWinners,
  rosterContentHash,
};
