const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const destDir = path.join(root, "frontend", "src", "abi");
const contracts = [
  ["artifacts/contracts/XLottery.sol/XLottery.json", "XLottery.json"],
  ["artifacts/contracts/MockERC20.sol/MockERC20.json", "MockERC20.json"],
];

fs.mkdirSync(destDir, { recursive: true });
for (const [srcRel, destName] of contracts) {
  const src = path.join(root, srcRel);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing artifact ${srcRel}. Run npx hardhat compile first.`);
  }
  const artifact = JSON.parse(fs.readFileSync(src, "utf8"));
  fs.writeFileSync(path.join(destDir, destName), JSON.stringify({ abi: artifact.abi }, null, 2) + "\n");
  console.log("Synced ABI:", destName);
}
