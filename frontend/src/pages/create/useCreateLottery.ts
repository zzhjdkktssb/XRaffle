import { useState } from "react"
import { decodeEventLog, isAddress, parseUnits, type Address, type Hex } from "viem"
import { useAccount, useCapabilities, useChainId, useConfig, usePublicClient, useReadContracts, useSendCalls, useWriteContract } from "wagmi"
import { waitForCallsStatus } from "wagmi/actions"
import { erc20Abi } from "@/abi/erc20.ts"
import { xlotteryAbi } from "@/abi/xlottery.ts"
import { appConfig } from "@/config.ts"
import { approveCall, createCall } from "@/lib/createCalls.ts"
import { queryClient } from "@/wagmi.ts"

export type CreateStep = "idle" | "approve" | "create" | "batch"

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

function walletRejected(error: unknown): boolean {
  if (!error || typeof error !== "object") return false
  const record = error as { name?: string; code?: number; shortMessage?: string; message?: string }
  if (record.name === "UserRejectedRequestError") return true
  if (record.code === 4001) return true
  return /user rejected|user denied|rejected the request/i.test(`${record.shortMessage || ""} ${record.message || ""}`)
}

function walletCannotBatch(error: unknown): boolean {
  if (!error || typeof error !== "object") return false
  const record = error as { name?: string; shortMessage?: string; message?: string }
  return /does not support|unsupported method|method not found|not implemented|wallet_sendCalls|atomic capability/i.test(
    `${record.name || ""} ${record.shortMessage || ""} ${record.message || ""}`,
  )
}

function createdIdFromLogs(logs: readonly { data: Hex; topics: readonly Hex[] }[]): bigint | undefined {
  for (const log of logs) {
    try {
      const decoded = decodeEventLog({ abi: xlotteryAbi, data: log.data, topics: log.topics as [Hex, ...Hex[]] })
      if (decoded.eventName === "LotteryCreated") return decoded.args.lotteryId
    } catch {
      // other contracts may emit logs in the same receipt
    }
  }
  return undefined
}

/** Same approve + createAndStake / createLottery calls the manual form has always used. */
export function useCreateLottery() {
  const { address, isConnected } = useAccount()
  const client = usePublicClient()
  const config = useConfig()
  const chainId = useChainId()
  const capabilities = useCapabilities()
  const { writeContractAsync } = useWriteContract()
  const { sendCallsAsync } = useSendCalls()
  const [busy, setBusy] = useState(false)
  const [step, setStep] = useState<CreateStep>("idle")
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
    const postId = input.postId.trim()
    const create = createCall(input.stakeNow, appConfig.lottery, postId, prizeValue, tokenAddress, BigInt(unix), BigInt(winnerCount))
    const atomic = capabilities.data?.[chainId]?.atomic?.status
    const canBatch = input.stakeNow && (atomic === "ready" || atomic === "supported")
    setBusy(true)
    setStep("idle")
    try {
      if (!client) throw new Error("RPC client is not ready yet")
      let needsApprove = input.stakeNow
      if (input.stakeNow) {
        try {
          const allowance = await client.readContract({
            address: tokenAddress,
            abi: erc20Abi,
            functionName: "allowance",
            args: [address, appConfig.lottery],
          })
          needsApprove = allowance < prizeValue
        } catch {
          needsApprove = true
        }
      }
      if (canBatch && needsApprove) {
        const approve = approveCall(tokenAddress, appConfig.lottery, prizeValue)
        setStep("batch")
        try {
          const sent = await sendCallsAsync({
            forceAtomic: true,
            calls: [
              { to: approve.address, abi: approve.abi, functionName: approve.functionName, args: approve.args },
              { to: create.address, abi: create.abi, functionName: create.functionName, args: create.args },
            ],
          })
          const status = await waitForCallsStatus(config, { id: sent.id, timeout: 120_000 })
          if (status.status === "failure") throw new Error("The transaction did not complete.")
          const last = status.receipts?.[status.receipts.length - 1]
          if (!last?.transactionHash) throw new Error("The transaction did not complete.")
          const txHash = last.transactionHash
          setHash(txHash)
          let createdId = createdIdFromLogs(last.logs ?? [])
          if (createdId == null) {
            const receipt = await client.waitForTransactionReceipt({ hash: txHash })
            createdId = createdIdFromLogs(receipt.logs)
          }
          await queryClient.invalidateQueries()
          return { hash: txHash, createdId }
        } catch (batchError) {
          if (!walletCannotBatch(batchError) || walletRejected(batchError)) throw batchError
        }
      }
      if (needsApprove) {
        const approve = approveCall(tokenAddress, appConfig.lottery, prizeValue)
        setStep("approve")
        const approved = await writeContractAsync(approve)
        await client.waitForTransactionReceipt({ hash: approved })
      }
      setStep("create")
      const txHash = await writeContractAsync(create)
      setHash(txHash)
      const receipt = await client.waitForTransactionReceipt({ hash: txHash })
      const createdId = createdIdFromLogs(receipt.logs)
      await queryClient.invalidateQueries()
      return { hash: txHash, createdId }
    } catch (caught) {
      setError(caught)
      return null
    } finally {
      setBusy(false)
      setStep("idle")
    }
  }

  return { submit, busy, step, error, hash, isConnected }
}
