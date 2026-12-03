import { useEffect, useMemo, useState } from "react"
import { Link, useParams } from "react-router-dom"
import { formatUnits, getAddress, parseUnits, zeroAddress, type Address, type Hex } from "viem"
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
import { merkleRootAndProofs } from "@/lib/merkle.ts"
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
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "challengePeriod" },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "disputeWindow" },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "disputeBondAmount" },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "requireWinnerProofs" },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "paused" },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "owner" },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "vrfFulfillmentTimeout" },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "councilThreshold" },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "resolutionDelay" },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "drawnAt", args: [lotteryId ?? 0n] },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "lotteryRandomWord", args: [lotteryId ?? 0n] },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "drawRequestedAt", args: [lotteryId ?? 0n] },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "disputes", args: [lotteryId ?? 0n] },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "authorizedBackends", args: [address ?? zeroAddress] },
      { address: appConfig.lottery, abi: xlotteryAbi, functionName: "isCouncilMember", args: [address ?? zeroAddress] },
    ],
    query: { enabled: lotteryId !== null, refetchInterval: 12_000 },
  })

  function valueAt<T>(index: number) {
    const row = globals.data?.[index]
    return row?.status === "success" ? (row.result as T) : undefined
  }

  const challengePeriod = valueAt<bigint>(0)
  const disputeWindow = valueAt<bigint>(1)
  const bond = valueAt<bigint>(2)
  const proofsRequired = valueAt<boolean>(3)
  const paused = valueAt<boolean>(4)
  const owner = valueAt<Address>(5)
  const vrfTimeout = valueAt<bigint>(6)
  const councilThreshold = valueAt<bigint>(7)
  const resolutionDelay = valueAt<bigint>(8)
  const drawnAt = valueAt<bigint>(9)
  const randomWord = valueAt<bigint>(10)
  const requestedAt = valueAt<bigint>(11)
  const dispute = valueAt<{
    raiser: Address
    evidenceHash: Hex
    bond: bigint
    raisedAt: bigint
    statusBefore: number
    open: boolean
  }>(12)
  const isBackend = Boolean(address && valueAt<boolean>(13))
  const isCouncil = Boolean(address && valueAt<boolean>(14))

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
        ]
      : [],
    query: { enabled: Boolean(lottery && address), refetchInterval: 12_000 },
  })
  const symbol =
    tokenReads.data?.[0]?.status === "success" ? String(tokenReads.data[0].result) : appConfig.stakeSymbol
  const decimals =
    tokenReads.data?.[1]?.status === "success" ? Number(tokenReads.data[1].result) : appConfig.stakeDecimals
  const balance = tokenReads.data?.[2]?.status === "success" ? (tokenReads.data[2].result as bigint) : undefined
  const allowance = tokenReads.data?.[3]?.status === "success" ? (tokenReads.data[3].result as bigint) : undefined

  async function run(send: () => Promise<`0x${string}`>) {
    if (!client) {
      setError(new Error("The RPC client is not ready yet"))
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
    return <Missing message="Raffle id must be a number." />
  }
  if (lotteryRead.isPending || globals.isPending) {
    return <div className="h-48 animate-pulse rounded-xl bg-muted" />
  }
  if (lotteryRead.error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load this raffle</AlertTitle>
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
  const shownSymbol = sameToken ? symbol : symbol || "TOKEN"
  const shownDecimals = sameToken ? decimals : decimals
  const lockAt = Number(lottery.snapshotTime + (challengePeriod ?? 0n))
  const disputeOpensUntil = drawnAt && disputeWindow !== undefined ? Number(drawnAt + disputeWindow) : 0
  const refundAfter = disputeOpensUntil
  const explorer = basescanAddress(appConfig.lottery, appConfig.chainId)
  const link = postUrl(lottery.xPostId)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs text-muted-foreground">Raffle #{idText}</p>
          <h1 className="font-display text-3xl break-all">{lottery.xPostId}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={lottery.status} />
            {paused ? <span className="text-sm text-destructive">Contract paused</span> : null}
          </div>
        </div>
        <Button asChild variant="outline">
          <Link to="/">Back to list</Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>On-chain state</CardTitle>
          <CardDescription>Numbers come from the contract, not from the X API.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
          <Fact label="Organizer" value={shortAddress(lottery.organizer)} />
          <Fact label="Declared prize" value={formatToken(lottery.prizeValue, shownDecimals, shownSymbol)} />
          <Fact label="Currently locked" value={formatToken(lottery.stakeAmount, shownDecimals, shownSymbol)} />
          <Fact label="Winner count" value={String(lottery.winnerCount)} />
          <Fact
            label="Draw time"
            value={`${formatWhen(lottery.drawTime)} · ${remaining(Number(lottery.drawTime))}`}
          />
          <Fact label="Stake token" value={shortAddress(lottery.stakeToken)} />
          <Fact label="Challenge period" value={challengePeriod !== undefined ? formatDuration(challengePeriod) : "Loading"} />
          <Fact label="Dispute window" value={disputeWindow !== undefined ? formatDuration(disputeWindow) : "Loading"} />
          <Fact
            label="Merkle root"
            value={lottery.participantsRoot === ZERO_ROOT ? "Not set" : `${lottery.participantsRoot.slice(0, 10)}…`}
          />
          <Fact
            label="Random word"
            value={randomWord && randomWord > 0n ? `${randomWord.toString(16).slice(0, 12)}…` : "Not set"}
          />
        </CardContent>
      </Card>

      {link ? (
        <p className="text-sm">
          <a className="underline" href={link} target="_blank" rel="noreferrer">
            View this post on X
          </a>
          <span className="text-muted-foreground">. This only opens the page; it will not like, follow, or repost for you.</span>
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">
          The post ID is not numeric, so no X link is generated and it will not be queried.
        </p>
      )}
      {explorer ? (
        <p className="text-sm">
          <a className="underline" href={explorer} target="_blank" rel="noreferrer">
            View contract on Basescan
          </a>
        </p>
      ) : null}

      <XAccountPanel key={me ?? "signed-out"} address={me} />

      {organizer && lottery.status === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Approve and stake 100%</CardTitle>
            <CardDescription>
              First approve the contract to move {formatToken(lottery.prizeValue, shownDecimals, shownSymbol)}, then
              stake. Participants do not pay this amount.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>Balance: {balance !== undefined ? formatToken(balance, shownDecimals, shownSymbol) : "Shown after connecting a wallet"}</p>
            <p>Approved: {allowance !== undefined ? formatToken(allowance, shownDecimals, shownSymbol) : "—"}</p>
            <div className="flex flex-wrap gap-2">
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
                Mint 1000 test tokens
              </Button>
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
                {busy ? "Working…" : "Approve and lock full prize"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              The mint button calls the public mint on the test token. If this raffle uses a different token than Mock
              USDC, the transaction fails and the page will not treat it as success.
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
        proofsRequired={Boolean(proofsRequired)}
        canLock={lottery.status === 1 && lottery.participantsRoot !== ZERO_ROOT && now >= lockAt}
        lockHint={
          lottery.status === 1 && lottery.participantsRoot !== ZERO_ROOT && now < lockAt
            ? `Challenge period still open; lock after ${formatWhen(lockAt)}.`
            : undefined
        }
        canDraw={lottery.status === 2 && now >= Number(lottery.drawTime)}
        drawHint={lottery.status === 2 && now < Number(lottery.drawTime) ? `Draw time not reached: ${formatWhen(lottery.drawTime)}` : undefined}
        onRun={run}
        write={writeContractAsync}
      />

      {lottery.winners.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Winner addresses</CardTitle>
            <CardDescription>Written by an authorized backend. This page does not re-draw.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {lottery.winners.map((winner) => (
              <p key={winner} className={`font-mono ${me && getAddress(winner) === me ? "font-semibold" : ""}`}>
                {winner}
                {me && getAddress(winner) === me ? " · current wallet" : ""}
              </p>
            ))}
          </CardContent>
        </Card>
      ) : lottery.status === 4 ? (
        <Alert>
          <AlertTitle>Randomness is back; winners are not written yet</AlertTitle>
          <AlertDescription>
            An authorized backend must select addresses from the snapshot using the random word and submit them. This
            page will not pretend winners already exist.
          </AlertDescription>
        </Alert>
      ) : null}

      {organizer && lottery.status === 4 && lottery.winners.length > 0 ? (
        <PayoutCard
          lottery={lottery}
          lotteryId={lotteryId}
          decimals={shownDecimals}
          symbol={shownSymbol}
          busy={busy}
          onRun={run}
          write={writeContractAsync}
        />
      ) : null}

      <DisputeCard
        lottery={lottery}
        lotteryId={lotteryId}
        me={me}
        owner={owner}
        isCouncil={isCouncil}
        councilThreshold={councilThreshold}
        resolutionDelay={resolutionDelay}
        bond={bond}
        dispute={dispute}
        drawnAt={drawnAt}
        disputeWindow={disputeWindow}
        now={now}
        decimals={shownDecimals}
        symbol={shownSymbol}
        busy={busy}
        onRun={run}
        write={writeContractAsync}
      />

      {(organizer || (owner && me && getAddress(owner) === me)) &&
      (lottery.status <= 2 || lottery.status === 3) ? (
        <Card>
          <CardHeader>
            <CardTitle>Cancel and refund stake</CardTitle>
            <CardDescription>
              While created, staked, or snapshot-locked, the organizer or owner can cancel. While waiting for
              randomness, the on-chain timeout must elapse first
              {vrfTimeout !== undefined ? ` (${formatDuration(vrfTimeout)})` : ""}.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              variant="destructive"
              disabled={busy || (lottery.status === 3 && requestedAt !== undefined && vrfTimeout !== undefined && now < Number(requestedAt + vrfTimeout))}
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
      ) : null}

      {organizer && lottery.status === 5 ? (
        <Card>
          <CardHeader>
            <CardTitle>Refund remaining stake</CardTitle>
            <CardDescription>
              {disputeWindow && disputeWindow > 0n
                ? `The dispute window closes at ${formatWhen(refundAfter)}. Remaining tokens can be refunded to the organizer after that.`
                : "The dispute window is 0, so remaining stake can be refunded after prizes are marked paid."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button
              disabled={busy || (disputeWindow !== undefined && disputeWindow > 0n && now <= refundAfter)}
              onClick={() =>
                run(() =>
                  writeContractAsync({
                    address: appConfig.lottery,
                    abi: xlotteryAbi,
                    functionName: "refundStake",
                    args: [lotteryId],
                  }),
                )
              }
            >
              Refund remaining stake
            </Button>
          </CardContent>
        </Card>
      ) : null}

      <TxNotice hash={hash} error={error} pending={busy} />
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

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="break-all">{value}</p>
    </div>
  )
}

function XAccountPanel({ address }: { address?: Address }) {
  const [profile, setProfile] = useState(() => readDemoProfile(address))

  function update(next: typeof profile) {
    setProfile(next)
    if (address) writeDemoProfile(address, next)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sign in with X</CardTitle>
        <CardDescription>
          Entry is closed. This will not call api.x.com or api.twitter.com, and it will not show as verified.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Button type="button" disabled>
          Sign in with X
        </Button>
        <p className="text-sm text-muted-foreground">
          Eligibility checkboxes are stored only in this browser for local demos. They are not a binding proof and
          cannot be used to build a production snapshot.
        </p>
        <div className="space-y-2">
          <Label htmlFor="handle">Demo X username</Label>
          <Input
            id="handle"
            value={profile.handle}
            placeholder="Optional"
            disabled={!address}
            onChange={(event) => update({ ...profile, handle: event.target.value })}
          />
        </div>
        <ul className="space-y-2 text-sm">
          {CHECKS.map((item) => (
            <li key={item.key}>
              <label className="flex items-center gap-2">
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
                  <span className="text-muted-foreground"> · unverified</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        {!address ? <p className="text-sm text-muted-foreground">Connect a wallet to store these demo checks locally.</p> : null}
      </CardContent>
    </Card>
  )
}

function RosterCard({
  lottery,
  lotteryId,
  busy,
  isBackend,
  proofsRequired,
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
  proofsRequired: boolean
  canLock: boolean
  lockHint?: string
  canDraw: boolean
  drawHint?: string
  onRun: (send: () => Promise<`0x${string}`>) => Promise<void>
  write: ReturnType<typeof useWriteContract>["writeContractAsync"]
}) {
  const { address } = useAccount()
  const [text, setText] = useState(() => readRoster(appConfig.chainId, lotteryId.toString()).join("\n"))
  const [picked, setPicked] = useState<string[]>([])
  const [formError, setFormError] = useState<string>()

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

  return (
    <Card>
      <CardHeader>
        <CardTitle>Snapshot, draw, and winners</CardTitle>
        <CardDescription>
          The roster lives only in this browser. Submitting the Merkle root and winners must be signed by an authorized
          backend. The current wallet {isBackend ? "is" : "is not"} an authorized backend.
          {proofsRequired ? " This deployment requires a Merkle proof for every winner." : ""}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Label htmlFor="roster">Local demo roster, one address per line</Label>
        <Textarea
          id="roster"
          rows={5}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="0x..."
        />
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={!address}
            onClick={() => {
              if (!address) return
              const next = [...accounts, getAddress(address)]
              const unique = [...new Set(next)]
              setText(unique.join("\n"))
              writeRoster(appConfig.chainId, lotteryId.toString(), unique)
            }}
          >
            Add current address
          </Button>
          <Button type="button" variant="outline" onClick={save}>
            Save in this browser
          </Button>
        </div>
        {formError ? <p className="text-sm text-destructive">{formError}</p> : null}
        <p className="text-xs text-muted-foreground break-all">
          Local root: {tree ? tree.root : "Roster empty or addresses invalid"}
        </p>
        {lottery.status === 1 ? (
          <Button
            disabled={busy || !isBackend || !tree}
            onClick={() => {
              if (!tree) return
              return onRun(() =>
                write({
                  address: appConfig.lottery,
                  abi: xlotteryAbi,
                  functionName: "submitParticipantsRoot",
                  args: [lotteryId, tree.root],
                }),
              )
            }}
          >
            Submit participants root
          </Button>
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
        {lottery.status === 3 ? (
          <p className="text-sm text-muted-foreground">
            Randomness request sent. Winners cannot be submitted until it is fulfilled.
          </p>
        ) : null}
        {lottery.status === 4 && lottery.winners.length === 0 && tree ? (
          <div className="space-y-2">
            <p className="text-sm">Select {String(lottery.winnerCount)} winner address(es) from the local roster.</p>
            {tree.accounts.map((account) => (
              <label key={account} className="flex items-center gap-2 text-sm font-mono">
                <input
                  type="checkbox"
                  checked={picked.includes(account)}
                  onChange={(event) =>
                    setPicked((current) =>
                      event.target.checked
                        ? [...current, account]
                        : current.filter((item) => item !== account),
                    )
                  }
                />
                {account}
              </label>
            ))}
            <Button
              disabled={busy || !isBackend || picked.length !== Number(lottery.winnerCount)}
              onClick={() => {
                if (!tree) return
                const winners = picked.map((item) => getAddress(item))
                const proofs = winners.map((winner) => {
                  const index = tree.accounts.findIndex((item) => item === winner)
                  return tree.proofs[index]
                })
                return onRun(() =>
                  proofsRequired
                    ? write({
                        address: appConfig.lottery,
                        abi: xlotteryAbi,
                        functionName: "setWinnersWithProofs",
                        args: [lotteryId, winners, proofs],
                      })
                    : write({
                        address: appConfig.lottery,
                        abi: xlotteryAbi,
                        functionName: "setWinners",
                        args: [lotteryId, winners],
                      }),
                )
              }}
            >
              {proofsRequired ? "Submit winners with proofs" : "Submit winners"}
            </Button>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

function PayoutCard({
  lottery,
  lotteryId,
  decimals,
  symbol,
  busy,
  onRun,
  write,
}: {
  lottery: LotteryView
  lotteryId: bigint
  decimals: number
  symbol: string
  busy: boolean
  onRun: (send: () => Promise<`0x${string}`>) => Promise<void>
  write: ReturnType<typeof useWriteContract>["writeContractAsync"]
}) {
  const share =
    lottery.winners.length > 0 ? lottery.stakeAmount / BigInt(lottery.winners.length) : 0n
  const [amounts, setAmounts] = useState<Record<string, string>>({})

  return (
    <Card>
      <CardHeader>
        <CardTitle>Pay prizes and mark complete</CardTitle>
        <CardDescription>
          “Transfer from stake” moves test tokens to a winner. “Mark paid” only updates status and does not transfer.
          For off-chain payouts, confirm delivery before marking.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {lottery.winners.map((winner) => (
          <div key={winner} className="grid gap-2 sm:grid-cols-[1fr_8rem_auto] sm:items-center">
            <p className="font-mono text-xs break-all">{winner}</p>
            <Input
              value={amounts[winner] ?? formatPlain(share, decimals)}
              onChange={(event) => setAmounts((current) => ({ ...current, [winner]: event.target.value }))}
            />
            <Button
              disabled={busy}
              onClick={() => {
                const raw = amounts[winner] ?? formatPlain(share, decimals)
                const parsed = parseAmount(raw, decimals)
                if (parsed === undefined) return
                return onRun(() =>
                  write({
                    address: appConfig.lottery,
                    abi: xlotteryAbi,
                    functionName: "distributeCryptoPrize",
                    args: [lotteryId, winner, parsed],
                  }),
                )
              }}
            >
              Transfer from stake
            </Button>
          </div>
        ))}
        <p className="text-xs text-muted-foreground">
          Defaults to an equal split of remaining stake in {symbol}. Any remainder stays in the contract.
        </p>
        <Button
          variant="outline"
          disabled={busy}
          onClick={() =>
            onRun(() =>
              write({
                address: appConfig.lottery,
                abi: xlotteryAbi,
                functionName: "markPrizesDistributed",
                args: [lotteryId],
              }),
            )
          }
        >
          Mark prizes paid
        </Button>
      </CardContent>
    </Card>
  )
}

function DisputeCard({
  lottery,
  lotteryId,
  me,
  owner,
  isCouncil,
  councilThreshold,
  resolutionDelay,
  bond,
  dispute,
  drawnAt,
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
  owner?: Address
  isCouncil: boolean
  councilThreshold?: bigint
  resolutionDelay?: bigint
  bond?: bigint
  dispute?: { raiser: Address; evidenceHash: Hex; bond: bigint; raisedAt: bigint; open: boolean }
  drawnAt?: bigint
  disputeWindow?: bigint
  now: number
  decimals: number
  symbol: string
  busy: boolean
  onRun: (send: () => Promise<`0x${string}`>) => Promise<void>
  write: ReturnType<typeof useWriteContract>["writeContractAsync"]
}) {
  const [evidence, setEvidence] = useState("")
  const listed = me ? lottery.winners.some((winner) => getAddress(winner) === me) : false
  const interested =
    Boolean(me) &&
    (listed ||
      getAddress(lottery.organizer) === me ||
      (owner ? getAddress(owner) === me : false) ||
      isCouncil)
  const windowOpen =
    disputeWindow !== undefined &&
    drawnAt !== undefined &&
    drawnAt > 0n &&
    (disputeWindow === 0n || now <= Number(drawnAt + disputeWindow))
  const canRaise = (lottery.status === 4 || lottery.status === 5) && windowOpen && !dispute?.open
  const bondFree = (bond ?? 0n) === 0n
  const allowed = canRaise && (bondFree ? interested : true)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Dispute</CardTitle>
        <CardDescription>
          {bondFree
            ? "Bond is currently 0. Only the organizer, owner, council, or listed winners can raise a dispute."
            : `Raising a dispute locks ${formatToken(bond ?? 0n, decimals, symbol)} as a bond.`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {dispute?.open ? (
          <Alert>
            <AlertTitle>Dispute is open</AlertTitle>
            <AlertDescription>
              Raised by {shortAddress(dispute.raiser)} at {formatWhen(dispute.raisedAt)}.
              {dispute.evidenceHash === ZERO_ROOT
                ? " No evidence hash."
                : ` Evidence hash ${dispute.evidenceHash.slice(0, 10)}…`}
            </AlertDescription>
          </Alert>
        ) : (
          <p className="text-muted-foreground">No open dispute on-chain.</p>
        )}
        {canRaise ? (
          <div className="space-y-2">
            <Label htmlFor="evidence">Evidence hash (optional, 64 hex chars)</Label>
            <Input
              id="evidence"
              value={evidence}
              onChange={(event) => setEvidence(event.target.value.trim())}
              placeholder="0x plus 64 hex chars; leave blank for all zeros"
            />
            <Button
              disabled={busy || !allowed}
              onClick={() => {
                const hash = evidence
                  ? ((evidence.startsWith("0x") ? evidence : `0x${evidence}`) as Hex)
                  : ZERO_ROOT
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
            {!allowed ? <p className="text-muted-foreground">This wallet is not eligible to raise a dispute.</p> : null}
          </div>
        ) : (
          <p className="text-muted-foreground">
            {lottery.status === 4 || lottery.status === 5
              ? "Outside the dispute window, or a dispute is already open."
              : "Disputes can only be raised after the raffle is drawn or marked paid."}
          </p>
        )}
        {dispute?.open && isCouncil && councilThreshold === 1n ? (
          <div className="space-y-2 border-t pt-3">
            <p>
              This wallet is on a single-member council and can propose a resolution directly.
              {resolutionDelay && resolutionDelay > 0n
                ? ` There is still an on-chain delay of ${formatDuration(resolutionDelay)}; execution may be required after proposing.`
                : " With delay 0, proposals execute immediately."}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  onRun(() =>
                    write({
                      address: appConfig.lottery,
                      abi: xlotteryAbi,
                      functionName: "proposeResolution",
                      args: [lotteryId, 1, zeroAddress, 0n],
                    }),
                  )
                }
              >
                Reject dispute
              </Button>
              <Button
                variant="outline"
                disabled={busy}
                onClick={() =>
                  onRun(() =>
                    write({
                      address: appConfig.lottery,
                      abi: xlotteryAbi,
                      functionName: "proposeResolution",
                      args: [lotteryId, 3, zeroAddress, 0n],
                    }),
                  )
                }
              >
                Refund remaining stake to organizer
              </Button>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

function formatPlain(amount: bigint, decimals: number) {
  return formatUnits(amount, decimals)
}

function parseAmount(text: string, decimals: number) {
  try {
    return parseUnits(text.trim(), decimals)
  } catch {
    return undefined
  }
}
