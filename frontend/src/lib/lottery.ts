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
  participantCount: bigint
  rosterURI: string
  rosterHash: Hex
  challengePeriod: bigint
  disputeWindow: bigint
  disputeBondAmount: bigint
  claimPeriod: bigint
  resolutionDelay: bigint
  winnersSetAt: bigint
  prizePerWinner: bigint
  remainder: bigint
  rootChallenged: boolean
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
  if (typeof row.participantCount !== "bigint" || typeof row.rosterURI !== "string") return null
  if (typeof row.rosterHash !== "string") return null
  if (typeof row.challengePeriod !== "bigint" || typeof row.disputeWindow !== "bigint") return null
  if (typeof row.disputeBondAmount !== "bigint" || typeof row.claimPeriod !== "bigint") return null
  if (typeof row.resolutionDelay !== "bigint" || typeof row.winnersSetAt !== "bigint") return null
  if (typeof row.prizePerWinner !== "bigint" || typeof row.remainder !== "bigint") return null
  if (typeof row.rootChallenged !== "boolean") return null
  return row as LotteryView
}

export const ZERO_ROOT =
  "0x0000000000000000000000000000000000000000000000000000000000000000" as Hex
