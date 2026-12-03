import {
  encodePacked,
  getAddress,
  keccak256,
  type Address,
  type Hex,
} from "viem"

export function participantLeaf(account: Address): Hex {
  return keccak256(encodePacked(["address"], [getAddress(account)]))
}

function hashPair(left: Hex, right: Hex): Hex {
  const [first, second] =
    left.toLowerCase() < right.toLowerCase() ? [left, right] : [right, left]
  return keccak256(encodePacked(["bytes32", "bytes32"], [first, second]))
}

export function merkleRootAndProofs(accounts: readonly Address[]) {
  const unique = [...new Set(accounts.map((account) => getAddress(account)))]
  if (unique.length === 0) throw new Error("The roster is empty")
  const leaves = unique.map(participantLeaf)
  const layers: Hex[][] = [leaves]
  while (layers[layers.length - 1].length > 1) {
    const previous = layers[layers.length - 1]
    const next: Hex[] = []
    for (let index = 0; index < previous.length; index += 2) {
      next.push(
        index + 1 < previous.length
          ? hashPair(previous[index], previous[index + 1])
          : previous[index],
      )
    }
    layers.push(next)
  }
  const proofs = leaves.map((_, leafIndex) => {
    const proof: Hex[] = []
    let cursor = leafIndex
    for (let level = 0; level < layers.length - 1; level += 1) {
      const layer = layers[level]
      const sibling = cursor ^ 1
      if (sibling < layer.length) proof.push(layer[sibling])
      cursor = Math.floor(cursor / 2)
    }
    return proof
  })
  return { accounts: unique, root: layers[layers.length - 1][0], proofs }
}

export function verifyLocalProof(leaf: Hex, proof: readonly Hex[], root: Hex) {
  let computed = leaf
  for (const sibling of proof) computed = hashPair(computed, sibling)
  return computed.toLowerCase() === root.toLowerCase()
}

export function selfCheckMerkle() {
  const samples = [
    ["0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"],
    [
      "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
      "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    ],
    [
      "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
      "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
      "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
      "0x90F79bf6EB2c4f870365E785982E1f101E93b906",
      "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65",
    ],
  ] as Address[][]
  for (const accounts of samples) {
    const tree = merkleRootAndProofs(accounts)
    accounts.forEach((account, index) => {
      const ok = verifyLocalProof(
        participantLeaf(account),
        tree.proofs[index],
        tree.root,
      )
      if (!ok) throw new Error(`proof failed for ${account}`)
    })
  }
}
