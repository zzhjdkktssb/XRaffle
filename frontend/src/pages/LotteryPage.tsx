import { useEffect, useMemo, useState } from "react"
import { Link, useParams } from "react-router-dom"
import { getAddress, parseUnits, zeroAddress, type Address, type Hex } from "viem"
import { useAccount, usePublicClient, useReadContract, useReadContracts, useWriteContract } from "wagmi"
import { erc20Abi } from "@/abi/erc20.ts"
import { xlotteryAbi } from "@/abi/xlottery.ts"
import { StatusBadge } from "@/components/StatusBadge.tsx"
import { TxNotice } from "@/components/TxNotice.tsx"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { AddressChip, ExtLink } from "@/components/v3/AddressChip.tsx"
import { InfoTip } from "@/components/v3/InfoTip.tsx"
import { amountParts } from "@/components/v3/amount.ts"
import { Counter } from "@/components/v3/Counter.tsx"
import { Disclosure } from "@/components/v3/Disclosure.tsx"
import { IconFlag, IconPeople, IconTree, IconUser } from "@/components/v3/icons.tsx"
import { Identicon } from "@/components/v3/Identicon.tsx"
import { LearnMore } from "@/components/v3/LearnMore.tsx"
import { Lifecycle } from "@/components/v3/Lifecycle.tsx"
import { Seal } from "@/components/v3/Story.tsx"
import { VLink } from "@/components/v3/VLink.tsx"
import { appConfig } from "@/config.ts"
import { readDemoProfile, writeDemoProfile, type DemoChecks } from "@/lib/eligibility.ts"
import { explainError } from "@/lib/errors.ts"
import {
  basescanAddress,
  formatDuration,
  formatToken,
  formatWhen,
  postUrl,
  remaining,
  shortAddress,
} from "@/lib/format.ts"
import { asLottery, ZERO_ROOT, type LotteryView } from "@/lib/lottery.ts"
import { merkleRootAndProofs, rosterContentHash, selectWinners } from "@/lib/merkle.ts"
import { parseAddressList, readRoster, writeRoster } from "@/lib/roster.ts"
import { queryClient } from "@/wagmi.ts"

const CHECKS: Array<{ key: keyof DemoChecks; label: string }> = [
  { key: "repost", label: "Reposted the campaign post" },
  { key: "like", label: "Liked the campaign post" },
  { key: "reply", label: "Replied to the campaign post" },
  { key: "follow", label: "Followed the organizer" },
  { key: "premium", label: "X Premium" },
]

