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
  { key: "repost", label: "转发了活动帖" },
  { key: "like", label: "点赞了活动帖" },
  { key: "reply", label: "回复了活动帖" },
  { key: "follow", label: "关注了举办方" },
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
      setError(new Error("读节点还没准备好"))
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
    return <Missing message="活动编号不是数字。" />
  }
  if (lotteryRead.isPending || globals.isPending) {
    return <div className="h-48 animate-pulse rounded-xl bg-muted" />
  }
  if (lotteryRead.error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>读不到这场活动</AlertTitle>
        <AlertDescription>
          {explainError(lotteryRead.error)}
          <Button className="mt-3" variant="outline" onClick={() => lotteryRead.refetch()}>
            重试
          </Button>
        </AlertDescription>
      </Alert>
    )
  }
  if (!exists || !lottery) return <Missing message={`第 ${idText} 场还不存在。`} />

  const me = address ? getAddress(address) : undefined
  const organizer = me && getAddress(lottery.organizer) === me
  const sameToken = getAddress(lottery.stakeToken) === getAddress(appConfig.stakeToken)
  const shownSymbol = sameToken ? symbol : symbol || "代币"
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

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs text-muted-foreground">第 {idText} 场</p>
          <h1 className="font-display text-3xl break-all">{lottery.xPostId}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <StatusBadge status={lottery.status} />
            {lottery.status === 0 ? <span className="text-sm text-muted-foreground">尚未质押</span> : null}
            {paused ? <span className="text-sm text-destructive">合约已暂停</span> : null}
          </div>
        </div>
        <Button asChild variant="outline">
          <Link to="/">返回列表</Link>
        </Button>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>链上状态</CardTitle>
          <CardDescription>数字来自合约，不是 X 的接口。</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
          <Fact label="举办方" value={shortAddress(lottery.organizer)} />
          <Fact label="宣称奖金" value={formatToken(lottery.prizeValue, shownDecimals, shownSymbol)} />
          <Fact label="当前锁定" value={formatToken(lottery.stakeAmount, shownDecimals, shownSymbol)} />
          <Fact label="中奖人数" value={String(lottery.winnerCount)} />
          <Fact label="开奖时间" value={`${formatWhen(lottery.drawTime)} · ${remaining(Number(lottery.drawTime)).replace("已到时间", "已到点")}`} />
          <Fact label="质押代币" value={shortAddress(lottery.stakeToken)} />
          <Fact label="挑战期（创建时锁定）" value={formatDuration(lottery.challengePeriod)} />
          <Fact label="争议窗口（创建时锁定）" value={formatDuration(lottery.disputeWindow)} />
          <Fact label="领取期（创建时锁定）" value={formatDuration(lottery.claimPeriod)} />
          <Fact label="参与人数" value={lottery.participantCount > 0n ? String(lottery.participantCount) : "还没有"} />
          <Fact
            label="每人份额"
            value={
              lottery.prizePerWinner > 0n
                ? `${formatToken(lottery.prizePerWinner, shownDecimals, shownSymbol)}${lottery.remainder > 0n ? `，余数 ${formatToken(lottery.remainder, shownDecimals, shownSymbol)} 归第一名` : ""}`
                : "中奖名单确定后计算"
            }
          />
          <Fact
            label="Merkle 根"
            value={lottery.participantsRoot === ZERO_ROOT ? "还没有" : `${lottery.participantsRoot.slice(0, 10)}…`}
          />
          <Fact
            label="随机数"
            value={randomWord && randomWord > 0n ? `${randomWord.toString(16).slice(0, 12)}…` : "还没有"}
          />
        </CardContent>
      </Card>

      {link ? (
        <p className="text-sm">
          <a className="underline" href={link} target="_blank" rel="noreferrer">
            在 X 上查看这条帖子
          </a>
          <span className="text-muted-foreground">。这只打开网页，不会代你点赞、关注或转发。</span>
        </p>
      ) : (
        <p className="text-sm text-muted-foreground">帖子 ID 不是纯数字，所以这里不生成 X 链接，也不会去查询它。</p>
      )}
      {explorer ? (
        <p className="text-sm">
          <a className="underline" href={explorer} target="_blank" rel="noreferrer">
            在 Basescan 查看合约
          </a>
        </p>
      ) : null}

      <XAccountPanel key={me ?? "signed-out"} address={me} />

      {organizer && lottery.status === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>批准并质押 100%</CardTitle>
            <CardDescription>
              需要先批准合约划走 {formatToken(lottery.prizeValue, shownDecimals, shownSymbol)}，然后质押。参与者不支付这笔钱。
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p>余额：{balance !== undefined ? formatToken(balance, shownDecimals, shownSymbol) : "连接钱包后显示"}</p>
            <p>已批准：{allowance !== undefined ? formatToken(allowance, shownDecimals, shownSymbol) : "—"}</p>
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
                  铸造测试币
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
                {busy ? "处理中…" : "批准并锁入全部奖金"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              「铸造测试币」只在测试网、且代币实现了 isMockToken() 时出现。主网和普通 ERC-20 不会显示这个按钮。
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
            ? "有人挑战了这份快照，锁定会一直暂停，直到理事会处理。"
            : lottery.status === 1 && rootSet && now < lockAt
              ? `挑战期未结束，${formatWhen(lockAt)} 之后才能锁定。`
              : undefined
        }
        canDraw={lottery.status === 2 && now >= Number(lottery.drawTime)}
        drawHint={lottery.status === 2 && now < Number(lottery.drawTime) ? `开奖时间未到：${formatWhen(lottery.drawTime)}` : undefined}
        onRun={run}
        write={writeContractAsync}
      />

      {lottery.winners.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>中奖地址</CardTitle>
            <CardDescription>名次由链上随机数和参与人数决定。页面只展示合约里已经接受的地址。</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {lottery.winners.map((winner) => (
              <p key={winner} className={`font-mono ${me && getAddress(winner) === me ? "font-semibold" : ""}`}>
                {winner}
                {me && getAddress(winner) === me ? " · 这是当前钱包" : ""}
              </p>
            ))}
          </CardContent>
        </Card>
      ) : lottery.status === 4 ? (
        <Alert>
          <AlertTitle>随机数已经回来，中奖地址还没写上</AlertTitle>
          <AlertDescription>任何人都可以根据本机名单和链上随机数提交证明。名单必须和已提交的 Merkle 根一致，页面不会改名次。</AlertDescription>
        </Alert>
      ) : null}

      {lottery.winners.length > 0 && (lottery.status === 4 || lottery.status === 5) ? (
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
        <Card>
          <CardHeader>
            <CardTitle>取消并退回质押</CardTitle>
            <CardDescription>
              未质押可以取消。已质押且还没有快照、报名未结束时可以取消。随机数超时
              {vrfTimeout !== undefined ? `（${formatDuration(vrfTimeout)}）` : ""}
              之后可以取消等待中的开奖。快照提交之后，举办方不能单方面取消。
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
              取消这场活动
            </Button>
          </CardContent>
        </Card>
      ) : rootSet && (lottery.status === 1 || lottery.status === 2 || lottery.status === 3) ? (
        <Alert>
          <AlertTitle>快照提交后不能单方面取消</AlertTitle>
          <AlertDescription>
            {lottery.status === 3
              ? "随机数还没超时。超时后举办方或所有者可以取消；在那之前只有理事会提案可以取消。"
              : "举办方和所有者都不能在快照锁定前后单方面取消。理事会可以提案取消。"}
          </AlertDescription>
        </Alert>
      ) : null}

      {organizer && lottery.winners.length > 0 && (lottery.status === 4 || lottery.status === 5) ? (
        <Card>
          <CardHeader>
            <CardTitle>退回未领取的质押</CardTitle>
            <CardDescription>
              中奖者自己领取固定份额。争议窗口到 {disputeUntil ? formatWhen(disputeUntil) : "—"}，领取期到{" "}
              {claimUntil ? formatWhen(claimUntil) : "—"}。两个时间都过了，并且没有未结束的争议，举办方才能取回还没被领走的部分。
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
              标记奖金发放流程已结束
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
              退回未领取质押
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

      <TxNotice hash={hash} error={error} pending={busy} />
    </div>
  )
}

