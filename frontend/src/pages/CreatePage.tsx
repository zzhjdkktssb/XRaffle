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
      setError(new Error("先连接举办方钱包。"))
      return
    }
    if (!/^\d{1,19}$/.test(postId.trim())) {
      setError(new Error("帖子 ID 必须是 1 到 19 位数字。"))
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
      setError(new Error("中奖人数要是 1 到 100 的整数。"))
      return
    }
    if (decimals === undefined || !Number.isInteger(decimals)) {
      setError(new Error("还没读到这枚代币的 decimals()。"))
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
        if (!client) throw new Error("读节点还没准备好")
        await client.waitForTransactionReceipt({ hash: approved })
      }
      const txHash = await writeContractAsync({
        address: appConfig.lottery,
        abi: xlotteryAbi,
        functionName: stakeNow ? "createAndStake" : "createLottery",
        args: [postId.trim(), prizeValue, tokenAddress, BigInt(unix), BigInt(winnerCount)],
      })
      setHash(txHash)
      if (!client) throw new Error("读节点还没准备好")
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
        <h1 className="font-display text-3xl">创建一场赠奖</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          可以只创建，也可以在同一笔流程里先批准再调用 createAndStake，把奖金一次性锁进合约。未质押的活动会停在「已创建」。
        </p>
      </div>
      {!isConnected ? (
        <Alert>
          <AlertTitle>还没连接钱包</AlertTitle>
          <AlertDescription>连接举办方钱包后才能签名。现在也可以先把表单填好。</AlertDescription>
        </Alert>
      ) : null}
      {blocked ? (
        <Alert variant="destructive">
          <AlertTitle>这枚代币不在白名单里</AlertTitle>
          <AlertDescription>合约打开了质押代币白名单。换成已允许的代币，或请所有者先调用 setStakeTokenAllowed。</AlertDescription>
        </Alert>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>活动条件</CardTitle>
          <CardDescription>帖子 ID 只记在链上，必须是 1 到 19 位数字。页面不会拿它去请求 X。</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={onSubmit}>
            <div className="space-y-2">
              <Label htmlFor="post">X 帖子 ID</Label>
              <Input
                id="post"
                value={postId}
                onChange={(event) => setPostId(event.target.value)}
                placeholder="例如 1234567890123456789"
                required
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="prize">宣称奖金{symbol ? `（${symbol}）` : ""}</Label>
                <Input
                  id="prize"
                  inputMode="decimal"
                  value={prize}
                  onChange={(event) => setPrize(event.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="winners">中奖人数（最多 100）</Label>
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
              <Label htmlFor="when">开奖时间</Label>
              <Input
                id="when"
                type="datetime-local"
                value={drawTime}
                onChange={(event) => setDrawTime(event.target.value)}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="token">质押代币</Label>
              <Input id="token" value={token} onChange={(event) => setToken(event.target.value)} />
              <p className="text-xs text-muted-foreground">
                {decimals !== undefined && symbol
                  ? `链上读到 ${symbol}，小数位 ${decimals}。金额按这个 decimals() 用 parseUnits 换算。`
                  : "正在读取 decimals() 和 symbol()。读不到时不能创建。"}
                {allowed === true ? " 这枚代币已在白名单中。" : ""}
              </p>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={stakeNow} onChange={(event) => setStakeNow(event.target.checked)} />
              创建时一并质押（先批准，再调用 createAndStake）
            </label>
            <Button type="submit" size="lg" disabled={busy || blocked || decimals === undefined}>
              {busy ? "等待钱包和链上确认…" : stakeNow ? "批准、创建并质押" : "只创建，稍后再质押"}
            </Button>
          </form>
        </CardContent>
      </Card>
      <TxNotice hash={hash} error={error ? new Error(explainError(error)) : undefined} pending={busy} />
      <p className="text-sm">
        <Link className="underline" to="/">
          返回活动列表
        </Link>
      </p>
    </div>
  )
}
