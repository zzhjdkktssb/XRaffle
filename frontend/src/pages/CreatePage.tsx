import { useState, type FormEvent } from "react"
import { Link, useNavigate } from "react-router-dom"
import { decodeEventLog, isAddress, parseUnits, type Address } from "viem"
import { useAccount, usePublicClient, useReadContracts, useWriteContract } from "wagmi"
import { erc20Abi } from "@/abi/erc20.ts"
import { xlotteryAbi } from "@/abi/xlottery.ts"
import { TxNotice } from "@/components/TxNotice.tsx"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { appConfig } from "@/config.ts"
import { explainError } from "@/lib/errors.ts"
import { queryClient } from "@/wagmi.ts"

function defaultDrawTime() {
  const date = new Date(Date.now() + 60 * 60 * 1000)
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000)
  return local.toISOString().slice(0, 16)
}

export function CreatePage() {
  const navigate = useNavigate()
  const { address, isConnected } = useAccount()
  const client = usePublicClient()
  const { writeContractAsync } = useWriteContract()
  const [postId, setPostId] = useState("")
  const [prize, setPrize] = useState("100")
  const [winners, setWinners] = useState("1")
  const [drawTime, setDrawTime] = useState(defaultDrawTime)
  const [token, setToken] = useState<string>(appConfig.stakeToken)
  const [stakeNow, setStakeNow] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const [hash, setHash] = useState<`0x${string}`>()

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

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setError(undefined)
    if (!isConnected || !address) {
      setError(new Error("Connect the organizer wallet first."))
      return
    }
    if (!/^\d{1,19}$/.test(postId.trim())) {
      setError(new Error("Post ID must be 1 to 19 digits."))
      return
    }
    if (!tokenAddress) {
      setError(new Error("Zero stake token"))
      return
    }
    if (blocked) {
      setError(new Error("Stake token not allowed"))
      return
    }
    const winnerCount = Number(winners)
    if (!Number.isInteger(winnerCount) || winnerCount < 1 || winnerCount > 100) {
      setError(new Error("Winner count must be an integer from 1 to 100."))
      return
    }
    if (decimals === undefined || !Number.isInteger(decimals)) {
      setError(new Error("Could not read this token’s decimals() yet."))
      return
    }
    let prizeValue: bigint
    try {
      prizeValue = parseUnits(prize.trim(), decimals)
    } catch {
      setError(new Error("Invalid prize value"))
      return
    }
    if (prizeValue <= 0n) {
      setError(new Error("Invalid prize value"))
      return
    }
    const unix = Math.floor(new Date(drawTime).getTime() / 1000)
    if (!Number.isFinite(unix) || unix <= Math.floor(Date.now() / 1000)) {
      setError(new Error("Draw time must be in future"))
      return
    }
    setBusy(true)
    try {
      if (stakeNow) {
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
        functionName: stakeNow ? "createAndStake" : "createLottery",
        args: [postId.trim(), prizeValue, tokenAddress, BigInt(unix), BigInt(winnerCount)],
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
      if (createdId !== undefined) navigate(`/lottery/${createdId.toString()}`)
    } catch (caught) {
      setError(caught)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div>
        <h1 className="font-display text-2xl sm:text-3xl">Create a giveaway</h1>
        <p className="mt-2 text-sm leading-normal text-muted-foreground">
          You can create only, or approve and call createAndStake in one flow to lock the prize immediately. Unstaked raffles stay in “Created”.
        </p>
      </div>
      {!isConnected ? (
        <Alert>
          <AlertTitle>Wallet not connected</AlertTitle>
          <AlertDescription>Connect the organizer wallet to sign. You can still fill the form now.</AlertDescription>
        </Alert>
      ) : null}
      {blocked ? (
        <Alert variant="destructive">
          <AlertTitle>Token is not on the whitelist</AlertTitle>
          <AlertDescription>Stake-token whitelist is enabled. Switch to an allowed token, or ask the owner to call setStakeTokenAllowed first.</AlertDescription>
        </Alert>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>Raffle terms</CardTitle>
          <CardDescription>The post ID is stored on chain only and must be 1 to 19 digits. This page never requests X with it.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={onSubmit}>
            <div className="space-y-2">
              <Label htmlFor="post">X post ID</Label>
              <Input
                id="post"
                className="font-mono"
                value={postId}
                onChange={(event) => setPostId(event.target.value)}
                placeholder="e.g. 1234567890123456789"
                required
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="prize">Stated prize{symbol ? ` (${symbol})` : ""}</Label>
                <Input
                  id="prize"
                  className="font-mono tabular-nums"
                  inputMode="decimal"
                  value={prize}
                  onChange={(event) => setPrize(event.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="winners">Winner count (max 100)</Label>
                <Input
                  id="winners"
                  className="font-mono tabular-nums"
                  inputMode="numeric"
                  value={winners}
                  onChange={(event) => setWinners(event.target.value)}
                  required
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="when">Draw time</Label>
              <Input
                id="when"
                className="font-mono tabular-nums"
                type="datetime-local"
                value={drawTime}
                onChange={(event) => setDrawTime(event.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="token">Stake token</Label>
              <Input id="token" className="font-mono text-xs" value={token} onChange={(event) => setToken(event.target.value)} />
              <p className="text-xs text-muted-foreground">
                {decimals !== undefined && symbol
                  ? `On chain: ${symbol}, ${decimals} decimals. Amounts are converted with parseUnits using this decimals().`
                  : "Reading decimals() and symbol(). Creation is blocked until they load."}
                {allowed === true ? " This token is on the whitelist." : ""}
              </p>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={stakeNow} onChange={(event) => setStakeNow(event.target.checked)} />
              Stake at creation (approve, then createAndStake)
            </label>
            <Button className="w-full" type="submit" size="lg" disabled={busy || blocked || decimals === undefined}>
              {busy ? "Waiting for wallet and on-chain confirmation…" : stakeNow ? "Approve, create, and stake" : "Create only, stake later"}
            </Button>
          </form>
        </CardContent>
      </Card>
      <TxNotice hash={hash} error={error ? new Error(explainError(error)) : undefined} pending={busy} />
      <p className="text-sm">
        <Link className="text-muted-foreground underline underline-offset-4 hover:text-foreground" to="/">
          Back to raffle list
        </Link>
      </p>
    </div>
  )
}
