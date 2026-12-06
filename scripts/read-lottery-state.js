/**
 * Read one lottery from the current Base Sepolia XLottery. Sends no transactions.
 *
 *   npx hardhat run scripts/read-lottery-state.js --network baseSepolia
 *
 * Optional env:
 *   LOTTERY_ADDRESS   defaults to the current deployment
 *   LOTTERY_ID        defaults to 0
 *   EXPECTED_ORGANIZER  if set, the JSON includes whether it matches
 */
const hre = require("hardhat");
const { ADDRESSES, LOTTERY_STATUS, assertBaseSepolia, isDeprecatedLottery } = require("./lib/baseSepolia");

function requireLotteryId(value) {
  if (value === undefined || value === "") return 0n;
  if (!/^\d+$/.test(String(value))) throw new Error("LOTTERY_ID must be a non-negative integer");
  return BigInt(value);
}

async function main() {
  const net = await hre.ethers.provider.getNetwork();
  assertBaseSepolia(net.chainId);

  const contractAddress = process.env.LOTTERY_ADDRESS || ADDRESSES.xLottery;
  const lotteryId = requireLotteryId(process.env.LOTTERY_ID);
  const expectedOrganizer = process.env.EXPECTED_ORGANIZER || null;

  const lottery = await hre.ethers.getContractAt("XLottery", contractAddress);
  const code = await hre.ethers.provider.getCode(contractAddress);
  if (!code || code === "0x") {
    throw new Error(`No contract code at ${contractAddress}`);
  }
  const latest = await hre.ethers.provider.getBlock("latest");
  const now = BigInt(latest.timestamp);

  const [owner, paused, disputeWindow, drawnAt, nextId, raw, dispute] = await Promise.all([
    lottery.owner(),
    lottery.paused(),
    lottery.disputeWindow(),
    lottery.drawnAt(lotteryId),
    lottery.nextLotteryId(),
    lottery.getLottery(lotteryId),
    lottery.disputes(lotteryId),
  ]);

  const status = Number(raw.status);
  const windowEnd = drawnAt === 0n ? 0n : drawnAt + disputeWindow;
  const windowOpen = disputeWindow > 0n && (drawnAt === 0n || now <= windowEnd);
  let tokenBalContract = 0n;
  let tokenBalOrganizer = 0n;
  if (raw.stakeToken !== hre.ethers.ZeroAddress) {
    const token = await hre.ethers.getContractAt("IERC20", raw.stakeToken);
    [tokenBalContract, tokenBalOrganizer] = await Promise.all([
      token.balanceOf(contractAddress),
      raw.organizer === hre.ethers.ZeroAddress ? 0n : token.balanceOf(raw.organizer),
    ]);
  }

  const out = {
    chainId: net.chainId.toString(),
    contract: contractAddress,
    deprecated: isDeprecatedLottery(contractAddress),
    currentXLottery: ADDRESSES.xLottery,
    xLotteryLogic: ADDRESSES.xLotteryLogic,
    mockUsdc: ADDRESSES.mockUsdc,
    codeBytes: (code.length - 2) / 2,
    blockNumber: latest.number,
    blockTimestamp: Number(now),
    blockTimeUtc: new Date(Number(now) * 1000).toISOString(),
    owner,
    paused,
    nextLotteryId: nextId.toString(),
    lotteryId: lotteryId.toString(),
    disputeWindowSec: disputeWindow.toString(),
    drawnAt: drawnAt.toString(),
    windowEnd: windowEnd.toString(),
    windowOpen,
    organizer: raw.organizer,
    organizerMatchesExpected: expectedOrganizer
      ? raw.organizer.toLowerCase() === expectedOrganizer.toLowerCase()
      : null,
    status,
    statusName: LOTTERY_STATUS[status] || `unknown:${status}`,
    prizeValue: raw.prizeValue.toString(),
    stakeAmount: raw.stakeAmount.toString(),
    stakeToken: raw.stakeToken,
    prizesDistributed: raw.prizesDistributed,
    disputeOpen: dispute.open,
    disputeRaiser: dispute.raiser,
    tokenBalContract: tokenBalContract.toString(),
    tokenBalOrganizer: tokenBalOrganizer.toString(),
  };

  console.log(JSON.stringify(out, null, 2));
}

main().catch((err) => {
  console.error(err && err.message ? err.message : err);
  process.exit(1);
});
