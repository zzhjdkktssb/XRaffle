const { ethers } = require("hardhat");
const { buildStandardTree, rosterContentHash, selectWinners } = require("../../backend/merkle");

async function warp(seconds) {
  await ethers.provider.send("evm_increaseTime", [seconds]);
  await ethers.provider.send("evm_mine");
}

async function allowToken(lottery, owner, token) {
  const address = typeof token === "string" ? token : await token.getAddress();
  if (!(await lottery.allowedStakeTokens(address))) {
    await lottery.connect(owner).setStakeTokenAllowed(address, true);
  }
  return address;
}

async function submitTree(lottery, signer, lotteryId, addresses) {
  const lot = await lottery.getLottery(lotteryId);
  const now = (await ethers.provider.getBlock("latest")).timestamp;
  if (BigInt(now) < lot.drawTime) {
    await warp(Number(lot.drawTime - BigInt(now)) + 1);
  }
  const tree = buildStandardTree(addresses);
  await lottery
    .connect(signer)
    .submitParticipantsRoot(lotteryId, tree.root, tree.addresses.length, "ipfs://roster", rosterContentHash(tree.addresses));
  return tree;
}

async function finalizeWinners(lottery, lotteryId, tree) {
  const lot = await lottery.getLottery(lotteryId);
  const word = await lottery.lotteryRandomWord(lotteryId);
  const winners = selectWinners(tree.addresses, word, Number(lot.winnerCount));
  const proofs = winners.map((address) => {
    const index = tree.addresses.findIndex((item) => item.toLowerCase() === address.toLowerCase());
    return [...tree.proofs[index]];
  });
  await lottery.setWinnersWithProofs(lotteryId, winners, proofs);
  return winners;
}

module.exports = {
  warp,
  allowToken,
  submitTree,
  finalizeWinners,
  buildStandardTree,
  rosterContentHash,
  selectWinners,
};
