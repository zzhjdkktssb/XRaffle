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
  const lockAt = Number(lottery.snapshotTime + (challengePeriod ?? 0n))
  const disputeOpensUntil = drawnAt && disputeWindow !== undefined ? Number(drawnAt + disputeWindow) : 0
  const refundAfter = disputeOpensUntil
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
          <Fact label="挑战期" value={challengePeriod !== undefined ? formatDuration(challengePeriod) : "读取中"} />
          <Fact label="争议窗口" value={disputeWindow !== undefined ? formatDuration(disputeWindow) : "读取中"} />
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
                领取 1000 测试币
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
                {busy ? "处理中…" : "批准并锁入全部奖金"}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              领取按钮调用测试币的公开 mint。如果这场用的不是那枚 Mock USDC，交易会失败，页面不会把它记成成功。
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
            <CardDescription>名单由已授权后端写入。页面不重新抽签。</CardDescription>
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
          <AlertDescription>需要已授权后端根据随机数从快照里选出地址并提交。这个页面不会假装已经开出中奖者。</AlertDescription>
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
            <CardTitle>取消并退回质押</CardTitle>
            <CardDescription>
              已创建、已质押、快照锁定时，举办方或所有者可以取消。等待随机数时，要先超过链上超时
              {vrfTimeout !== undefined ? `（${formatDuration(vrfTimeout)}）` : ""}。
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
              取消这场活动
            </Button>
          </CardContent>
        </Card>
      ) : null}

      {organizer && lottery.status === 5 ? (
        <Card>
          <CardHeader>
            <CardTitle>退回剩余质押</CardTitle>
            <CardDescription>
              {disputeWindow && disputeWindow > 0n
                ? `争议窗口在 ${formatWhen(refundAfter)} 关闭。之后才能把剩余代币退给举办方。`
                : "当前争议窗口为 0，标记发放后可以退回剩余质押。"}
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
              退回剩余质押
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

  return (
    <Card>
      <CardHeader>
        <CardTitle>快照、开奖和中奖名单</CardTitle>
        <CardDescription>
          名单只存在这台浏览器。提交 Merkle 根和中奖地址必须由已授权后端签名。当前钱包
          {isBackend ? "是" : "不是"}已授权后端。
          {proofsRequired ? " 这份部署要求每个中奖地址都带 Merkle 证明。" : ""}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <Label htmlFor="roster">本机演示名单，一行一个地址</Label>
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
            把当前地址加入名单
          </Button>
          <Button type="button" variant="outline" onClick={save}>
            保存到这台浏览器
          </Button>
        </div>
        {formError ? <p className="text-sm text-destructive">{formError}</p> : null}
        <p className="text-xs text-muted-foreground break-all">
          本机算出的根：{tree ? tree.root : "名单为空或地址有误"}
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
            提交参与者快照根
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
        {lottery.status === 3 ? (
          <p className="text-sm text-muted-foreground">随机数请求已发出。回写之前，中奖名单不能提交。</p>
        ) : null}
        {lottery.status === 4 && lottery.winners.length === 0 && tree ? (
          <div className="space-y-2">
            <p className="text-sm">从本机名单里勾选 {String(lottery.winnerCount)} 个中奖地址。</p>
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
              {proofsRequired ? "带证明提交中奖者" : "提交中奖者"}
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
        <CardTitle>发放奖金和标记完成</CardTitle>
        <CardDescription>
          「从质押转出」会把测试币转给中奖地址。「标记已发放」只改状态，不转账。链下发奖时，确认发出后再标记。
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
              从质押转出
            </Button>
          </div>
        ))}
        <p className="text-xs text-muted-foreground">
          默认按剩余质押均分，单位是 {symbol}。余数会留在合约里。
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
          标记奖金已发放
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
        <CardTitle>争议</CardTitle>
        <CardDescription>
          {bondFree
            ? "当前保证金是 0。只有举办方、所有者、理事会或已列出的中奖者可以提出争议。"
            : `提出争议需要锁定 ${formatToken(bond ?? 0n, decimals, symbol)} 作为保证金。`}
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
              提出争议
            </Button>
            {!allowed ? <p className="text-muted-foreground">当前钱包不在可以提出争议的范围内。</p> : null}
          </div>
        ) : (
          <p className="text-muted-foreground">
            {lottery.status === 4 || lottery.status === 5
              ? "现在不在可争议的时间里，或争议已经提出。"
              : "只有已开奖或已标记发放之后才能提出争议。"}
          </p>
        )}
        {dispute?.open && isCouncil && councilThreshold === 1n ? (
          <div className="space-y-2 border-t pt-3">
            <p>
              当前钱包在单人理事会里，可以直接提议决议。
              {resolutionDelay && resolutionDelay > 0n
                ? ` 链上还有 ${formatDuration(resolutionDelay)} 延迟，提议后可能还要再执行。`
                : " 延迟是 0 时，提议会立即执行。"}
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
                驳回争议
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
                把剩余质押退回举办方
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