export function LotteryPage() {
  const params = useParams()
  const idText = params.id ?? ""
  const lotteryId = /^\d+$/.test(idText) ? BigInt(idText) : null
  const { address } = useAccount()
  const client = usePublicClient()
  const { writeContractAsync } = useWriteContract()
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>()
  const [hash, setHash] = useState<`0x${string}`>()

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const lotteryRead = useReadContract({
    address: appConfig.lottery,
    abi: xlotteryAbi,
    functionName: "getLottery",
    args: lotteryId !== null ? [lotteryId] : undefined,
    query: { enabled: lotteryId !== null, refetchInterval: 12_000 },
  })
  const lottery = lotteryRead.data ? asLottery(lotteryRead.data) : null
  const exists = lottery !== null && lottery.organizer !== zeroAddress

  const globals = useReadContracts({
    contracts: [
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "paused" },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "owner" },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "vrfFulfillmentTimeout" },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "councilThreshold" },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "resolutionDelay" },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "lotteryRandomWord", args: [lotteryId ?? 0n] },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "drawRequestedAt", args: [lotteryId ?? 0n] },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "disputes", args: [lotteryId ?? 0n] },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "authorizedBackends", args: [address ?? zeroAddress] },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "isCouncilMember", args: [address ?? zeroAddress] },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "treasury" },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "nextProposalId" },
    ],
    query: { enabled: lotteryId !== null, refetchInterval: 12_000 },
  })

  function valueAt<T>(index: number) {
    const row = globals.data?.[index]
    return row?.status === "success" ? (row.result as T) : undefined
  }

  const paused = valueAt<boolean>(0)
  const owner = valueAt<Address>(1)
  const vrfTimeout = valueAt<bigint>(2)
  const councilThreshold = valueAt<bigint>(3)
  const resolutionDelay = valueAt<bigint>(4)
  const randomWord = valueAt<bigint>(5)
  const requestedAt = valueAt<bigint>(6)
  const dispute = valueAt<{
    raiser: Address
    evidenceHash: Hex
    bond: bigint
    raisedAt: bigint
    statusBefore: number
    open: boolean
  }>(7)
  const isBackend = Boolean(address && valueAt<boolean>(8))
  const isCouncil = Boolean(address && valueAt<boolean>(9))
  const treasury = valueAt<Address>(10)
  const nextProposalId = valueAt<bigint>(11)

  const tokenReads = useReadContracts({
    contracts: lottery
      ? [
          { address: lottery.stakeToken, abi: erc20Abi, functionName: "symbol" },
          { address: lottery.stakeToken, abi: erc20Abi, functionName: "decimals" },
          { address: lottery.stakeToken, abi: erc20Abi, functionName: "balanceOf", args: [address ?? zeroAddress] },
          {
            address: lottery.stakeToken,
            abi: erc20Abi,
            functionName: "allowance",
            args: [address ?? zeroAddress, appConfig.lottery],
          },
          { address: lottery.stakeToken, abi: erc20Abi, functionName: "isMockToken" },
        ]
      : [],
    query: { enabled: Boolean(lottery), refetchInterval: 12_000 },
  })
  const symbol =
    tokenReads.data?.[0]?.status === "success" ? String(tokenReads.data[0].result) : appConfig.stakeSymbol
  const decimals =
    tokenReads.data?.[1]?.status === "success" ? Number(tokenReads.data[1].result) : appConfig.stakeDecimals
  const balance = tokenReads.data?.[2]?.status === "success" ? (tokenReads.data[2].result as bigint) : undefined
  const allowance = tokenReads.data?.[3]?.status === "success" ? (tokenReads.data[3].result as bigint) : undefined
  const isMockToken = tokenReads.data?.[4]?.status === "success" && tokenReads.data[4].result === true
  const mainnet = appConfig.chainId === 1 || appConfig.chainId === 8453
  const showFaucet = Boolean(isMockToken && !mainnet)

  async function run(send: () => Promise<`0x${string}`>) {
    if (!client) {
      setError(new Error("RPC client is not ready yet"))
      return
    }
    setError(undefined)
    setBusy(true)
    try {
      const tx = await send()
      setHash(tx)
      await client.waitForTransactionReceipt({ hash: tx })
      await queryClient.invalidateQueries()
    } catch (caught) {
      setError(caught)
    } finally {
      setBusy(false)
    }
  }

  if (lotteryId === null) {
    return <Missing message="Raffle id is not a number." />
  }
  if (lotteryRead.isPending || globals.isPending) {
    return <div className="h-48 animate-pulse rounded-lg bg-muted" />
  }
  if (lotteryRead.error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not read this raffle</AlertTitle>
        <AlertDescription>
          {explainError(lotteryRead.error)}
          <Button className="mt-3" variant="outline" onClick={() => lotteryRead.refetch()}>
            Retry
          </Button>
        </AlertDescription>
      </Alert>
    )
  }
  if (!exists || !lottery) return <Missing message={`Raffle #${idText} does not exist yet.`} />

  const me = address ? getAddress(address) : undefined
  const organizer = me && getAddress(lottery.organizer) === me
  const sameToken = getAddress(lottery.stakeToken) === getAddress(appConfig.stakeToken)
  const shownSymbol = sameToken ? symbol : symbol || "token"
  const shownDecimals = sameToken ? decimals : decimals
  const lockAt = Number(lottery.snapshotTime + lottery.challengePeriod)
  const disputeUntil = lottery.winnersSetAt > 0n ? Number(lottery.winnersSetAt + lottery.disputeWindow) : 0
  const claimUntil = lottery.winnersSetAt > 0n ? Number(lottery.winnersSetAt + lottery.claimPeriod) : 0
  const refundAfter = Math.max(disputeUntil, claimUntil)
  const rootSet = lottery.participantsRoot !== ZERO_ROOT
  const iAmOwner = Boolean(owner && me && getAddress(owner) === me)
  const vrfTimedOut =
    lottery.status === 3 &&
    requestedAt !== undefined &&
    vrfTimeout !== undefined &&
    requestedAt > 0n &&
    now >= Number(requestedAt + vrfTimeout)
  const canCancel =
    lottery.status === 0 ||
    (lottery.status === 1 && !rootSet && now < Number(lottery.drawTime)) ||
    vrfTimedOut
  const showCancel = canCancel && (paused ? iAmOwner : Boolean(organizer || iAmOwner))
  const explorer = basescanAddress(appConfig.lottery, appConfig.chainId)
  const link = postUrl(lottery.xPostId)

  const prize = amountParts(lottery.prizeValue, shownDecimals, shownSymbol)
  const locked = amountParts(lottery.stakeAmount, shownDecimals, shownSymbol)
  const randomText = randomWord && randomWord > 0n ? `${randomWord.toString(16).slice(0, 12)}…` : "None yet"

  return (
    <div className="container">
      <div className="dhead">
        <div className="dhead-top">
          <span className="t-eyebrow">Raffle #{idText}</span>
          <VLink className="btn btn-ghost" to="/">
            Back to list
          </VLink>
        </div>
        <h1 style={{ viewTransitionName: `xr-post-${idText}`, viewTransitionClass: "morph" }}>{lottery.xPostId}</h1>
        <div className="row">
          <StatusBadge status={lottery.status} />
          {lottery.status === 0 ? <span className="t-small">Not staked yet</span> : null}
          {paused ? (
            <span className="t-small" style={{ display: "inline-flex", alignItems: "center", gap: "0.4rem" }}>
              <span style={{ width: 7, height: 7, borderRadius: 99, background: "var(--danger)" }} aria-hidden="true" />
              Contract paused
            </span>
          ) : null}
        </div>
      </div>
      <div className="with-rail">
        <div className="main-col">
      <section className="prize-hero">
        <div className="ph-top">
          <div className="ph-amount">
            <h2 className="lab">
              On-chain state
              <InfoTip label="About on-chain state" text="Numbers come from the contract, not the X API." />
            </h2>
            <p className="sr-only">Stated prize</p>
            <b style={{ viewTransitionName: `xr-prize-${idText}`, viewTransitionClass: "morph" }}>
              <Counter value={prize.value} decimals={prize.fraction} />
              <small>{prize.sym}</small>
            </b>
            <span className="t-caption">Stated prize</span>
          </div>
          <Seal />
        </div>
        <dl className="ph-stats">
          <div>
            <dt>Currently locked</dt>
            <dd>
              <Counter value={locked.value} decimals={locked.fraction} />
              <small>{locked.sym}</small>
            </dd>
          </div>
          <div>
            <dt>Winner count</dt>
            <dd>
              <Counter value={Number(lottery.winnerCount)} />
            </dd>
          </div>
          <div>
            <dt>Participants</dt>
            <dd>
              {lottery.participantCount > 0n ? <Counter value={Number(lottery.participantCount)} /> : "None yet"}
            </dd>
          </div>
        </dl>
        {lottery.status <= 5 ? <Lifecycle status={lottery.status} /> : null}
        <LearnMore label="All on-chain facts">
          <dl className="facts2">
            <div>
              <dt>Draw time</dt>
              <dd>{`${formatWhen(lottery.drawTime)} · ${remaining(Number(lottery.drawTime)).replace("Time reached", "Due")}`}</dd>
            </div>
            <div>
              <dt>Share per winner</dt>
              <dd>
                {lottery.prizePerWinner > 0n
                  ? `${formatToken(lottery.prizePerWinner, shownDecimals, shownSymbol)}${lottery.remainder > 0n ? `, remainder ${formatToken(lottery.remainder, shownDecimals, shownSymbol)} to rank 1` : ""}`
                  : "Computed after winners are set"}
              </dd>
            </div>
            <div>
              <dt>Challenge period (set at creation)</dt>
              <dd>{formatDuration(lottery.challengePeriod)}</dd>
            </div>
            <div>
              <dt>Dispute window (set at creation)</dt>
              <dd>{formatDuration(lottery.disputeWindow)}</dd>
            </div>
            <div>
              <dt>Claim period (set at creation)</dt>
              <dd>{formatDuration(lottery.claimPeriod)}</dd>
            </div>
            <div>
              <dt>Stake token</dt>
              <dd>{shortAddress(lottery.stakeToken)}</dd>
            </div>
            <div>
              <dt>Merkle root</dt>
              <dd>{lottery.participantsRoot === ZERO_ROOT ? "None yet" : `${lottery.participantsRoot.slice(0, 10)}…`}</dd>
            </div>
          </dl>
        </LearnMore>
      </section>

      {organizer && lottery.status === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Approve and stake 100%</CardTitle>
            <CardDescription>
              Approve the contract to pull {formatToken(lottery.prizeValue, shownDecimals, shownSymbol)}, then stake. Participants do not pay this.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>Balance: {balance !== undefined ? formatToken(balance, shownDecimals, shownSymbol) : "Connect wallet to show"}</p>
            <p>Allowance: {allowance !== undefined ? formatToken(allowance, shownDecimals, shownSymbol) : "—"}</p>
            <div className="flex flex-wrap gap-2">
              {showFaucet ? (
                <Button
                  disabled={busy}
                  variant="outline"
                  onClick={() =>
                    run(() =>
                      writeContractAsync({
                        address: lottery.stakeToken,
                        abi: erc20Abi,
                        functionName: "mint",
                        args: [me!, 1_000n * 10n ** BigInt(shownDecimals)],
                      }),
                    )
                  }
                >
                  Mint test tokens
                </Button>
              ) : null}
              <Button
                size="lg"
                disabled={busy || !me}
                onClick={() =>
                  run(async () => {
                    if ((allowance ?? 0n) < lottery.prizeValue) {
                      const approved = await writeContractAsync({
                        address: lottery.stakeToken,
                        abi: erc20Abi,
                        functionName: "approve",
                        args: [appConfig.lottery, lottery.prizeValue],
                      })
                      await client?.waitForTransactionReceipt({ hash: approved })
                    }
                    return writeContractAsync({
                      address: appConfig.lottery,
                      abi: xlotteryAbi,
                      functionName: "stakeForLottery",
                      args: [lotteryId],
                    })
                  })
                }
              >
                {busy ? "Working…" : "Approve and lock the full prize"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              “Mint test tokens” appears only on testnets when the token implements isMockToken(). Mainnet and ordinary ERC-20s never show this button.
            </p>
          </CardContent>
        </Card>
      ) : null}

      <RosterCard
        key={lotteryId.toString()}
        lottery={lottery}
        lotteryId={lotteryId}
        busy={busy}
        isBackend={isBackend}
        now={now}
        randomWord={randomWord}
        me={me}
        canLock={lottery.status === 1 && rootSet && !lottery.rootChallenged && now >= lockAt}
        lockHint={
          lottery.rootChallenged
            ? "Someone challenged this snapshot; locking stays paused until the council resolves it."
            : lottery.status === 1 && rootSet && now < lockAt
              ? `Challenge period not ended; lock after ${formatWhen(lockAt)}.`
              : undefined
        }
        canDraw={lottery.status === 2 && now >= Number(lottery.drawTime)}
        drawHint={lottery.status === 2 && now < Number(lottery.drawTime) ? `Draw time not reached: ${formatWhen(lottery.drawTime)}` : undefined}
        onRun={run}
        write={writeContractAsync}
      />

      {lottery.winners.length > 0 ? (
        <section className="panel" style={{ order: 1 }}>
          <div className="panel-head">
            <h2>
              Winner addresses
              <InfoTip
                label="About winner addresses"
                text="Ranks come from on-chain randomness and participant count. The page only shows addresses the contract already accepted."
              />
            </h2>
            <span className="t-eyebrow">#{lottery.winners.length}</span>
          </div>
          {lottery.winners.map((winner) => {
            const mine = Boolean(me && getAddress(winner) === me)
            return (
              <div key={winner} className="winner2">
                <Identicon address={winner} />
                <div className="who">
                  <small>Winner</small>
                  <AddressChip value={winner} label="Copy winner address" full />
                  {mine ? <span> · this is the connected wallet</span> : null}
                </div>
              </div>
            )
          })}
          {lottery.status === 4 || lottery.status === 5 ? (
            <ClaimCard
              lottery={lottery}
              lotteryId={lotteryId}
              me={me}
              decimals={shownDecimals}
              symbol={shownSymbol}
              busy={busy}
              disputeOpen={Boolean(dispute?.open)}
              onRun={run}
              write={writeContractAsync}
            />
          ) : null}
        </section>
      ) : lottery.status === 4 ? (
        <Alert style={{ order: 1 }}>
          <AlertTitle>Randomness is back; winners not written yet</AlertTitle>
          <AlertDescription>Anyone can submit proofs from the local roster and on-chain randomness. The roster must match the submitted Merkle root; this page does not change ranks.</AlertDescription>
        </Alert>
      ) : null}

      <DisputeCard
        lottery={lottery}
        lotteryId={lotteryId}
        me={me}
        bond={lottery.disputeBondAmount}
        dispute={dispute}
        winnersSetAt={lottery.winnersSetAt}
        disputeWindow={lottery.disputeWindow}
        now={now}
        decimals={shownDecimals}
        symbol={shownSymbol}
        busy={busy}
        onRun={run}
        write={writeContractAsync}
      />

      {showCancel ? (
        <Card style={{ order: 6 }}>
          <CardHeader>
            <CardTitle>Cancel and refund stake</CardTitle>
            <CardDescription>
              Unstaked raffles can be cancelled. Staked raffles with no snapshot and registration still open can be cancelled. After randomness timeout
              {vrfTimeout !== undefined ? ` (${formatDuration(vrfTimeout)})` : ""}
               a pending draw can be cancelled. After a snapshot is submitted, the organizer cannot cancel unilaterally.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() =>
                run(() =>
                  writeContractAsync({
                    address: appConfig.lottery,
                    abi: xlotteryAbi,
                    functionName: "cancelLottery",
                    args: [lotteryId],
                  }),
                )
              }
            >
              Cancel this raffle
            </Button>
          </CardContent>
        </Card>
      ) : rootSet && (lottery.status === 1 || lottery.status === 2 || lottery.status === 3) ? (
        <Alert style={{ order: 6 }}>
          <AlertTitle>Cannot cancel unilaterally after snapshot</AlertTitle>
          <AlertDescription>
            {lottery.status === 3
              ? "Randomness has not timed out yet. After timeout the organizer or owner can cancel; until then only a council proposal can cancel."
              : "Neither the organizer nor the owner can cancel unilaterally around snapshot lock. The council can propose a cancel."}
          </AlertDescription>
        </Alert>
      ) : null}

      {organizer && lottery.winners.length > 0 && (lottery.status === 4 || lottery.status === 5) ? (
        <Card style={{ order: 6 }}>
          <CardHeader>
            <CardTitle>Refund unclaimed stake</CardTitle>
            <CardDescription>
              Winners claim fixed shares themselves. Dispute window until {disputeUntil ? formatWhen(disputeUntil) : "—"}, claim period until{" "}
              {claimUntil ? formatWhen(claimUntil) : "—"}. Only after both times pass, with no open dispute, can the organizer reclaim unclaimed stake.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button
              variant="outline"
              disabled={busy || now <= refundAfter || Boolean(dispute?.open) || lottery.stakeAmount === 0n}
              onClick={() =>
                run(() =>
                  writeContractAsync({
                    address: appConfig.lottery,
                    abi: xlotteryAbi,
                    functionName: "markPrizesDistributed",
                    args: [lotteryId],
                  }),
                )
              }
            >
              Mark prize distribution complete
            </Button>
            <Button
              disabled={busy || now <= refundAfter || Boolean(dispute?.open) || lottery.stakeAmount === 0n}
              onClick={() =>
                run(() =>
                  writeContractAsync({
                    address: appConfig.lottery,
                    abi: xlotteryAbi,
                    functionName: "refundUnclaimed",
                    args: [lotteryId],
                  }),
                )
              }
            >
              Refund unclaimed stake
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <CouncilCard
        lottery={lottery}
        lotteryId={lotteryId}
        me={me}
        isCouncil={isCouncil}
        councilThreshold={councilThreshold}
        resolutionDelay={resolutionDelay}
        nextProposalId={nextProposalId}
        treasury={treasury}
        busy={busy}
        decimals={shownDecimals}
        symbol={shownSymbol}
        onRun={run}
        write={writeContractAsync}
      />

      <XAccountPanel key={me ?? "signed-out"} address={me} />

      <div style={{ order: 8 }}>
        <TxNotice hash={hash} error={error} pending={busy} />
      </div>
        </div>
        <aside className="rail-col" aria-label="Verify on-chain">
          <div className="card rail2">
            <div className="verify-head">
              <span className="t-eyebrow">Verify</span>
              <span className="chip ok">
                <i />
                On-chain
              </span>
            </div>
            <div className="ri">
              <span>Contract</span>
              <AddressChip value={appConfig.lottery} label="Copy contract address" />
            </div>
            <div className="ri">
              <span>Organizer</span>
              <AddressChip value={lottery.organizer} label="Copy organizer address" />
            </div>
            <div className="ri">
              <span>Stake token</span>
              <AddressChip value={lottery.stakeToken} label="Copy stake token address" />
            </div>
            <div className="ri">
              <span>Merkle root</span>
              {lottery.participantsRoot === ZERO_ROOT ? (
                <span className="addr-text">None yet</span>
              ) : (
                <AddressChip value={lottery.participantsRoot} label="Copy Merkle root address" />
              )}
            </div>
            <div className="ri">
              <span>Random word</span>
              <span className="addr">
                <span className="addr-text">{randomText}</span>
              </span>
            </div>
            <hr className="divider" />
            {link ? (
              <span className="label-row">
                <ExtLink href={link}>View this post on X</ExtLink>
                <InfoTip label="About this link" text=". This only opens the page; it will not like, follow, or repost for you." />
              </span>
            ) : (
              <p className="t-small">Post ID is not digits-only, so no X link is generated and it is not queried.</p>
            )}
            {explorer ? <ExtLink href={explorer}>View contract on Basescan</ExtLink> : null}
          </div>
        </aside>
      </div>
    </div>
  )
}

