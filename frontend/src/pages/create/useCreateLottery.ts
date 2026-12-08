import { useState } from "react"
import { decodeEventLog, isAddress, parseUnits, type Address } from "viem"
import { useAccount, usePublicClient, useReadContracts, useWriteContract } from "wagmi"
import { erc20Abi } from "@/abi/erc20.ts"
import { xlotteryAbi } from "@/abi/xlottery.ts"
import { appConfig } from "@/config.ts"
import { queryClient } from "@/wagmi.ts"

export interface CreateSubmission {
  postId: string
  prize: string
  winners: string
  drawTime: string
  token: string
  stakeNow: boolean
  decimals: number | undefined
  blocked: boolean
}

export function useStakeToken(token: string) {
  const tokenAddress = isAddress(token) ? (token as Address) : undefined
  const tokenMeta = useReadContracts({
    contracts: tokenAddress
      ? [
          { address: tokenAddress, abi: erc20Abi, functionName: "decimals" },
          { address: tokenAddress, abi: erc20Abi, functionName: "symbol" },
          { address: appConfig.lottery, abi: xlotteryAbi, functionName: "allowedStakeTokens", args: [tokenAddress] },
          { address: appConfig.lottery, abi: xlotteryAbi, functionName: "enforceStakeTokenWhitelist" },
        ]
      : [],
    query: { enabled: Boolean(tokenAddress) },
  })
  const decimals = tokenMeta.data?.[0]?.status === "success" ? Number(tokenMeta.data[0].result) : undefined
  const symbol = tokenMeta.data?.[1]?.status === "success" ? String(tokenMeta.data[1].result) : undefined
  const allowed = tokenMeta.data?.[2]?.status === "success" ? Boolean(tokenMeta.data[2].result) : undefined
  const whitelistOn = tokenMeta.data?.[3]?.status === "success" ? Boolean(tokenMeta.data[3].result) : true
  const blocked = Boolean(tokenAddress && whitelistOn && allowed === false)
  return { tokenAddress, decimals, symbol, allowed, whitelistOn, blocked }
}

/** Same approve + createAndStake / createLottery sequence the manual form has always used. */
export function useCreateLottery() {
  const { address, isConnected } = useAccount()
  const client = usePublicClient()
  const { writeContractAsync } = useWriteContract()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const [hash, setHash] = useState<`0x${string}`>()

  async function submit(input: CreateSubmission) {
    setError(undefined)
    if (!isConnected || !address) {
      setError(new Error("Connect the organizer wallet first."))
      return null
    }
    if (!/^\d{1,19}$/.test(input.postId.trim())) {
      setError(new Error("Post ID must be 1 to 19 digits."))
      return null
    }
    if (!input.token || !isAddress(input.token)) {
      setError(new Error("Zero stake token"))
      return null
    }
    const tokenAddress = input.token as Address
    if (input.blocked) {
      setError(new Error("Stake token not allowed"))
      return null
    }
    const winnerCount = Number(input.winners)
    if (!Number.isInteger(winnerCount) || winnerCount < 1 || winnerCount > 100) {
      setError(new Error("Winner count must be an integer from 1 to 100."))
      return null
    }
    if (input.decimals === undefined || !Number.isInteger(input.decimals)) {
      setError(new Error("Could not read this token’s decimals() yet."))
      return null
    }
    let prizeValue: bigint
    try {
      prizeValue = parseUnits(input.prize.trim(), input.decimals)
    } catch {
      setError(new Error("Invalid prize value"))
      return null
    }
    if (prizeValue <= 0n) {
      setError(new Error("Invalid prize value"))
      return null
    }
    const unix = Math.floor(new Date(input.drawTime).getTime() / 1000)
    if (!Number.isFinite(unix) || unix <= Math.floor(Date.now() / 1000)) {
      setError(new Error("Draw time must be in future"))
      return null
    }
    setBusy(true)
    try {
      if (input.stakeNow) {
        const approved = await writeContractAsync({
          address: tokenAddress,
          abi: erc20Abi,
          functionName: "approve",
          args: [appConfig.lottery, prizeValue],
        })
        if (!client) throw new Error("RPC client is not ready yet")
        await client.waitForTransactionReceipt({ hash: approved })
      }
      const txHash = await writeContractAsync({
        address: appConfig.lottery,
        abi: xlotteryAbi,
        functionName: input.stakeNow ? "createAndStake" : "createLottery",
        args: [input.postId.trim(), prizeValue, tokenAddress, BigInt(unix), BigInt(winnerCount)],
      })
      setHash(txHash)
      if (!client) throw new Error("RPC client is not ready yet")
      const receipt = await client.waitForTransactionReceipt({ hash: txHash })
      let createdId: bigint | undefined
      for (const log of receipt.logs) {
        try {
          const decoded = decodeEventLog({ abi: xlotteryAbi, data: log.data, topics: log.topics })
          if (decoded.eventName === "LotteryCreated") createdId = decoded.args.lotteryId
        } catch {
          // other contracts may emit logs in the same receipt
        }
      }
      await queryClient.invalidateQueries()
      return { hash: txHash, createdId }
    } catch (caught) {
      setError(caught)
      return null
    } finally {
      setBusy(false)
    }
  }

  return { submit, busy, error, hash, isConnected }
}
