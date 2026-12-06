const { ethers } = require("hardhat");

const LOCAL_VRF_MOCK = {
  baseFee: ethers.parseEther("0.1"),
  gasPrice: 1_000_000_000n,
  weiPerUnitLink: ethers.parseEther("1"),
  fundAmount: ethers.parseEther("100"),
};

async function createAndFundLocalSubscription(mockVrf, consumerAddress) {
  const tx = await mockVrf.createSubscription();
  const receipt = await tx.wait();
  let subscriptionId;
  for (const log of receipt.logs) {
    try {
      const parsed = mockVrf.interface.parseLog(log);
      if (parsed && parsed.name === "SubscriptionCreated") {
        subscriptionId = parsed.args.subId;
        break;
      }
    } catch {
      // ignore unrelated logs
    }
  }
  if (subscriptionId === undefined) {
    throw new Error("Local mock did not emit SubscriptionCreated");
  }
  await mockVrf.fundSubscription(subscriptionId, LOCAL_VRF_MOCK.fundAmount);
  await mockVrf.addConsumer(subscriptionId, consumerAddress);
  return subscriptionId;
}

module.exports = { LOCAL_VRF_MOCK, createAndFundLocalSubscription };