function Missing({ message }: { message: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Raffle not found</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p>{message}</p>
        <Button asChild variant="outline">
          <Link to="/">Back to list</Link>
        </Button>
      </CardContent>
    </Card>
  )
}

function XAccountPanel({ address }: { address?: Address }) {
  const [profile, setProfile] = useState(() => readDemoProfile(address))

  function update(next: typeof profile) {
    setProfile(next)
    if (address) writeDemoProfile(address, next)
  }

  return (
    <Disclosure title="Sign in with X" icon={<IconUser />} state="Closed" order={5}>
      <p className="t-small">Entry is closed. It does not call api.x.com or api.twitter.com, and will not show as verified.</p>
      <div className="btn-row">
        <Button type="button" disabled>
          Sign in with X
        </Button>
      </div>
      <p className="t-small">
        Eligibility checks stay in this browser for local demo only. They are not a binding proof and cannot build an official snapshot.
      </p>
      <div className="field">
        <Label htmlFor="handle">Demo X handle</Label>
        <Input
          id="handle"
          className="input sans"
          value={profile.handle}
          placeholder="Optional"
          disabled={!address}
          onChange={(event) => update({ ...profile, handle: event.target.value })}
        />
      </div>
      <ul className="form" style={{ gap: "0.625rem" }}>
        {CHECKS.map((item) => (
          <li key={item.key}>
            <label className={address ? "check" : "check is-disabled"}>
              <input
                type="checkbox"
                disabled={!address}
                checked={profile.checks[item.key]}
                onChange={(event) =>
                  update({
                    ...profile,
                    checks: { ...profile.checks, [item.key]: event.target.checked },
                  })
                }
              />
              <span>
                {item.label}
                <span className="dim"> · unverified</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {!address ? <p className="t-small">After you connect a wallet, these demo checks are stored locally.</p> : null}
    </Disclosure>
  )
}


type Send = ReturnType<typeof useWriteContract>["writeContractAsync"]

const PROPOSAL_LABELS = [
  "Compensate winner",
  "Dismiss dispute",
  "Slash to treasury",
  "Refund remaining stake",
  "Cancel raffle",
  "Accept snapshot challenge",
  "Reject snapshot challenge",
]

function RosterCard({
  lottery,
  lotteryId,
  busy,
  isBackend,
  now,
  randomWord,
  me,
  canLock,
  lockHint,
  canDraw,
  drawHint,
  onRun,
  write,
}: {
  lottery: LotteryView
  lotteryId: bigint
  busy: boolean
  isBackend: boolean
  now: number
  randomWord?: bigint
  me?: Address
  canLock: boolean
  lockHint?: string
  canDraw: boolean
  drawHint?: string
  onRun: (send: () => Promise<`0x${string}`>) => Promise<void>
  write: Send
}) {
  const [text, setText] = useState(() => readRoster(appConfig.chainId, lotteryId.toString()).join("\n"))
  const [formError, setFormError] = useState<string>()
  const [reason, setReason] = useState("0x")

  const accounts = useMemo(() => {
    try {
      return parseAddressList(text)
    } catch {
      return []
    }
  }, [text])

  function save() {
    try {
      const next = parseAddressList(text)
      writeRoster(appConfig.chainId, lotteryId.toString(), next)
      setText(next.join("\n"))
      setFormError(undefined)
    } catch (caught) {
      setFormError(caught instanceof Error ? caught.message : "Roster was not saved")
    }
  }

  const tree = useMemo(() => {
    try {
      return accounts.length ? merkleRootAndProofs(accounts) : null
    } catch {
      return null
    }
  }, [accounts])

  const registrationClosed = now >= Number(lottery.drawTime)
  const rootMatches = Boolean(tree && tree.root.toLowerCase() === lottery.participantsRoot.toLowerCase())
  const countMatches = Boolean(tree && BigInt(tree.accounts.length) === lottery.participantCount)
  const derived =
    tree && randomWord && randomWord > 0n && countMatches
      ? selectWinners(tree.accounts, randomWord, Number(lottery.winnerCount))
      : null
  const challengeOpen =
    lottery.status === 1 &&
    lottery.participantsRoot !== ZERO_ROOT &&
    !lottery.rootChallenged &&
    now < Number(lottery.snapshotTime + lottery.challengePeriod)

  return (
    <Disclosure title="Snapshot, draw, and winner proofs" icon={<IconTree />} state={`${accounts.length} in roster`} order={2}>
      <p className="t-small">
        The roster lives only in this browser; leaves are double-hashes of (index, address). Submitting the snapshot root must be signed by an authorized backend. The current wallet{" "}
        {isBackend ? "is" : "is not"} an authorized backend. Winner ranks come from the random word; anyone can submit matching proofs.
      </p>
      <div className="form">
        <Label htmlFor="roster">Local demo roster, one address per line</Label>
        <Textarea id="roster" className="font-mono text-xs" rows={5} value={text} onChange={(event) => setText(event.target.value)} placeholder="0x..." />
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={!me}
            onClick={() => {
              if (!me) return
              const unique = [...new Set([...accounts, me])]
              setText(unique.join("\n"))
              writeRoster(appConfig.chainId, lotteryId.toString(), unique)
            }}
          >
            Add current address to roster
          </Button>
          <Button type="button" variant="outline" onClick={save}>
            Save in this browser
          </Button>
        </div>
        {formError ? <p className="text-sm text-destructive">{formError}</p> : null}
        <p className="font-mono text-xs break-all text-muted-foreground">
          Local root: {tree ? tree.root : "empty roster or invalid address"}
          {lottery.participantCount > 0n ? ` · on-chain count ${lottery.participantCount.toString()}` : ""}
        </p>
        {lottery.status === 1 && !registrationClosed ? (
          <p className="text-sm text-muted-foreground">Registration is still open until {formatWhen(lottery.drawTime)} before a snapshot can be submitted.</p>
        ) : null}
        {lottery.status === 1 && registrationClosed ? (
          <Button
            disabled={busy || !isBackend || !tree}
            onClick={() => {
              if (!tree) return
              return onRun(() =>
                write({
                  address: appConfig.lottery,
                  abi: xlotteryAbi,
                  functionName: "submitParticipantsRoot",
                  args: [
                    lotteryId,
                    tree.root,
                    BigInt(tree.accounts.length),
                    `browser://lottery/${lotteryId.toString()}`,
                    rosterContentHash(tree.accounts),
                  ],
                }),
              )
            }}
          >
            Submit participants snapshot root
          </Button>
        ) : null}
        {challengeOpen && me && getAddress(lottery.organizer) !== me ? (
          <div className="space-y-2 border-t pt-3">
            <Label htmlFor="challenge">Challenge reason hash</Label>
            <Input id="challenge" className="font-mono text-xs" value={reason} onChange={(event) => setReason(event.target.value.trim())} />
            <Button
              variant="outline"
              disabled={busy || !/^0x[0-9a-fA-F]{64}$/.test(reason)}
              onClick={() =>
                onRun(() =>
                  write({
                    address: appConfig.lottery,
                    abi: xlotteryAbi,
                    functionName: "challengeRoot",
                    args: [lotteryId, reason as Hex],
                  }),
                )
              }
            >
              Post bond and challenge this snapshot
            </Button>
          </div>
        ) : null}
        {lockHint ? <p className="text-sm text-muted-foreground">{lockHint}</p> : null}
        {lottery.status === 1 && lottery.participantsRoot !== ZERO_ROOT ? (
          <Button
            disabled={busy || !canLock}
            onClick={() =>
              onRun(() =>
                write({
                  address: appConfig.lottery,
                  abi: xlotteryAbi,
                  functionName: "lockSnapshot",
                  args: [lotteryId],
                }),
              )
            }
          >
            Lock snapshot
          </Button>
        ) : null}
        {drawHint ? <p className="text-sm text-muted-foreground">{drawHint}</p> : null}
        {lottery.status === 2 ? (
          <Button
            disabled={busy || !canDraw}
            onClick={() =>
              onRun(() =>
                write({
                  address: appConfig.lottery,
                  abi: xlotteryAbi,
                  functionName: "requestDraw",
                  args: [lotteryId],
                }),
              )
            }
          >
            Request Chainlink randomness
          </Button>
        ) : null}
        {lottery.status === 3 ? <p className="text-sm text-muted-foreground">Randomness requested. Winner proofs cannot be submitted until it is fulfilled.</p> : null}
        {lottery.status === 4 && lottery.winners.length === 0 ? (
          <div className="space-y-2">
            {derived ? (
              <>
                <p className="text-sm">On-chain derived winners (order is fixed):</p>
                {derived.map((account, index) => (
                  <p key={account} className="font-mono text-xs break-all">
                    {index + 1}. {account}
                  </p>
                ))}
                <Button
                  disabled={busy || !tree || !rootMatches}
                  onClick={() => {
                    if (!tree || !derived) return
                    const proofs = derived.map((winner) => {
                      const index = tree.accounts.findIndex((item) => item.toLowerCase() === winner.toLowerCase())
                      return tree.proofs[index]
                    })
                    return onRun(() =>
                      write({
                        address: appConfig.lottery,
                        abi: xlotteryAbi,
                        functionName: "setWinnersWithProofs",
                        args: [lotteryId, derived, proofs],
                      }),
                    )
                  }}
                >
                  Submit VRF winner proofs
                </Button>
                {!rootMatches ? <p className="text-sm text-destructive">Local roster root does not match the on-chain root; cannot submit.</p> : null}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Paste the same addresses as the on-chain snapshot; winners are derived here. Manual selection is not allowed.</p>
            )}
          </div>
        ) : null}
      </div>
    </Disclosure>
  )
}

function ClaimCard({
  lottery,
  lotteryId,
  me,
  decimals,
  symbol,
  busy,
  disputeOpen,
  onRun,
  write,
}: {
  lottery: LotteryView
  lotteryId: bigint
  me?: Address
  decimals: number
  symbol: string
  busy: boolean
  disputeOpen: boolean
  onRun: (send: () => Promise<`0x${string}`>) => Promise<void>
  write: Send
}) {
  const claimed = useReadContract({
    address: appConfig.lottery,
    abi: xlotteryAbi,
    functionName: "hasClaimed",
    args: [lotteryId, me ?? zeroAddress],
    query: { enabled: Boolean(me) },
  })
  const claimable = useReadContract({
    address: appConfig.lottery,
    abi: xlotteryAbi,
    functionName: "claimableAmount",
    args: [lotteryId, me ?? zeroAddress],
    query: { enabled: Boolean(me) },
  })
  const already = claimed.data === true
  const amount = typeof claimable.data === "bigint" ? claimable.data : 0n

  const claimText = already ? "Already claimed" : amount > 0n ? "Not claimed yet" : "This wallet is not on the winner list"
  return (
    <div className="claim-row">
      <div className="claim-state">
        <small className="label-row">
          Winner claim
          <InfoTip
            label="About winner claim"
            text={
              <>
                Each winner claims a fixed share of {formatToken(lottery.prizePerWinner, decimals, symbol)}.
                {lottery.remainder > 0n ? ` Rank 1 also claims the remainder ${formatToken(lottery.remainder, decimals, symbol)}.` : ""} The organizer cannot change amounts or claim for others.
              </>
            }
          />
        </small>
        <b>Claimable for this wallet: {me ? formatToken(amount, decimals, symbol) : "Connect a wallet first"}</b>
        <span className="sr-only">Claim status: {claimText}</span>
      </div>
      {disputeOpen ? <p className="help" style={{ color: "var(--danger)" }}>A dispute is still open; claims will fail.</p> : null}
      <Button size="lg" disabled={busy || !me || already || amount === 0n || disputeOpen} onClick={() => onRun(() => write({ address: appConfig.lottery, abi: xlotteryAbi, functionName: "claim", args: [lotteryId] }))}>
        Claim my share
      </Button>
    </div>
  )
}

function DisputeCard({
  lottery,
  lotteryId,
  me,
  bond,
  dispute,
  winnersSetAt,
  disputeWindow,
  now,
  decimals,
  symbol,
  busy,
  onRun,
  write,
}: {
  lottery: LotteryView
  lotteryId: bigint
  me?: Address
  bond: bigint
  dispute?: { raiser: Address; evidenceHash: Hex; bond: bigint; raisedAt: bigint; open: boolean }
  winnersSetAt: bigint
  disputeWindow: bigint
  now: number
  decimals: number
  symbol: string
  busy: boolean
  onRun: (send: () => Promise<`0x${string}`>) => Promise<void>
  write: Send
}) {
  const [evidence, setEvidence] = useState("")
  const listed = me ? lottery.winners.some((winner) => getAddress(winner) === me) : false
  const organizer = me ? getAddress(lottery.organizer) === me : false
  const windowOpen = winnersSetAt > 0n && now <= Number(winnersSetAt + disputeWindow)
  const canRaise = (lottery.status === 4 || lottery.status === 5) && windowOpen && !dispute?.open && !organizer

  return (
    <Disclosure title="Dispute" icon={<IconFlag />} state={dispute?.open ? "Dispute still open" : "None open"} defaultOpen={Boolean(dispute?.open)} order={3}>
      <p className="t-small">
        Raising a dispute locks {formatToken(bond, decimals, symbol)}. Each address may raise once; the organizer cannot dispute their own raffle. The window starts when winners are set and runs until{" "}
        {winnersSetAt > 0n ? formatWhen(winnersSetAt + disputeWindow) : "after winners are set"}.
      </p>
      <div className="form">
        {dispute?.open ? (
          <Alert>
            <AlertTitle>Dispute still open</AlertTitle>
            <AlertDescription>
              Raised by {shortAddress(dispute.raiser)} at {formatWhen(dispute.raisedAt)}.
              {dispute.evidenceHash === ZERO_ROOT ? " No evidence hash." : ` Evidence hash ${dispute.evidenceHash.slice(0, 10)}…`}
            </AlertDescription>
          </Alert>
        ) : (
          <p className="text-muted-foreground">No open dispute on chain.</p>
        )}
        {canRaise ? (
          <div className="space-y-2">
            <Label htmlFor="evidence">Evidence hash (optional, 64 hex chars)</Label>
            <Input
              id="evidence"
              className="font-mono text-xs"
              value={evidence}
              onChange={(event) => setEvidence(event.target.value.trim())}
              placeholder="0x plus 64 hex chars; leave empty for all zeros"
            />
            <Button
              disabled={busy || !listed}
              onClick={() => {
                const hash = evidence ? ((evidence.startsWith("0x") ? evidence : `0x${evidence}`) as Hex) : ZERO_ROOT
                if (evidence && !/^0x[0-9a-fA-F]{64}$/.test(hash)) return
                return onRun(() =>
                  write({
                    address: appConfig.lottery,
                    abi: xlotteryAbi,
                    functionName: "raiseDispute",
                    args: [lotteryId, hash],
                  }),
                )
              }}
            >
              Raise dispute
            </Button>
            {!listed ? <p className="text-muted-foreground">This wallet is not on the winner list. Other participants must use the proof-based path.</p> : null}
          </div>
        ) : (
          <p className="text-muted-foreground">
            {organizer
              ? "The organizer cannot raise a dispute on their own raffle."
              : lottery.status === 4 || lottery.status === 5
                ? "Outside the dispute window, or a dispute was already raised."
                : "Disputes can only be raised after winners are set."}
          </p>
        )}
      </div>
    </Disclosure>
  )
}

function CouncilCard({
  lottery,
  lotteryId,
  isCouncil,
  councilThreshold,
  resolutionDelay,
  nextProposalId,
  treasury,
  busy,
  decimals,
  symbol,
  onRun,
  write,
}: {
  lottery: LotteryView
  lotteryId: bigint
  me?: Address
  isCouncil: boolean
  councilThreshold?: bigint
  resolutionDelay?: bigint
  nextProposalId?: bigint
  treasury?: Address
  busy: boolean
  decimals: number
  symbol: string
  onRun: (send: () => Promise<`0x${string}`>) => Promise<void>
  write: Send
}) {
  const [target, setTarget] = useState("")
  const [amount, setAmount] = useState("")
  const total = nextProposalId !== undefined ? Number(nextProposalId) : 0
  const ids = Array.from({ length: Math.min(total, 8) }, (_, index) => total - 1 - index)
  const reads = useReadContracts({
    contracts: ids.map((id) => ({
      address: appConfig.lottery,
      abi: xlotteryAbi,
      functionName: "proposals" as const,
      args: [BigInt(id)] as const,
    })),
    query: { enabled: ids.length > 0 },
  })

  function parsedAmount() {
    try {
      return parseUnits(amount.trim() || "0", decimals)
    } catch {
      return undefined
    }
  }

  function propose(action: number, who: Address, value: bigint) {
    return onRun(() =>
      write({
        address: appConfig.lottery,
        abi: xlotteryAbi,
        functionName: "proposeResolution",
        args: [lotteryId, action, who, value],
      }),
    )
  }

  return (
    <Disclosure title="Council proposals" icon={<IconPeople />} state={`${total} proposals`} order={4}>
      <p className="t-small">
        Current wallet {isCouncil ? "is" : "is not"} a council member. Threshold {councilThreshold?.toString() ?? "—"}, resolution delay{" "}
        {resolutionDelay !== undefined ? formatDuration(resolutionDelay) : "—"}.
        {treasury ? ` Treasury ${shortAddress(treasury)}.` : ""}
      </p>
      <div className="form">
        {isCouncil ? (
          <div className="space-y-2">
            <Label htmlFor="council-target">Compensate target address</Label>
            <Input id="council-target" className="font-mono text-xs" value={target} onChange={(event) => setTarget(event.target.value.trim())} placeholder="0x..." />
            <Label htmlFor="council-amount">Amount ({symbol})</Label>
            <Input id="council-amount" className="font-mono tabular-nums" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0" />
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={busy || !isAddressLike(target) || !parsedAmount()}
                onClick={() => propose(0, getAddress(target), parsedAmount() ?? 0n)}
              >
                Propose compensate
              </Button>
              <Button
                variant="outline"
                disabled={busy || !parsedAmount()}
                onClick={() => propose(2, treasury && treasury !== zeroAddress ? treasury : zeroAddress, parsedAmount() ?? 0n)}
              >
                Propose slash to treasury
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => propose(1, zeroAddress, 0n)}>
                Propose dismiss dispute
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => propose(3, zeroAddress, 0n)}>
                Propose refund remaining stake
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  onRun(() =>
                    write({
                      address: appConfig.lottery,
                      abi: xlotteryAbi,
                      functionName: "proposeCancel",
                      args: [lotteryId],
                    }),
                  )
                }
              >
                Propose cancel
              </Button>
              {councilThreshold === 1n ? (
                <Button
                  variant="outline"
                  disabled={busy || !isAddressLike(target) || !parsedAmount()}
                  onClick={() =>
                    onRun(() =>
                      write({
                        address: appConfig.lottery,
                        abi: xlotteryAbi,
                        functionName: "compensateWinner",
                        args: [lotteryId, getAddress(target), parsedAmount() ?? 0n],
                      }),
                    )
                  }
                >
                  Direct compensate (single-member council)
                </Button>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">
              This raffle status is {lottery.status}. Compensate and slash only work while in dispute. Execute will fail before the timelock ends.
            </p>
          </div>
        ) : (
          <p className="text-muted-foreground">Connect a council wallet to confirm, execute, compensate, or slash.</p>
        )}
        <div className="space-y-2 border-t pt-3">
          {ids.length === 0 ? <p className="text-muted-foreground">No proposals yet.</p> : null}
          {ids.map((id, index) => {
            const row = reads.data?.[index]
            if (!row || row.status !== "success") return null
            const proposal = row.result as readonly [bigint, number, Address, bigint, bigint, bigint, boolean]
            const [proposalLotteryId, action, proposalTarget, proposalAmount, confirmations, eta, executed] = proposal
            const etaText = eta > 0n ? formatWhen(eta) : "Threshold not met yet"
            return (
              <div key={id} className="rounded-md border p-3">
                <p>
                  Proposal {id} · {PROPOSAL_LABELS[action] ?? `action ${action}`} · confirmations {confirmations.toString()}
                  {executed ? " · executed" : ""}
                </p>
                <p className="text-xs text-muted-foreground">
                  Raffle {proposalLotteryId.toString()} · target {shortAddress(proposalTarget)} · amount{" "}
                  {formatToken(proposalAmount, decimals, symbol)} · executable at {etaText}
                </p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || !isCouncil || executed}
                    onClick={() =>
                      onRun(() =>
                        write({
                          address: appConfig.lottery,
                          abi: xlotteryAbi,
                          functionName: "confirmProposal",
                          args: [BigInt(id)],
                        }),
                      )
                    }
                  >
                    Confirm
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || executed || eta === 0n}
                    onClick={() =>
                      onRun(() =>
                        write({
                          address: appConfig.lottery,
                          abi: xlotteryAbi,
                          functionName: "executeProposal",
                          args: [BigInt(id)],
                        }),
                      )
                    }
                  >
                    Execute when ready
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </Disclosure>
  )
}

function isAddressLike(value: string) {
  return /^0x[0-9a-fA-F]{40}$/.test(value)
}
