/**
 * Well-known Hardhat development accounts.
 * The private keys are published in the Hardhat documentation and only
 * control the default local node accounts. They are not mainnet keys.
 * getHardhatDemoAccounts returns them only when the caller passes
 * devMode true, enableFlag === "true", and chainId 31337. Do not add real keys here.
 */

const HARDHAT_DEMO_ACCOUNTS = [
  {
    name: "Hardhat #0",
    address: "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266",
    privateKey: "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
  },
  {
    name: "Hardhat #1",
    address: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    privateKey: "0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d",
  },
  {
    name: "Hardhat #2",
    address: "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC",
    privateKey: "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
  },
]

export function getHardhatDemoAccounts(enableFlag, chainId, devMode) {
  if (devMode !== true || enableFlag !== "true" || String(chainId) !== "31337") return []
  return HARDHAT_DEMO_ACCOUNTS
}
