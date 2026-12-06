const hre = require("hardhat");
const { walletAddress } = require("./lib/walletAddress");

const CONTRACT = "0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB";
// Deployer / organizer: set DEPLOYER_ADDRESS or pass --deployer-address 0x... See .env.example.
const EXPECTED_ORGANIZER = walletAddress({
  envName: "DEPLOYER_ADDRESS",
  flag: "--deployer-address",
});
const LOTTERY_ID = 0n;
const STATUS = ["Created","Staked","SnapshotLocked","Drawing","Drawn","Completed","Disputed","Compensated","Cancelled"];

function isoShanghai(unixSec) {
  const d = new Date(Number(unixSec) * 1000);
  return d.toLocaleString("sv-SE", { timeZone: "Asia/Shanghai" }).replace(" ", "T") + "+08:00";
}

function txSummary(receipt, label) {
  if (!receipt) return { label, error: "no receipt" };
  return {
    label,
    hash: receipt.hash,
    status: receipt.status,
    ok: receipt.status === 1,
    blockNumber: receipt.blockNumber,
    gasUsed: receipt.gasUsed.toString(),
    from: receipt.from,
    to: receipt.to,
    explorer: "https://sepolia.basescan.org/tx/" + receipt.hash,
  };
}

async function readState(lottery, provider) {
  const latest = await provider.getBlock("latest");
  const now = BigInt(latest.timestamp);
  const [paused, disputeWindow, drawnAt, raw, dispute] = await Promise.all([
    lottery.paused(),
    lottery.disputeWindow(),
    lottery.drawnAt(LOTTERY_ID),
    lottery.lotteries(LOTTERY_ID),
    lottery.disputes(LOTTERY_ID),
  ]);
  const windowEnd = drawnAt === 0n ? 0n : drawnAt + disputeWindow;
  const windowOpen = disputeWindow > 0n && (drawnAt === 0n || now <= windowEnd);
  return {
    blockNumber: latest.number,
    blockTimestamp: Number(now),
    blockTimeShanghai: isoShanghai(now),
    paused,
    disputeWindow: disputeWindow.toString(),
    drawnAt: drawnAt.toString(),
    windowEnd: windowEnd.toString(),
    windowEndShanghai: windowEnd === 0n ? null : isoShanghai(windowEnd),
    windowOpen,
    organizer: raw.organizer,
    status: Number(raw.status),
    statusName: STATUS[Number(raw.status)] ?? ("unknown:" + raw.status),
    stakeAmount: raw.stakeAmount.toString(),
    stakeToken: raw.stakeToken,
    prizesDistributed: raw.prizesDistributed,
    disputeOpen: dispute.open,
  };
}

async function main() {
  throw new Error(
    "Refusing to run. This script targeted the pre-fix deployment, where marking prizes distributed then refunded the full stake. " +
      "Unclaimed stake can now be refunded only after the claim deadline and the dispute window, and only for the remainder."
  );
  const net = await hre.ethers.provider.getNetwork();
  if (Number(net.chainId) !== 84532) {
    throw new Error("Refusing: expected Base Sepolia 84532, got " + net.chainId.toString());
  }

  const [signer] = await hre.ethers.getSigners();
  const signerAddr = await signer.getAddress();
  if (signerAddr.toLowerCase() !== EXPECTED_ORGANIZER.toLowerCase()) {
    throw new Error("Refusing: signer is not the expected organizer");
  }

  const lottery = await hre.ethers.getContractAt("XLottery", CONTRACT, signer);
  const result = {
    chainId: net.chainId.toString(),
    contract: CONTRACT,
    signer: signerAddr,
    markTx: null,
    refundTx: null,
    skipped: [],
    errors: [],
  };

  let state = await readState(lottery, hre.ethers.provider);
  result.before = state;

  if (state.windowOpen) {
    result.stopped = "Dispute window still open; no transactions sent.";
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (state.paused) {
    result.errors.push("Contract is paused; no transactions sent.");
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (state.organizer.toLowerCase() !== signerAddr.toLowerCase()) {
    result.errors.push("Signer is not the lottery organizer; no transactions sent.");
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (state.disputeOpen) {
    result.errors.push("Dispute is open; refundStake would revert. Stopping.");
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  // markPrizesDistributed
  if (state.prizesDistributed && state.status === 5) {
    result.skipped.push("markPrizesDistributed already done (Completed).");
  } else if (state.status !== 4) {
    result.errors.push("Cannot markPrizesDistributed: status is " + state.statusName + ", need Drawn.");
    console.log(JSON.stringify(result, null, 2));
    return;
  } else {
    const tx = await lottery.markPrizesDistributed(LOTTERY_ID);
    const receipt = await tx.wait();
    result.markTx = txSummary(receipt, "markPrizesDistributed");
    result.markTx.nonce = tx.nonce;
    if (!result.markTx.ok) {
      result.errors.push("markPrizesDistributed transaction failed (receipt status != 1).");
      console.log(JSON.stringify(result, null, 2));
      return;
    }
  }

  state = await readState(lottery, hre.ethers.provider);
  result.afterMark = state;

  // refundStake
  if (state.status === 5 && state.stakeAmount === "0") {
    result.skipped.push("refundStake already done (Completed, stakeAmount=0).");
  } else if (state.status !== 5) {
    result.errors.push("Cannot refundStake: status is " + state.statusName + ", need Completed.");
  } else if (state.stakeAmount === "0") {
    result.skipped.push("No remaining stake to refund.");
  } else if (state.windowOpen) {
    result.errors.push("Cannot refundStake: dispute window open.");
  } else if (state.disputeOpen) {
    result.errors.push("Cannot refundStake: dispute open.");
  } else {
    const token = await hre.ethers.getContractAt("IERC20", state.stakeToken);
    const [balBeforeContract, balBeforeOrg] = await Promise.all([
      token.balanceOf(CONTRACT),
      token.balanceOf(signerAddr),
    ]);
    const tx = await lottery.refundStake(LOTTERY_ID);
    const receipt = await tx.wait();
    result.refundTx = txSummary(receipt, "refundStake");
    result.refundTx.nonce = tx.nonce;
    if (!result.refundTx.ok) {
      result.errors.push("refundStake transaction failed (receipt status != 1).");
      console.log(JSON.stringify(result, null, 2));
      return;
    }
    const [balAfterContract, balAfterOrg] = await Promise.all([
      token.balanceOf(CONTRACT),
      token.balanceOf(signerAddr),
    ]);
    result.tokenBalances = {
      contractBefore: balBeforeContract.toString(),
      contractAfter: balAfterContract.toString(),
      organizerBefore: balBeforeOrg.toString(),
      organizerAfter: balAfterOrg.toString(),
      refunded: (balAfterOrg - balBeforeOrg).toString(),
    };
  }

  state = await readState(lottery, hre.ethers.provider);
  result.after = state;
  const ethBal = await hre.ethers.provider.getBalance(signerAddr);
  const nonce = await hre.ethers.provider.getTransactionCount(signerAddr);
  result.deployer = {
    address: signerAddr,
    ethWei: ethBal.toString(),
    eth: hre.ethers.formatEther(ethBal),
    nonce,
  };

  console.log(JSON.stringify(result, null, 2));
}

main().catch((err) => {
  console.error("SCRIPT_ERROR:", err && err.message ? err.message : String(err));
  if (err && err.shortMessage) console.error("SHORT:", err.shortMessage);
  if (err && err.reason) console.error("REASON:", err.reason);
  process.exit(1);
});
