import type { Address } from "viem"
import { erc20Abi } from "../abi/erc20.ts"
import { xlotteryAbi } from "../abi/xlottery.ts"

/**
 * The exact calls the create form has always sent.
 * `approve(lottery, prizeValue)`, then `createAndStake` or `createLottery`
 * with `(postId, prizeValue, stakeToken, drawTime, winnerCount)`.
 */
export function approveCall(token: Address, lottery: Address, prizeValue: bigint) {
  return {
    address: token,
    abi: erc20Abi,
    functionName: "approve" as const,
    args: [lottery, prizeValue] as const,
  }
}

export function createCall(
  stakeNow: boolean,
  lottery: Address,
  postId: string,
  prizeValue: bigint,
  token: Address,
  unix: bigint,
  winners: bigint,
) {
  return {
    address: lottery,
    abi: xlotteryAbi,
    functionName: (stakeNow ? "createAndStake" : "createLottery") as "createAndStake" | "createLottery",
    args: [postId, prizeValue, token, unix, winners] as const,
  }
}
