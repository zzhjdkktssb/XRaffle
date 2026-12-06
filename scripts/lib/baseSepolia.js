/**
 * Public Base Sepolia addresses and Chainlink VRF v2.5 parameters.
 * No private keys belong in this file.
 *
 * Current deployment (the one scripts and backend examples use):
 *   XLottery      0x46C04AfDCbae97645B56Cf71EC71aa7E8b20fAa1
 *   XLotteryLogic 0x5EDecD51462b075905E1438E345D51bbC64bab5F
 *   Mock USDC     0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448
 *
 * The earlier XLottery at 0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB is deprecated.
 * VRF coordinator and key hash: https://docs.chain.link/vrf/v2-5/supported-networks
 * (re-checked 2026-11-28).
 */
const CHAIN_ID = 84532n;

const ADDRESSES = {
  xLottery: "0x46C04AfDCbae97645B56Cf71EC71aa7E8b20fAa1",
  xLotteryLogic: "0x5EDecD51462b075905E1438E345D51bbC64bab5F",
  mockUsdc: "0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448",
  deprecatedXLottery: "0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB",
};

const VRF_V25 = {
  coordinator: "0x5C210eF41CD1a72de73bF76eC39637bB0d3d7BEE",
  keyHash: "0x9e1344a1247c8a1785d0a4681a27152bffdb43666ae5bf7d14d24a5efd44bf71",
  linkToken: "0xE4aB69C077896252FAFBD49EFD26B5D171A32410",
};

const LOTTERY_STATUS = [
  "Created",
  "Staked",
  "SnapshotLocked",
  "Drawing",
  "Drawn",
  "Completed",
  "Disputed",
  "Compensated",
  "Cancelled",
];

function assertBaseSepolia(chainId) {
  if (BigInt(chainId) !== CHAIN_ID) {
    throw new Error(`Expected Base Sepolia ${CHAIN_ID}, got ${chainId}`);
  }
}

function assertReceipt(receipt, label) {
  if (!receipt || (receipt.status !== 1n && receipt.status !== 1)) {
    const status = receipt ? receipt.status : "missing";
    throw new Error(`${label} failed, status=${status}`);
  }
}

function isDeprecatedLottery(address) {
  return String(address).toLowerCase() === ADDRESSES.deprecatedXLottery.toLowerCase();
}

module.exports = {
  CHAIN_ID,
  ADDRESSES,
  VRF_V25,
  LOTTERY_STATUS,
  assertBaseSepolia,
  assertReceipt,
  isDeprecatedLottery,
};
