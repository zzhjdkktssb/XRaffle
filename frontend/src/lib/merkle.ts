import {
  encodeAbiParameters,
  encodePacked,
  getAddress,
  keccak256,
  type Address,
  type Hex,
} from "viem"

export const MAX_WINNERS = 100

export function sortAddresses(accounts: readonly Address[]) {
  return [...new Set(accounts.map((account) => getAddress(account)))].sort((left, right) =>
    left.toLowerCase() < right.toLowerCase() ? -1 : left.toLowerCase() > right.toLowerCase() ? 1 : 0,
  )
}

/** OpenZeppelin StandardMerkleTree leaf: keccak256(keccak256(abi.encode(index, account))). */
export function participantLeaf(index: number | bigint, account: Address): Hex {
  const encoded = encodeAbiParameters(
    [{ type: "uint256" }, { type: "address" }],
    [BigInt(index), getAddress(account)],
  )
  return keccak256(keccak256(encoded))
}

function hashPair(left: Hex, right: Hex): Hex {
  const [first, second] = left.toLowerCase() < right.toLowerCase() ? [left, right] : [right, left]
  return keccak256(encodePacked(["bytes32", "bytes32"], [first, second]))
}

export function rosterContentHash(accounts: readonly Address[]): Hex {
  return keccak256(encodeAbiParameters([{ type: "address[]" }], [sortAddresses(accounts)]))
}

export function buildStandardTree(accounts: readonly Address[]) {
  const ordered = sortAddresses(accounts)
  if (ordered.length === 0) throw new Error("Roster is empty")
  const entries = ordered.map((address, index) => ({
    index,
    address,
    leaf: participantLeaf(index, address),
  }))
  const sorted = [...entries].sort((left, right) =>
    left.leaf.toLowerCase() < right.leaf.toLowerCase() ? -1 : left.leaf.toLowerCase() > right.leaf.toLowerCase() ? 1 : 0,
  )
  const layers: Hex[][] = [sorted.map((entry) => entry.leaf)]
  while (layers[layers.length - 1].length > 1) {
    const previous = layers[layers.length - 1]
    const next: Hex[] = []
    for (let index = 0; index < previous.length; index += 2) {
      next.push(index + 1 < previous.length ? hashPair(previous[index], previous[index + 1]) : previous[index])
    }
    layers.push(next)
  }
  const proofs = ordered.map((address) => {
    const leaf = participantLeaf(ordered.indexOf(address), address)
    let cursor = sorted.findIndex((entry) => entry.leaf.toLowerCase() === leaf.toLowerCase())
    const proof: Hex[] = []
    for (let level = 0; level < layers.length - 1; level += 1) {
      const layer = layers[level]
      const sibling = cursor ^ 1
      if (sibling < layer.length) proof.push(layer[sibling])
      cursor = Math.floor(cursor / 2)
    }
    return proof
  })
  return { accounts: ordered, entries, root: layers[layers.length - 1][0], proofs }
}

export function merkleRootAndProofs(accounts: readonly Address[]) {
  return buildStandardTree(accounts)
}

export function verifyLocalProof(leaf: Hex, proof: readonly Hex[], root: Hex) {
  let computed = leaf
  for (const sibling of proof) computed = hashPair(computed, sibling)
  return computed.toLowerCase() === root.toLowerCase()
}

export function deriveWinningIndices(randomWord: bigint, participantCount: number, winnerCount: number) {
  if (winnerCount < 1 || winnerCount > MAX_WINNERS) throw new Error("Invalid winner count")
  if (participantCount < winnerCount) throw new Error("Not enough participants")
  const indices: bigint[] = []
  const count = BigInt(participantCount)
  for (let i = 0; i < winnerCount; i += 1) {
    let salt = 0n
    let idx = 0n
    while (true) {
      const hashed = keccak256(
        encodeAbiParameters(
          [{ type: "uint256" }, { type: "uint256" }, { type: "uint256" }],
          [randomWord, BigInt(i), salt],
        ),
      )
      idx = BigInt(hashed) % count
      if (!indices.some((existing) => existing === idx)) break
      salt += 1n
      if (salt > count) throw new Error("Probe failed")
    }
    indices.push(idx)
  }
  return indices
}

export function selectWinners(accounts: readonly Address[], randomWord: bigint, winnerCount: number) {
  const ordered = sortAddresses(accounts)
  return deriveWinningIndices(randomWord, ordered.length, winnerCount).map((index) => ordered[Number(index)])
}

export function selfCheckMerkle() {
  const samples = [
    ["0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"],
    [
      "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
      "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    ],
    [
      "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
      "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
      "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
      "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
    ],
  ] as Address[][]
  for (const accounts of samples) {
    const tree = buildStandardTree(accounts)
    tree.accounts.forEach((account, index) => {
      const ok = verifyLocalProof(participantLeaf(index, account), tree.proofs[index], tree.root)
      if (!ok) throw new Error(`proof failed for ${account}`)
    })
  }
}
