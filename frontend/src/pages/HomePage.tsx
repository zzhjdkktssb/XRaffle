import { Link } from "react-router-dom"
import { useReadContract, useReadContracts } from "wagmi"
import { xlotteryAbi } from "@/abi/xlottery.ts"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { StatusBadge } from "@/components/StatusBadge.tsx"
import { appConfig } from "@/config.ts"
import { asLottery } from "@/lib/lottery.ts"
import { formatToken, formatWhen, shortAddress } from "@/lib/format.ts"

export function HomePage() {
  const next = useReadContract({
    address: appConfig.lottery,
    abi: xlotteryAbi,
    functionName: "nextLotteryId",
    query: { refetchInterval: 12_000 },
  })
  const count = next.data !== undefined ? Number(next.data) : undefined
  const ids = count && count > 0 ? Array.from({ length: Math.min(count, 50) }, (_, index) => count - 1 - index) : []
  const lotteries = useReadContracts({
    contracts: ids.map((id) => ({
      address: appConfig.lottery,
      abi: xlotteryAbi,
      functionName: "getLottery" as const,
      args: [BigInt(id)] as const,
    })),
    query: { enabled: ids.length > 0, refetchInterval: 12_000 },
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl">正在进行和已经结束的赠奖</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
            每场活动对应一条 X 帖子。举办方把奖金全额锁进合约，授权后端在报名结束后提交参与者快照。中奖名次由 Chainlink VRF 在链上算出，任何人都可以提交对应的 Merkle 证明。状态为「已创建」的活动还没有质押。
          </p>
        </div>
        <Button asChild size="lg">
          <Link to="/create">创建活动</Link>
        </Button>
      </div>

      {next.isPending ? <LoadingCards /> : null}
      {next.error ? (
        <Alert variant="destructive">
          <AlertTitle>读不到合约</AlertTitle>
          <AlertDescription>
            没能从 {appConfig.rpcUrl} 读到活动数量。官方 Base Sepolia 节点有时会拒绝没有浏览器标识的请求；在浏览器里一般可以。也可以在环境变量里换一个 RPC。
            <Button className="mt-3" variant="outline" onClick={() => next.refetch()}>
              重试
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {count === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>还没有活动</CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-6 text-muted-foreground">
            合约里的下一场编号还是 0。连接钱包后可以创建第一场。参与者不会在这里付款。
          </CardContent>
        </Card>
      ) : null}
      {lotteries.isPending && ids.length > 0 ? <LoadingCards /> : null}
      {lotteries.error ? (
        <Alert variant="destructive">
          <AlertTitle>活动列表没有加载完</AlertTitle>
          <AlertDescription>
            <Button variant="outline" onClick={() => lotteries.refetch()}>
              重试
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      <div className="grid gap-3">
        {ids.map((id, index) => {
          const row = lotteries.data?.[index]
          if (!row || row.status !== "success") return null
          const lottery = asLottery(row.result)
          if (!lottery) return null
          return (
            <Link key={id} to={`/lottery/${id}`} className="block">
              <Card className="transition-colors hover:bg-muted/40">
                <CardContent className="flex flex-wrap items-center gap-3 py-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-muted-foreground">第 {id} 场</p>
                    <p className="truncate font-medium">{lottery.xPostId}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      举办方 {shortAddress(lottery.organizer)} · 开奖 {formatWhen(lottery.drawTime)}
                      {lottery.status === 0 ? " · 尚未质押" : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <StatusBadge status={lottery.status} />
                    <p className="mt-2 text-sm">
                      {formatToken(lottery.prizeValue, appConfig.stakeDecimals, appConfig.stakeSymbol)}
                    </p>
                  </div>
                </CardContent>
              </Card>
            </Link>
          )
        })}
      </div>
      {count !== undefined && count > 50 ? (
        <p className="text-sm text-muted-foreground">只显示最近 50 场。更早的场次可以用编号直接打开。</p>
      ) : null}
    </div>
  )
}

function LoadingCards() {
  return (
    <div className="grid gap-3">
      {[0, 1, 2].map((item) => (
        <div key={item} className="h-20 animate-pulse rounded-xl bg-muted" />
      ))}
    </div>
  )
}
