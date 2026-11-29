const fs = require("fs");
const path = require("path");
const { ethers, network } = require("hardhat");
const { runLocalDemo } = require("./lib/runLocalDemo");
const { DEMO_POST_ID } = require("../backend/mockParticipants");

function readFrontendEnv() {
  const envPath = path.join(__dirname, "..", "frontend", ".env.local");
  if (!fs.existsSync(envPath)) {
    throw new Error("未找到 frontend/.env.local。请先运行 npm run local:setup（不要把仓库根目录的 .env 复制到 frontend/）。");
  }
  const out = {};
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const idx = trimmed.indexOf("=");
    if (idx === -1) continue;
    out[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
  }
  return out;
}

function parseArgs(argv) {
  const out = { create: false, lotteryId: undefined };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--create") out.create = true;
    if ((arg === "--id" || arg === "--lottery") && argv[i + 1] !== undefined) {
      out.lotteryId = Number(argv[++i]);
    }
  }
  return out;
}

async function main() {
  const net = await ethers.provider.getNetwork();
  if (net.chainId !== 31337n) {
    throw new Error(`local-demo.js 只能在本地 Hardhat 节点 (chainId 31337) 上运行，当前是 ${net.chainId}`);
  }
  if (network.name !== "localhost" && network.name !== "hardhat") {
    throw new Error(`拒绝在网络 ${network.name} 上运行本地演示`);
  }

  const frontEnv = readFrontendEnv();
  const lotteryAddress = frontEnv.VITE_XLOTTERY_ADDRESS;
  const stakeToken = frontEnv.VITE_STAKE_TOKEN_ADDRESS;
  if (!lotteryAddress || !stakeToken) {
    throw new Error("frontend/.env.local 缺少 VITE_XLOTTERY_ADDRESS 或 VITE_STAKE_TOKEN_ADDRESS，请先 npm run local:setup");
  }

  const flags = parseArgs(process.argv.slice(2));
  const signers = await ethers.getSigners();
  const lottery = await ethers.getContractAt("XLottery", lotteryAddress);

  const result = await runLocalDemo({
    ethers,
    provider: ethers.provider,
    signers,
    lottery,
    lotteryId: flags.create ? undefined : flags.lotteryId,
    stakeToken,
    createIfNeeded: true,
    forceCreate: flags.create,
    postId: DEMO_POST_ID,
  });

  console.log("\n=== 本地演示开奖完成（模拟蓝 V，无 X API）===");
  console.log("抽奖 ID:", result.lotteryId);
  for (const step of result.steps) {
    console.log(" -", step);
  }
  console.log("合格参与者:");
  for (const address of result.eligible) {
    console.log(" ", address);
  }
  if (result.rejected && result.rejected.length) {
    console.log("被过滤（非蓝 V 或未绑定）:");
    for (const row of result.rejected) {
      console.log(" ", `${row.xUserId}: ${row.reason}`);
    }
  }
  console.log("中奖地址:");
  for (const address of result.winners) {
    console.log(" ", address);
  }
  console.log("\n下一步：打开 http://127.0.0.1:5173 查看中奖公示。");
  console.log("提起争议请改连中奖账户（本地账户 #1 或 #2）。暂停/恢复、补偿或驳回请用本地组织者 #0。");
  console.log("标记已发奖后如需退回质押，先在页面上「快进争议窗口」。");
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
