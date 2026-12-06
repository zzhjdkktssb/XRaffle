import { useState, type FormEvent } from "react"
import { useNavigate } from "react-router-dom"
import { decodeEventLog, isAddress, parseUnits, type Address } from "viem"
import { useAccount, usePublicClient, useReadContracts, useWriteContract } from "wagmi"
import { erc20Abi } from "@/abi/erc20.ts"
import { xlotteryAbi } from "@/abi/xlottery.ts"
import { TxNotice } from "@/components/TxNotice.tsx"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { AddressChip, ExtLink } from "@/components/v3/AddressChip.tsx"
import { InfoTip } from "@/components/v3/InfoTip.tsx"
import { LearnMore } from "@/components/v3/LearnMore.tsx"
import { VLink } from "@/components/v3/VLink.tsx"
import { usePause } from "@/components/v3/hooks.ts"
import { appConfig, chainLabel } from "@/config.ts"
import { basescanAddress } from "@/lib/format.ts"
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
  const vaultRef = usePause<HTMLDivElement>()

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
  const explorer = basescanAddress(appConfig.lottery, appConfig.chainId)

  async function onSubmit(event: FormEvent) {
    event.preventDefault()
    setError(undefined)
    if (!isConnected || !address) {
      setError(new Error("Connect the organizer wallet first."))
      return
    }
    if (!/^\d{1,19}$/.test(postId.trim())) {
      setError(new Error("Post ID must be 1 to 19 digits."))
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
      setError(new Error("Winner count must be an integer from 1 to 100."))
      return
    }
    if (decimals === undefined || !Number.isInteger(decimals)) {
      setError(new Error("Could not read this token’s decimals() yet."))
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
        if (!client) throw new Error("RPC client is not ready yet")
        await client.waitForTransactionReceipt({ hash: approved })
      }
      const txHash = await writeContractAsync({
        address: appConfig.lottery,
        abi: xlotteryAbi,
        functionName: stakeNow ? "createAndStake" : "createLottery",
        args: [postId.trim(), prizeValue, tokenAddress, BigInt(unix), BigInt(winnerCount)],
      })
      setHash(txHash)
      if (!client) throw new Error("RPC client is not ready yet")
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
    <div className="container">
      <div className="page-head">
        <div className="stack">
          <h1 className="t-h1">Create a giveaway</h1>
          <p className="line" style={{ color: "var(--t2)" }}>
            Lock the prize. Share the post.
          </p>
          <LearnMore>
            <p>You can create only, or approve and call createAndStake in one flow to lock the prize immediately. Unstaked raffles stay in “Created”.</p>
          </LearnMore>
        </div>
      </div>
      <div className="with-rail">
        <div className="main-col">
          {!isConnected ? (
            <div className="notice" role="status">
              <i />
              Wallet not connected
              <InfoTip label="About wallet connection" text="Connect the organizer wallet to sign. You can still fill the form now." />
            </div>
          ) : null}
          {blocked ? (
            <Alert variant="destructive">
              <AlertTitle>Token is not on the whitelist</AlertTitle>
              <AlertDescription>Stake-token whitelist is enabled. Switch to an allowed token, or ask the owner to call setStakeTokenAllowed first.</AlertDescription>
            </Alert>
          ) : null}
          <section className="card" aria-labelledby="terms">
            <div className="card-head">
              <h2 id="terms" className="t-title label-row">
                Raffle terms
                <InfoTip
                  label="About raffle terms"
                  text="The post ID is stored on chain only and must be 1 to 19 digits. This page never requests X with it."
                />
              </h2>
            </div>
            <form className="card-body form" onSubmit={onSubmit}>
              <div className="field">
                <Label htmlFor="post">X post ID</Label>
                <Input
                  id="post"
                  value={postId}
                  onChange={(event) => setPostId(event.target.value)}
                  placeholder="e.g. 1234567890123456789"
                  inputMode="numeric"
                  autoComplete="off"
                  required
                />
              </div>
              <div className="field-row">
                <div className="field">
                  <Label htmlFor="prize">Stated prize{symbol ? ` (${symbol})` : ""}</Label>
                  <Input id="prize" inputMode="decimal" value={prize} onChange={(event) => setPrize(event.target.value)} required />
                </div>
                <div className="field">
                  <Label htmlFor="winners">Winner count (max 100)</Label>
                  <Input id="winners" inputMode="numeric" value={winners} onChange={(event) => setWinners(event.target.value)} required />
                </div>
              </div>
              <div className="field">
                <Label htmlFor="when">Draw time</Label>
                <Input id="when" type="datetime-local" value={drawTime} onChange={(event) => setDrawTime(event.target.value)} required />
              </div>
              <div className="field">
                <div className="label-row">
                  <Label htmlFor="token">Stake token</Label>
                  <InfoTip
                    label="About the stake token"
                    text={
                      <>
                        {decimals !== undefined && symbol
                          ? `On chain: ${symbol}, ${decimals} decimals. Amounts are converted with parseUnits using this decimals().`
                          : "Reading decimals() and symbol(). Creation is blocked until they load."}
                        {allowed === true ? " This token is on the whitelist." : ""}
                      </>
                    }
                  />
                  {allowed === true && symbol ? (
                    <span className="chip ok" style={{ marginLeft: "auto" }}>
                      <i />
                      {symbol} · whitelisted
                    </span>
                  ) : null}
                </div>
                <Input id="token" value={token} onChange={(event) => setToken(event.target.value)} spellCheck={false} autoComplete="off" />
              </div>
              <label className="switch">
                <span>Stake at creation (approve, then createAndStake)</span>
                <input type="checkbox" role="switch" checked={stakeNow} onChange={(event) => setStakeNow(event.target.checked)} />
              </label>
              <div className="vault" ref={vaultRef}>
                <svg className="lockbox" viewBox="0 0 56 56" aria-hidden="true">
                  <rect x="1" y="1" width="54" height="54" rx="16" fill="#0f0f12" stroke="rgb(110 231 183 / .4)" />
                  <g fill="none" stroke="#6ee7b7" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="17" y="26" width="22" height="17" rx="4" />
                    <path className="sh" d="M21 26v-5a7 7 0 0 1 14 0v5" />
                    <path d="M28 32v5" />
                  </g>
                </svg>
                <div style={{ display: "grid", gap: "0.375rem" }}>
                  <span className="v-lab">
                    100% locked
                    <InfoTip
                      label="About the locked prize"
                      text="The organizer locks 100% of the stated prize in the contract until it is paid to winners or refunded."
                    />
                  </span>
                  <div>
                    <b>{prize.trim() || "0"}</b> <span className="mono dim">{symbol || appConfig.stakeSymbol}</span>
                  </div>
                </div>
              </div>
              <Button className="btn-block" type="submit" size="lg" disabled={busy || blocked || decimals === undefined}>
                {busy ? "Waiting for wallet and on-chain confirmation…" : stakeNow ? "Approve, create, and stake" : "Create only, stake later"}
              </Button>
            </form>
          </section>
          <p>
            <VLink className="link" to="/">
              Back to raffle list
            </VLink>
          </p>
          <TxNotice hash={hash} error={error} pending={busy} />
        </div>
        <aside className="rail-col" aria-label={`Contract on ${chainLabel}`}>
          <div className="card rail2">
            <div className="verify-head">
              <span className="t-eyebrow">Verify</span>
              <span className="chip">
                <i />
                {chainLabel}
              </span>
            </div>
            <div className="ri">
              <span>Contract</span>
              <AddressChip value={appConfig.lottery} label="Copy contract address" />
            </div>
            <div className="ri">
              <span>Stake token</span>
              {tokenAddress ? <AddressChip value={tokenAddress} label="Copy stake token address" /> : <span className="addr-text">{token}</span>}
            </div>
            {explorer ? <ExtLink href={explorer}>View contract on Basescan</ExtLink> : null}
          </div>
        </aside>
      </div>
    </div>
  )
}
