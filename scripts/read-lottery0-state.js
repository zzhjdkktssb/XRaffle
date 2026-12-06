const hre = require("hardhat");
const { walletAddress } = require("./lib/walletAddress");

const CONTRACT = "0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB";
const LOTTERY_ID = 0n;
const STATUS = ["Created","Staked","SnapshotLocked","Drawing","Drawn","Completed","Disputed","Compensated","Cancelled"];

function isoShanghai(unixSec) {
  const d = new Date(Number(unixSec) * 1000);
  const s = d.toLocaleString("sv-SE", { timeZone: "Asia/Shanghai" });
  return s.replace(" ", "T") + "+08:00";
}

async function main() {
  // Deployer / organizer: set DEPLOYER_ADDRESS or pass --deployer-address 0x... See .env.example.
  const EXPECTED_ORGANIZER = walletAddress({
    envName: "DEPLOYER_ADDRESS",
    flag: "--deployer-address",
    required: true,
  });
  const net = await hre.ethers.provider.getNetwork();
  if (Number(net.chainId) !== 84532) {
    throw new Error("Refusing: expected Base Sepolia 84532, got " + net.chainId.toString());
  }

  const lottery = await hre.ethers.getContractAt("XLottery", CONTRACT);
  const code = await hre.ethers.provider.getCode(CONTRACT);
  const latest = await hre.ethers.provider.getBlock("latest");
  const now = BigInt(latest.timestamp);

  const [owner, paused, disputeWindow, drawnAt, nextId, raw, dispute] = await Promise.all([
    lottery.owner(),
    lottery.paused(),
    lottery.disputeWindow(),
    lottery.drawnAt(LOTTERY_ID),
    lottery.nextLotteryId(),
    lottery.lotteries(LOTTERY_ID),
    lottery.disputes(LOTTERY_ID),
  ]);

  const organizer = raw.organizer;
  const status = Number(raw.status);
  const stakeAmount = raw.stakeAmount;
  const prizeValue = raw.prizeValue;
  const stakeToken = raw.stakeToken;
  const prizesDistributed = raw.prizesDistributed;
  const windowEnd = drawnAt === 0n ? 0n : drawnAt + disputeWindow;
  const windowOpen = disputeWindow > 0n && (drawnAt === 0n || now <= windowEnd);
  const remainingSec = windowOpen && drawnAt !== 0n && now <= windowEnd ? windowEnd - now : 0n;

  const token = await hre.ethers.getContractAt("IERC20", stakeToken);
  const [tokenBalContract, tokenBalOrg, ethBalOrg] = await Promise.all([
    token.balanceOf(CONTRACT),
    token.balanceOf(EXPECTED_ORGANIZER),
    hre.ethers.provider.getBalance(EXPECTED_ORGANIZER),
  ]);

  const signers = await hre.ethers.getSigners();
  const signerAddr = signers[0] ? await signers[0].getAddress() : null;
  const signerNonce = signerAddr ? await hre.ethers.provider.getTransactionCount(signerAddr) : null;

  const out = {
    chainId: net.chainId.toString(),
    contract: CONTRACT,
    codeBytes: (code.length - 2) / 2,
    blockNumber: latest.number,
    blockTimestamp: Number(now),
    blockTimeShanghai: isoShanghai(now),
    owner,
    paused,
    nextLotteryId: nextId.toString(),
    disputeWindowSec: disputeWindow.toString(),
    drawnAt: drawnAt.toString(),
    drawnAtShanghai: drawnAt === 0n ? null : isoShanghai(drawnAt),
    windowEnd: windowEnd.toString(),
    windowEndShanghai: windowEnd === 0n ? null : isoShanghai(windowEnd),
    windowOpen,
    remainingSec: remainingSec.toString(),
    organizer,
    organizerMatchesExpected: organizer.toLowerCase() === EXPECTED_ORGANIZER.toLowerCase(),
    status,
    statusName: STATUS[status] ?? ("unknown:" + status),
    prizeValue: prizeValue.toString(),
    stakeAmount: stakeAmount.toString(),
    stakeToken,
    prizesDistributed,
    disputeOpen: dispute.open,
    disputeRaiser: dispute.raiser,
    tokenBalContract: tokenBalContract.toString(),
    tokenBalOrganizer: tokenBalOrg.toString(),
    ethBalOrganizerWei: ethBalOrg.toString(),
    ethBalOrganizerEth: hre.ethers.formatEther(ethBalOrg),
    signerAddr,
    signerIsOrganizer: signerAddr ? signerAddr.toLowerCase() === EXPECTED_ORGANIZER.toLowerCase() : false,
    signerNonce,
    canMark: !paused && organizer.toLowerCase() === (signerAddr || "").toLowerCase() && status === 4 && !prizesDistributed,
    canRefund:
      !paused &&
      organizer.toLowerCase() === (signerAddr || "").toLowerCase() &&
      status === 5 &&
      prizesDistributed &&
      stakeAmount > 0n &&
      !dispute.open &&
      !windowOpen,
    alreadyCompletedNoStake: status === 5 && stakeAmount === 0n,
  };

  console.log(JSON.stringify(out, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
