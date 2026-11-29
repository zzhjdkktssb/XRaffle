const hre = require("hardhat");
function isoShanghai(unixSec) {
  const d = new Date(Number(unixSec) * 1000);
  return d.toLocaleString("sv-SE", { timeZone: "Asia/Shanghai" }).replace(" ", "T") + "+08:00";
}
async function main() {
  for (const n of [64925318, 64925324]) {
    const b = await hre.ethers.provider.getBlock(n);
    console.log(JSON.stringify({ block: n, unix: Number(b.timestamp), shanghai: isoShanghai(b.timestamp) }));
  }
}
main().catch((e) => { console.error(e.message); process.exit(1); });
