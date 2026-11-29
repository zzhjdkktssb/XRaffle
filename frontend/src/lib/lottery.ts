import type { Address, Hex } from "viem"
import { isAddress } from "viem"

export type LotteryView = {
  organizer: Address
  xPostId: string
  prizeValue: bigint
  stakeAmount: bigint
  stakeToken: Address
  drawTime: bigint
  status: number
  participantsRoot: Hex
  snapshotTime: bigint
  winners: readonly Address[]
  winnerCount: bigint
  prizesDistributed: boolean
}

export function asLottery(value: unknown): LotteryView | null {
  if (!value || typeof value !== "object") return null
  const row = value as Partial<LotteryView>
  if (typeof row.organizer !== "string" || !isAddress(row.organizer)) return null
  if (typeof row.xPostId !== "string") return null
  if (typeof row.prizeValue !== "bigint" || typeof row.stakeAmount !== "bigint") return null
  if (typeof row.stakeToken !== "string" || !isAddress(row.stakeToken)) return null
  if (typeof row.drawTime !== "bigint" || typeof row.status !== "number") return null
  if (typeof row.participantsRoot !== "string") return null
  if (typeof row.snapshotTime !== "bigint" || typeof row.winnerCount !== "bigint") return null
  if (!Array.isArray(row.winners) || typeof row.prizesDistributed !== "boolean") return null
  return row as LotteryView
}

export const ZERO_ROOT =
  "0x0000000000000000000000000000000000000000000000000000000000000000" as Hex
