// XLottery constructor args for a Base Sepolia deploy.
// The subscription id is not stored in this repo. Set SUBSCRIPTION_ID (see .env.example).
// Coordinator and key hash default to the public Base Sepolia VRF v2.5 values.
require("dotenv").config();

const subscriptionId = (process.env.SUBSCRIPTION_ID || "").trim();
if (!/^\d+$/.test(subscriptionId)) {
  throw new Error(
    "Set SUBSCRIPTION_ID to the VRF subscription id (uint256). See .env.example. Do not commit the id."
  );
}

module.exports = [
  process.env.VRF_COORDINATOR || "0x5C210eF41CD1a72de73bF76eC39637bB0d3d7BEE",
  subscriptionId,
  process.env.KEY_HASH || "0x9e1344a1247c8a1785d0a4681a27152bffdb43666ae5bf7d14d24a5efd44bf71",
];
