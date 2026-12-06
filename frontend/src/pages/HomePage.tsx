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
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl">Open and completed giveaways</h1>
          <p className="mt-2 max-w-2xl text-sm leading-normal text-muted-foreground">
            Each raffle maps to an X post. The organizer locks the full prize in the contract, and an authorized backend submits the participant snapshot after registration ends. Winner ranks are computed on chain from Chainlink VRF; anyone can submit the matching Merkle proofs. Raffles in “Created” status are not staked yet.
          </p>
        </div>
        <Button asChild size="lg" className="w-full sm:w-auto">
          <Link to="/create">Create raffle</Link>
        </Button>
      </div>

      {next.isPending ? <LoadingCards /> : null}
      {next.error ? (
        <Alert variant="destructive">
          <AlertTitle>Could not read the contract</AlertTitle>
          <AlertDescription>
            Failed to read raffle count from {appConfig.rpcUrl}. Official Base Sepolia nodes sometimes reject requests without a browser User-Agent; that usually works in a browser. You can also point the env vars at another RPC.
            <Button className="mt-3" variant="outline" onClick={() => next.refetch()}>
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}
      {count === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No raffles yet</CardTitle>
          </CardHeader>
          <CardContent className="text-sm leading-6 text-muted-foreground">
            The next raffle id on the contract is still 0. Connect a wallet to create the first one. Participants never pay here.
          </CardContent>
        </Card>
      ) : null}
      {lotteries.isPending && ids.length > 0 ? <LoadingCards /> : null}
      {lotteries.error ? (
        <Alert variant="destructive">
          <AlertTitle>Raffle list did not finish loading</AlertTitle>
          <AlertDescription>
            <Button variant="outline" onClick={() => lotteries.refetch()}>
              Retry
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
              <Card className="transition-colors hover:border-foreground/30 hover:bg-muted/40">
                <CardContent className="flex flex-wrap items-center gap-3 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="font-mono text-[11px] text-muted-foreground">Raffle #{id}</p>
                    <p className="truncate font-mono text-sm">{lottery.xPostId}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Organizer <span className="font-mono">{shortAddress(lottery.organizer)}</span>
                      {" · Draw "}
                      <span className="font-mono">{formatWhen(lottery.drawTime)}</span>
                      {lottery.status === 0 ? " · Not staked yet" : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <StatusBadge status={lottery.status} />
                    <p className="mt-1.5 font-mono text-sm tabular-nums">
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
        <p className="text-sm text-muted-foreground">Showing the latest 50 raffles. Older ones can be opened by id.</p>
      ) : null}
    </div>
  )
}

function LoadingCards() {
  return (
    <div className="grid gap-3">
      {[0, 1, 2].map((item) => (
        <div key={item} className="h-20 animate-pulse rounded-lg bg-muted" />
      ))}
    </div>
  )
}
