import { useState, type FormEvent } from "react"
import { Link, useNavigate } from "react-router-dom"
import { decodeEventLog, isAddress } from "viem"
import { useAccount, usePublicClient, useWriteContract } from "wagmi"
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
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const [hash, setHash] = useState<`0x${string}`>()

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setError(undefined)
    if (!isConnected || !address) {
      setError(new Error("Connect the organizer wallet first."))
      return
    }
    if (!postId.trim()) {
      setError(new Error("Empty post id"))
      return
    }
    if (!isAddress(token)) {
      setError(new Error("Zero stake token"))
      return
    }
    const winnerCount = Number(winners)
    const prizeNumber = Number(prize)
    if (!Number.isInteger(winnerCount) || winnerCount < 1) {
      setError(new Error("Winner count must be an integer greater than 0."))
      return
    }
    if (!Number.isFinite(prizeNumber) || prizeNumber <= 0) {
      setError(new Error("Invalid prize value"))
      return
    }
    const unix = Math.floor(new Date(drawTime).getTime() / 1000)
    if (!Number.isFinite(unix) || unix <= Math.floor(Date.now() / 1000)) {
      setError(new Error("Draw time must be in future"))
      return
    }
    const prizeValue = BigInt(Math.round(prizeNumber * 10 ** appConfig.stakeDecimals))
    setBusy(true)
    try {
      const txHash = await writeContractAsync({
        address: appConfig.lottery,
        abi: xlotteryAbi,
        functionName: "createLottery",
        args: [postId.trim(), prizeValue, token, BigInt(unix), BigInt(winnerCount)],
      })
      setHash(txHash)
      if (!client) throw new Error("The RPC client is not ready yet")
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
        <h1 className="font-display text-3xl">Create a giveaway</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          Creating does not transfer tokens. Next, approve and stake the same amount as the prize on the detail page;
          the contract locks 100%.
        </p>
      </div>
      {!isConnected ? (
        <Alert>
          <AlertTitle>Wallet not connected</AlertTitle>
          <AlertDescription>
            Connect the organizer wallet to sign. You can still fill in the form first.
          </AlertDescription>
        </Alert>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>Raffle terms</CardTitle>
          <CardDescription>
            The post ID is stored on-chain only. This page will not use it to call X.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={onSubmit}>
            <div className="space-y-2">
              <Label htmlFor="post">X post ID</Label>
              <Input
                id="post"
                value={postId}
                onChange={(event) => setPostId(event.target.value)}
                placeholder="e.g. 1234567890123456789"
                required
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="prize">Declared prize ({appConfig.stakeSymbol})</Label>
                <Input
                  id="prize"
                  inputMode="decimal"
                  value={prize}
                  onChange={(event) => setPrize(event.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="winners">Number of winners</Label>
                <Input
                  id="winners"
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
                type="datetime-local"
                value={drawTime}
                onChange={(event) => setDrawTime(event.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="token">Stake token</Label>
              <Input id="token" value={token} onChange={(event) => setToken(event.target.value)} />
              <p className="text-xs text-muted-foreground">
                The sample environment defaults to mintable test token {appConfig.stakeSymbol} with 6 decimals. If you
                switch tokens, decimals are still taken from the environment as {appConfig.stakeDecimals}.
              </p>
            </div>
            <Button type="submit" size="lg" disabled={busy}>
              {busy ? "Waiting for wallet and confirmation…" : "Create on-chain"}
            </Button>
          </form>
        </CardContent>
      </Card>
      <TxNotice hash={hash} error={error ? new Error(explainError(error)) : undefined} pending={busy} />
      <p className="text-sm">
        <Link className="underline" to="/">
          Back to raffle list
        </Link>
      </p>
    </div>
  )
}
