import { useReadContract, useReadContracts } from "wagmi"
import { xlotteryAbi } from "@/abi/xlottery.ts"
import { StatusBadge } from "@/components/StatusBadge.tsx"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { amountParts } from "@/components/v3/amount.ts"
import { Counter } from "@/components/v3/Counter.tsx"
import { IconArrow } from "@/components/v3/icons.tsx"
import { LearnMore } from "@/components/v3/LearnMore.tsx"
import { MiniLife } from "@/components/v3/Lifecycle.tsx"
import { Ambient, Story } from "@/components/v3/Story.tsx"
import { VLink } from "@/components/v3/VLink.tsx"
import { useReveal, useTilt } from "@/components/v3/hooks.ts"
import { appConfig, chainLabel } from "@/config.ts"
import { formatWhen, shortAddress } from "@/lib/format.ts"
import { asLottery, type LotteryView } from "@/lib/lottery.ts"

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

  const rows = ids.flatMap((id, index) => {
    const row = lotteries.data?.[index]
    if (!row || row.status !== "success") return []
    const lottery = asLottery(row.result)
    return lottery ? [{ id, lottery }] : []
  })
  const prizeSum = rows.reduce((sum, row) => sum + row.lottery.prizeValue, 0n)
  const prizes = amountParts(prizeSum, appConfig.stakeDecimals, appConfig.stakeSymbol)
  const prizesKnown = count === 0 || lotteries.data !== undefined
  const coin = rows[0] ? amountParts(rows[0].lottery.prizeValue, appConfig.stakeDecimals, appConfig.stakeSymbol).num.slice(0, 4) : ""
  const [statsRef, statsIn] = useReveal<HTMLElement>()

  return (
    <>
      <section className="container hero2" aria-labelledby="hero-title">
        <Ambient />
        <div className="hero2-copy">
          <span className="chip">
            <i />
            {chainLabel}
          </span>
          <h1 id="hero-title">
            Giveaways, <span className="soft">locked on-chain.</span>
          </h1>
          <p className="line">Prize locked. Fair draw. Winner claims.</p>
          <div className="cta-row">
            <VLink className="btn btn-primary btn-lg" to="/create">
              Create raffle <IconArrow />
            </VLink>
            <a className="btn btn-ghost btn-lg" href="#list">
              Browse raffles
            </a>
          </div>
          <LearnMore>
            <p>
              Each raffle maps to an X post. The organizer locks the full prize in the contract, and an authorized backend submits the participant snapshot after registration ends. Winner ranks are computed on chain from Chainlink VRF; anyone can submit the matching Merkle proofs. Raffles in “Created” status are not staked yet.
            </p>
          </LearnMore>
        </div>
        <Story coin={coin} />
      </section>

      {count !== undefined && prizesKnown ? (
        <section ref={statsRef} className={statsIn ? "container in" : "container"} aria-label="Totals" data-reveal="">
          <div className="stat-strip">
            <div>
              <b>
                <Counter value={count} />
              </b>
              <span>Raffles</span>
            </div>
            <div>
              <b>
                <Counter value={prizes.value} decimals={prizes.fraction} />
                <small>{prizes.sym}</small>
              </b>
              <span>Total prizes</span>
            </div>
            <div>
              <b>
                <Counter value={100} />
                <small>%</small>
              </b>
              <span>Collateral</span>
            </div>
          </div>
        </section>
      ) : null}

      <section className="container" id="list" aria-labelledby="list-h" style={{ paddingTop: "clamp(2.5rem, 1.5rem + 3vw, 4rem)" }}>
        <div className="section-head">
          <h2 id="list-h">Open and completed giveaways</h2>
          {count !== undefined ? <span className="t-eyebrow">{count}</span> : null}
        </div>

        {next.isPending || (lotteries.isPending && ids.length > 0 && rows.length === 0) ? <LoadingCards /> : null}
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
          <div className="card">
            <div className="card-head">
              <h2 className="t-title">No raffles yet</h2>
            </div>
            <div className="card-body">
              <p className="t-small">The next raffle id on the contract is still 0. Connect a wallet to create the first one. Participants never pay here.</p>
            </div>
          </div>
        ) : null}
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

        <ul className="list2">
          {rows.map((row, index) => (
            <RaffleCard key={row.id} id={row.id} lottery={row.lottery} index={index} />
          ))}
        </ul>
        {count !== undefined && count > 50 ? (
          <p className="t-small">Showing the latest 50 raffles. Older ones can be opened by id.</p>
        ) : null}
      </section>
    </>
  )
}

function RaffleCard({ id, lottery, index }: { id: number; lottery: LotteryView; index: number }) {
  const [reveal, shown] = useReveal<HTMLLIElement>()
  const tilt = useTilt<HTMLAnchorElement>(5)
  const prize = amountParts(lottery.prizeValue, appConfig.stakeDecimals, appConfig.stakeSymbol)
  const name = `xr-post-${id}`
  const prizeName = `xr-prize-${id}`
  return (
    <li ref={reveal} className={shown ? "in" : undefined} data-reveal="" style={{ ["--i" as string]: index }}>
      <VLink
        ref={tilt}
        className="rcard"
        to={`/lottery/${id}`}
      >
        <div className="rc-top">
          <span className="t-eyebrow">Raffle #{id}</span>
          <StatusBadge status={lottery.status} />
        </div>
        <div className="rc-prize" style={{ viewTransitionName: prizeName, viewTransitionClass: "morph" }}>
          <b>
            <Counter value={prize.value} decimals={prize.fraction} />
          </b>
          <span>{prize.sym}</span>
        </div>
        <MiniLife status={lottery.status} />
        <div className="rc-bottom">
          <div>
            <p className="rc-post" style={{ viewTransitionName: name, viewTransitionClass: "morph" }}>
              {lottery.xPostId}
            </p>
            <p className="rc-when">
              Organizer <span className="mono">{shortAddress(lottery.organizer)}</span>
              {" · Draw "}
              <span className="mono">{formatWhen(lottery.drawTime)}</span>
              {lottery.status === 0 ? " · Not staked yet" : ""}
            </p>
          </div>
          <span className="rc-go">
            <IconArrow />
          </span>
        </div>
      </VLink>
    </li>
  )
}

function LoadingCards() {
  return (
    <div className="list2">
      {[0, 1].map((item) => (
        <div key={item} className="skeleton" />
      ))}
    </div>
  )
}
