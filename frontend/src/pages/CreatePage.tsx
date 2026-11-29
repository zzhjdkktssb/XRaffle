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
      setError(new Error("先连接举办方钱包。"))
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
      setError(new Error("中奖人数要是大于 0 的整数。"))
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
          创建本身不转账。下一步要在详情页批准并质押与奖金相同的代币，合约会锁住 100%。
        </p>
      </div>
      {!isConnected ? (
        <Alert>
          <AlertTitle>还没连接钱包</AlertTitle>
          <AlertDescription>连接举办方钱包后才能签名。现在也可以先把表单填好。</AlertDescription>
        </Alert>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>活动条件</CardTitle>
          <CardDescription>帖子 ID 只记在链上，页面不会拿它去请求 X。</CardDescription>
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
                <Label htmlFor="prize">宣称奖金（{appConfig.stakeSymbol}）</Label>
                <Input
                  id="prize"
                  inputMode="decimal"
                  value={prize}
                  onChange={(event) => setPrize(event.target.value)}
                  required
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="winners">中奖人数</Label>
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
                示例环境默认是可铸造的测试币 {appConfig.stakeSymbol}，6 位小数。换成别的代币时，小数位仍按环境变量 {appConfig.stakeDecimals} 计算。
              </p>
            </div>
            <Button type="submit" size="lg" disabled={busy}>
              {busy ? "等待钱包和链上确认…" : "创建并上链"}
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