function Missing({ message }: { message: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>没有这场活动</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p>{message}</p>
        <Button asChild variant="outline">
          <Link to="/">回到列表</Link>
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
        <CardTitle>用 X 登录</CardTitle>
        <CardDescription>入口关闭。不会调用 api.x.com 或 api.twitter.com，也不会显示成验证成功。</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Button type="button" disabled>
          用 X 登录
        </Button>
        <p className="text-sm text-muted-foreground">
          资格展示只保存在这台浏览器里，供本地演示。它不是绑定证明，也不能拿去生成正式快照。
        </p>
        <div className="space-y-2">
          <Label htmlFor="handle">演示用的 X 用户名</Label>
          <Input
            id="handle"
            value={profile.handle}
            placeholder="不填写也可以"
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
                  <span className="text-muted-foreground"> · 未核验</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        {!address ? <p className="text-sm text-muted-foreground">连接钱包后，这些演示勾选会记在本机。</p> : null}
      </CardContent>
    </Card>
  )
}


type Send = ReturnType<typeof useWriteContract>["writeContractAsync"]

const PROPOSAL_LABELS = [
  "补偿中奖者",
  "驳回争议",
  "罚没到金库",
  "退回剩余质押",
  "取消活动",
  "接受快照挑战",
  "驳回快照挑战",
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
      setFormError(caught instanceof Error ? caught.message : "名单没有保存")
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
    <Card>
      <CardHeader>
        <CardTitle>快照、开奖和中奖证明</CardTitle>
        <CardDescription>
          名单只存在这台浏览器，叶子是 (序号, 地址) 的双重哈希。提交快照根必须由已授权后端签名。当前钱包
          {isBackend ? "是" : "不是"}已授权后端。中奖名次由随机数决定，任何人都可以提交对应证明。
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Label htmlFor="roster">本机演示名单，一行一个地址</Label>
        <Textarea id="roster" rows={5} value={text} onChange={(event) => setText(event.target.value)} placeholder="0x..." />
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
            把当前地址加入名单
          </Button>
          <Button type="button" variant="outline" onClick={save}>
            保存到这台浏览器
          </Button>
        </div>
        {formError ? <p className="text-sm text-destructive">{formError}</p> : null}
        <p className="text-xs text-muted-foreground break-all">
          本机算出的根：{tree ? tree.root : "名单为空或地址有误"}
          {lottery.participantCount > 0n ? ` · 链上人数 ${lottery.participantCount.toString()}` : ""}
        </p>
        {lottery.status === 1 && !registrationClosed ? (
          <p className="text-sm text-muted-foreground">报名还没结束，{formatWhen(lottery.drawTime)} 之后才能提交快照。</p>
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
            提交参与者快照根
          </Button>
        ) : null}
        {challengeOpen && me && getAddress(lottery.organizer) !== me ? (
          <div className="space-y-2 border-t pt-3">
            <Label htmlFor="challenge">挑战快照的原因哈希</Label>
            <Input id="challenge" value={reason} onChange={(event) => setReason(event.target.value.trim())} />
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
              质押保证金并挑战这份快照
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
            锁定快照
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
            请求 Chainlink 随机数
          </Button>
        ) : null}
        {lottery.status === 3 ? <p className="text-sm text-muted-foreground">随机数请求已发出。回写之前不能提交中奖证明。</p> : null}
        {lottery.status === 4 && lottery.winners.length === 0 ? (
          <div className="space-y-2">
            {derived ? (
              <>
                <p className="text-sm">链上算出的中奖地址，顺序不能改：</p>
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
                  提交 VRF 中奖证明
                </Button>
                {!rootMatches ? <p className="text-sm text-destructive">本机名单的根和链上根不一致，不能提交。</p> : null}
              </>
            ) : (
              <p className="text-sm text-muted-foreground">把和链上快照相同的地址贴进名单后，这里会算出中奖地址。不能手动勾选。</p>
            )}
          </div>
        ) : null}
      </CardContent>
    </Card>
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

  return (
    <Card>
      <CardHeader>
        <CardTitle>中奖者领取</CardTitle>
        <CardDescription>
          每人领取固定份额 {formatToken(lottery.prizePerWinner, decimals, symbol)}。
          {lottery.remainder > 0n ? ` 第一名额外领取余数 ${formatToken(lottery.remainder, decimals, symbol)}。` : ""}
          举办方不能改金额，也不能代领。
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        <p>当前钱包可领：{me ? formatToken(amount, decimals, symbol) : "先连接钱包"}</p>
        <p>领取状态：{already ? "已经领取" : amount > 0n ? "还没领取" : "当前钱包不在中奖名单里"}</p>
        {disputeOpen ? <p className="text-destructive">争议还开着，领取会失败。</p> : null}
        <Button
          disabled={busy || !me || already || amount === 0n || disputeOpen}
          onClick={() =>
            onRun(() =>
              write({
                address: appConfig.lottery,
                abi: xlotteryAbi,
                functionName: "claim",
                args: [lotteryId],
              }),
            )
          }
        >
          领取我的份额
        </Button>
      </CardContent>
    </Card>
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
    <Card>
      <CardHeader>
        <CardTitle>争议</CardTitle>
        <CardDescription>
          提出争议需要锁定 {formatToken(bond, decimals, symbol)}。每个地址只能提出一次，举办方不能给自己提出争议。窗口从中奖名单确定时开始，到{" "}
          {winnersSetAt > 0n ? formatWhen(winnersSetAt + disputeWindow) : "名单确定后"}。
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {dispute?.open ? (
          <Alert>
            <AlertTitle>争议还开着</AlertTitle>
            <AlertDescription>
              提出人 {shortAddress(dispute.raiser)}，时间 {formatWhen(dispute.raisedAt)}。
              {dispute.evidenceHash === ZERO_ROOT ? " 没有证据哈希。" : ` 证据哈希 ${dispute.evidenceHash.slice(0, 10)}…`}
            </AlertDescription>
          </Alert>
        ) : (
          <p className="text-muted-foreground">链上没有未结束的争议。</p>
        )}
        {canRaise ? (
          <div className="space-y-2">
            <Label htmlFor="evidence">证据哈希（可选，64 位十六进制）</Label>
            <Input
              id="evidence"
              value={evidence}
              onChange={(event) => setEvidence(event.target.value.trim())}
              placeholder="0x 加 64 位，留空则写成全 0"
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
              提出争议
            </Button>
            {!listed ? <p className="text-muted-foreground">当前钱包不在中奖名单里。其他参与者要用带证明的接口提出。</p> : null}
          </div>
        ) : (
          <p className="text-muted-foreground">
            {organizer
              ? "举办方不能给自己这场活动提出争议。"
              : lottery.status === 4 || lottery.status === 5
                ? "现在不在可争议的时间里，或争议已经提出。"
                : "中奖名单确定之后才能提出争议。"}
          </p>
        )}
      </CardContent>
    </Card>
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
    <Card>
      <CardHeader>
        <CardTitle>理事会提案</CardTitle>
        <CardDescription>
          当前钱包{isCouncil ? "是" : "不是"}理事会成员。阈值 {councilThreshold?.toString() ?? "—"}，本场时间锁{" "}
          {resolutionDelay !== undefined ? formatDuration(resolutionDelay) : "—"}。
          {treasury ? ` 金库 ${shortAddress(treasury)}。` : ""}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {isCouncil ? (
          <div className="space-y-2">
            <Label htmlFor="council-target">补偿对象地址</Label>
            <Input id="council-target" value={target} onChange={(event) => setTarget(event.target.value.trim())} placeholder="0x..." />
            <Label htmlFor="council-amount">金额（{symbol}）</Label>
            <Input id="council-amount" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder="0" />
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                disabled={busy || !isAddressLike(target) || !parsedAmount()}
                onClick={() => propose(0, getAddress(target), parsedAmount() ?? 0n)}
              >
                提议补偿
              </Button>
              <Button
                variant="outline"
                disabled={busy || !parsedAmount()}
                onClick={() => propose(2, treasury && treasury !== zeroAddress ? treasury : zeroAddress, parsedAmount() ?? 0n)}
              >
                提议罚没到金库
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => propose(1, zeroAddress, 0n)}>
                提议驳回争议
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => propose(3, zeroAddress, 0n)}>
                提议退回剩余质押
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
                提议取消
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
                  单人理事会直接补偿
                </Button>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">
              这场活动状态是 {lottery.status}。补偿和罚没只在争议中有效。时间锁到期前，执行按钮会失败。
            </p>
          </div>
        ) : (
          <p className="text-muted-foreground">连接理事会钱包后可以确认、执行、补偿或罚没。</p>
        )}
        <div className="space-y-2 border-t pt-3">
          {ids.length === 0 ? <p className="text-muted-foreground">还没有提案。</p> : null}
          {ids.map((id, index) => {
            const row = reads.data?.[index]
            if (!row || row.status !== "success") return null
            const proposal = row.result as readonly [bigint, number, Address, bigint, bigint, bigint, boolean]
            const [proposalLotteryId, action, proposalTarget, proposalAmount, confirmations, eta, executed] = proposal
            const etaText = eta > 0n ? formatWhen(eta) : "还没达到阈值"
            return (
              <div key={id} className="rounded-md border p-3">
                <p>
                  提案 {id} · {PROPOSAL_LABELS[action] ?? `动作 ${action}`} · 确认 {confirmations.toString()}
                  {executed ? " · 已执行" : ""}
                </p>
                <p className="text-xs text-muted-foreground">
                  活动 {proposalLotteryId.toString()} · 对象 {shortAddress(proposalTarget)} · 金额{" "}
                  {formatToken(proposalAmount, decimals, symbol)} · 可执行时间 {etaText}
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
                    确认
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
                    到点执行
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

function isAddressLike(value: string) {
  return /^0x[0-9a-fA-F]{40}$/.test(value)
}
