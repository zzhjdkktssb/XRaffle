const { ethers } = require("hardhat");

/**
 * XLotteryLogic is an external library (delegatecall) so XLottery stays under
 * the EIP-170 size limit. Deploy a fresh copy and return a linked factory.
 */
async function getXLotteryFactory(signer) {
  const Logic = await ethers.getContractFactory("XLotteryLogic", signer);
  const logic = await Logic.deploy();
  await logic.waitForDeployment();
  const factory = await ethers.getContractFactory("XLottery", {
    signer,
    libraries: { XLotteryLogic: await logic.getAddress() },
  });
  factory.logicAddress = await logic.getAddress();
  return factory;
}

module.exports = { getXLotteryFactory };
