import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react"
import { TxNotice } from "@/components/TxNotice.tsx"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { IconArrow, IconCheck, IconCopy, IconPen, IconPlus, IconQuote, IconShield, IconSliders, IconWallet } from "@/components/v3/icons.tsx"
import { InfoTip } from "@/components/v3/InfoTip.tsx"
import { LearnMore } from "@/components/v3/LearnMore.tsx"
import { Lifecycle } from "@/components/v3/Lifecycle.tsx"
import { useToast } from "@/components/v3/Toast.tsx"
import { VLink } from "@/components/v3/VLink.tsx"
import { useReducedMotion } from "@/components/v3/hooks.ts"
import { appConfig, chainLabel } from "@/config.ts"
import {
  applyParsed,
  fieldIssues,
  formatGrouped,
  manualSeedFrom,
  parseAmount,
  postIdFromInput,
  timeZoneLabel,
  withEdit,
  type CreateFormState,
  type ManualSeed,
} from "@/lib/createFields.ts"
import { buildPostDraft } from "@/lib/postDraft.ts"
import { parseRaffleSentence, SAMPLE_SENTENCES, type DraftField, type RaffleSentenceDraft, type SentenceSpan } from "@/lib/parseRaffleSentence.ts"
import { parseRaffleSentenceAuto, parserApiUrl } from "@/lib/parseRaffleRemote.ts"
import { useCreateLottery, useStakeToken, type CreateStep } from "@/pages/create/useCreateLottery.ts"

const EXAMPLES = [
  { text: SAMPLE_SENTENCES.englishPhone, lang: "en" },
  { text: SAMPLE_SENTENCES.english, lang: "en" },
  { text: SAMPLE_SENTENCES.ps5, lang: "en" },
] as const

type PreviewStep = "approve" | "create" | "batch" | "done"

function readPreview(): PreviewStep | null {
  if (!import.meta.env.DEV || typeof window === "undefined") return null
  const value = new URLSearchParams(window.location.search).get("preview")
  if (value === "approve" || value === "create" || value === "batch" || value === "done") return value
  return null
}

const FIELD_NO: Record<DraftField, number> = { prize: 1, winners: 2, draw: 3, stake: 4, per: 5 }
const STEP_LABELS = ["Reading", "Matching fields", "Preparing summary"]

function fieldOf(target: EventTarget | null): DraftField | null {
  if (!(target instanceof Element)) return null
  const value = target.closest("[data-f]")?.getAttribute("data-f")
  if (value === "prize" || value === "winners" || value === "draw" || value === "stake" || value === "per") return value
  return null
}

function formatDraw(drawText: string): string {
  if (!drawText) return "—"
  const date = new Date(drawText)
  if (Number.isNaN(date.getTime())) return "—"
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
  const pad = (value: number) => String(value).padStart(2, "0")
  return `${months[date.getMonth()]} ${date.getDate()}, ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function readSample(): { text: string; form: CreateFormState } | null {
  if (typeof window === "undefined") return null
  const params = new URLSearchParams(window.location.search)
  const key = params.get("sample")
  if (!key || !(key in SAMPLE_SENTENCES)) return null
  const text = SAMPLE_SENTENCES[key as keyof typeof SAMPLE_SENTENCES]
  const form = applyParsed(null, parseRaffleSentence(text), appConfig.stakeToken)
  const post = params.get("post")
  if (post) form.postId = postIdFromInput(post)
  return { text, form }
}

export function SentenceCreate({ onManual }: { onManual: (seed: ManualSeed | null) => void }) {
  const reduced = useReducedMotion()
  const { submit, busy, step, error, hash, isConnected } = useCreateLottery()
  const [sample] = useState(() => readSample())
  const [preview] = useState(() => readPreview())
  const visualStep: CreateStep = preview === "approve" || preview === "create" || preview === "batch" ? preview : step
  const [phase, setPhase] = useState<"prompt" | "parsing" | "ready" | "done">(preview === "done" && sample ? "done" : sample ? "ready" : "prompt")
  const [sentence, setSentence] = useState(sample?.text ?? "")
  const [form, setForm] = useState<CreateFormState | null>(sample?.form ?? null)
  const [steps, setSteps] = useState(sample ? 3 : 0)
  const [marksOn, setMarksOn] = useState(Boolean(sample))
  const [hot, setHot] = useState<DraftField | null>(null)
  const [phI, setPhI] = useState(0)
  const [shake, setShake] = useState(false)
  const remoteOn = Boolean(parserApiUrl())
  const [waiting, setWaiting] = useState(false)
  const [parserNote, setParserNote] = useState<ParserNote>("local")
  const [shownStake, setShownStake] = useState(0)
  const [result, setResult] = useState<{ hash: `0x${string}`; createdId?: bigint } | null>(null)
  const shownRef = useRef(0)
  const prevPhase = useRef<"prompt" | "parsing" | "ready" | "done">("prompt")
  const advRef = useRef<HTMLDetailsElement>(null)
  const token = form?.token ?? appConfig.stakeToken
  const { decimals, symbol, allowed, blocked } = useStakeToken(token)
  const symbolShown = symbol || appConfig.stakeSymbol
  const issues = form ? fieldIssues(form) : null
  const tz = timeZoneLabel()

  useEffect(() => {
    if (reduced || sentence) return
    const id = window.setInterval(() => setPhI((index) => (index + 1) % EXAMPLES.length), 3600)
    return () => window.clearInterval(id)
  }, [reduced, sentence])

  useEffect(() => {
    if (phase !== "parsing") return
    const marks = form?.spans.length ?? 0
    const matched = 900
    const prepared = 900 + 180 * marks + 300
    const timers = [
      window.setTimeout(() => setSteps(1), 450),
      window.setTimeout(() => {
        setSteps(2)
        setMarksOn(true)
      }, matched),
      window.setTimeout(() => setSteps(3), prepared),
      window.setTimeout(() => setPhase("ready"), prepared + 400),
    ]
    return () => {
      for (const id of timers) window.clearTimeout(id)
    }
  }, [phase, form?.spans.length])

  useEffect(() => {
    const prev = prevPhase.current
    prevPhase.current = phase
    if (prev === phase) return
    if ((phase === "parsing" || phase === "ready") && prev === "prompt") {
      document.getElementById("h-confirm")?.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    } else if (phase === "done") {
      document.getElementById("h-done")?.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    } else if (phase === "prompt") {
      document.getElementById("prompt")?.focus({ preventScroll: true })
      window.scrollTo(0, 0)
    }
  }, [phase])

  useEffect(() => {
    if (phase !== "ready" && phase !== "parsing") return
    if (new URLSearchParams(window.location.search).get("advanced") !== "1") return
    if (advRef.current) advRef.current.open = true
  }, [phase])

  const stakeText = form?.stakeText ?? ""
  useEffect(() => {
    const targetValue = parseAmount(stakeText)
    const target = Number.isFinite(targetValue) ? targetValue : 0
    const typing = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement
    if (phase === "parsing" || reduced || phase !== "ready" || typing) {
      const next = phase === "parsing" ? 0 : target
      const frame = requestAnimationFrame(() => {
        shownRef.current = next
        setShownStake(next)
      })
      return () => cancelAnimationFrame(frame)
    }
    const from = shownRef.current
    const start = performance.now()
    let frame = 0
    const tick = (time: number) => {
      const progress = Math.min(1, (time - start) / 700)
      const eased = 1 - (1 - progress) ** 4
      const next = from + (target - from) * eased
      shownRef.current = next
      setShownStake(next)
      if (progress < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [stakeText, phase, reduced])

  function begin(raw: string) {
    const text = raw.trim()
    if (!text) {
      setShake(true)
      window.setTimeout(() => setShake(false), 350)
      document.getElementById("prompt")?.focus()
      return
    }
    if (remoteOn) {
      if (waiting) return
      setWaiting(true)
      void parseRaffleSentenceAuto(text).then((draft) => {
        setWaiting(false)
        setParserNote(draft.parser === "grok" ? "grok" : "fallback")
        proceed(text, draft)
      })
      return
    }
    setParserNote("local")
    proceed(text, parseRaffleSentence(text))
  }

  function proceed(text: string, draft: RaffleSentenceDraft) {
    setSentence(text)
    setForm((prev) => applyParsed(prev, draft, appConfig.stakeToken))
    if (reduced) {
      setSteps(3)
      setMarksOn(true)
      setPhase("ready")
      return
    }
    setSteps(0)
    setMarksOn(false)
    setPhase("parsing")
  }

  function onPromptSubmit(event: FormEvent) {
    event.preventDefault()
    begin(sentence)
  }

  function focusFirstGap() {
    if (!form || !issues) return
    if (!issues.postOk) {
      document.getElementById("aPost")?.focus()
      return
    }
    const order = ["prize", "winners", "per", "draw", "stake"] as const
    const ids = { prize: "fPrize", winners: "fWin", per: "fPer", draw: "fDraw", stake: "fStake" }
    const first = order.find((key) => issues.flags[key])
    if (first) document.getElementById(ids[first])?.focus()
  }

  async function onPublish() {
    if (!form || !issues || busy || blocked || decimals === undefined) return
    if (issues.needs.length) {
      focusFirstGap()
      return
    }
    const created = await submit({
      postId: form.postId,
      prize: form.stakeText,
      winners: form.winnersText,
      drawTime: form.drawText,
      token: form.token,
      stakeNow: form.stakeNow,
      decimals,
      blocked,
    })
    if (created) {
      setResult(created)
      setPhase("done")
    }
  }

  const needs = issues?.needs ?? []
  const hardStop = busy || blocked || decimals === undefined
  const publishDisabled = hardStop || needs.length > 0
  const draftOptions = {
    symbol: symbolShown,
    chain: chainLabel,
    raffleUrl:
      result?.createdId != null ? `${window.location.origin}/lottery/${result.createdId.toString()}` : null,
    tz,
  }

  if (phase === "prompt") {
    return (
      <div className="container" data-phase="prompt">
        {blocked ? <WhitelistAlert /> : null}
        <section className="ol-hero" aria-labelledby="h-prompt">
          <div className="ambient" aria-hidden="true">
            <div className="glow" />
            <div className="glow b" />
          </div>
          <div className="ol-hero-copy">
            <h1 id="h-prompt" className="ol-h1" tabIndex={-1}>
              Say it once.
              <br />
              <span className="soft">We set up the raffle.</span>
            </h1>
            <p className="line">Describe your giveaway in one sentence. Review every field. Then sign in your wallet.</p>
          </div>
          {!isConnected ? <WalletNotice /> : null}
          <form id="promptForm" className={shake ? "pbox card shake" : sentence ? "pbox card has-text" : "pbox card"} onSubmit={onPromptSubmit} noValidate>
            <label htmlFor="prompt" className="sr-only">
              Describe your giveaway in one sentence (Chinese or English)
            </label>
            <div className="pbox-field">
              <textarea
                id="prompt"
                rows={3}
                maxLength={240}
                spellCheck={false}
                autoComplete="off"
                aria-describedby="pHint"
                value={sentence}
                readOnly={waiting}
                lang={/[\u4e00-\u9fff]/.test(sentence || EXAMPLES[phI].text) ? "zh-CN" : "en"}
                onChange={(event) => setSentence(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    begin(sentence)
                  }
                  if (event.key === "ArrowRight" && !sentence) {
                    event.preventDefault()
                    setSentence(EXAMPLES[phI].text)
                  }
                }}
              />
              <div className="ph" aria-hidden="true">
                <span key={phI} className="ph-line" lang={EXAMPLES[phI].lang}>
                  {EXAMPLES[phI].text}
                </span>
              </div>
            </div>
            <div className="pbox-bar">
              <span className="pbox-meta">
                <ParserChip note={remoteOn ? "grok" : "local"} />
                <span id="pHint" className="hint">
                  {remoteOn ? "Your sentence is sent to our server for Grok to read. If that fails, this browser reads it." : "Runs in this browser. No request is sent."}
                </span>
              </span>
              <button className="btn btn-primary btn-lg" type="submit" disabled={waiting} aria-busy={waiting}>
                Continue
                <IconArrow />
              </button>
            </div>
          </form>
          <div className="try" role="group" aria-label="Example sentences">
            <span className="try-l">Try</span>
            {EXAMPLES.map((example) => (
              <button
                key={example.text}
                type="button"
                className="ex"
                lang={example.lang}
                onClick={() => {
                  setSentence(example.text)
                  document.getElementById("prompt")?.focus()
                }}
              >
                {example.text}
              </button>
            ))}
          </div>
          <ol className="flow3" aria-label="Three steps">
            <li>
              <span className="fi">
                <IconQuote />
              </span>
              <b>Say it</b>
            </li>
            <li>
              <span className="fi">
                <IconPen />
              </span>
              <b>Confirm</b>
            </li>
            <li>
              <span className="fi">
                <IconWallet />
              </span>
              <b>Sign in wallet</b>
            </li>
          </ol>
          <button className="btn btn-ghost" type="button" onClick={() => onManual(null)}>
            Fill manually
          </button>
          <LearnMore>
            <p>Your sentence becomes a draft you can edit. Nothing is published until you sign in your wallet. Staking asks for two wallet confirmations: approve, then create and stake.</p>
            <p>You can create only, or approve and call createAndStake in one flow to lock the prize immediately. Unstaked raffles stay in “Created”.</p>
          </LearnMore>
        </section>
      </div>
    )
  }

  if (!form || !issues) return null

  const perShown = formatGrouped(parseAmount(form.perText))
  const preDraft = buildPostDraft(form, { ...draftOptions, raffleUrl: null })
  const doneDraft = buildPostDraft(form, draftOptions)
  const advLabel = !issues.postOk ? "Needs post ID" : form.token !== appConfig.stakeToken || !form.stakeNow ? "Custom" : "Defaults applied"

  if (phase === "done") {
    return (
      <div className="container" data-phase="done">
        <section aria-labelledby="h-done">
          <div className="done-top">
            <svg className="seal2" viewBox="0 0 56 56" width="56" height="56" aria-hidden="true">
              <circle className="rg" cx="28" cy="28" r="26" />
              <path className="ck" d="m17 29 8 8 14-17" />
            </svg>
            <div className="stack">
              <h1 id="h-done" className="t-h1" tabIndex={-1}>
                {form.stakeNow ? "Published & staked" : "Created"}
              </h1>
              <p className="line" style={{ color: "var(--t2)" }}>
                On {chainLabel}. Copy the draft and post it yourself.
              </p>
            </div>
          </div>
          <div className="ol-grid">
            <div className="ol-main">
              <section className="card card-pad" aria-labelledby="lcT">
                <h2 id="lcT" className="t-eyebrow">
                  Lifecycle
                </h2>
                <Lifecycle status={form.stakeNow ? 1 : 0} />
                <p className="t-small">
                  {form.stakeNow ? "Prize is locked. Winners are drawn at the draw time." : "Unstaked raffles stay in “Created”."}
                </p>
              </section>
              <section className="card card-pad" aria-labelledby="drT">
                <DraftBlock text={doneDraft} lang={form.locale === "zh" ? "zh-CN" : "en"} headingId="drT" />
                <LearnMore>
                  <p>Likes, follows, and reposts are never performed by this page on your behalf.</p>
                </LearnMore>
              </section>
              <div className="btn-row">
                <button
                  className="btn btn-ghost"
                  type="button"
                  onClick={() => {
                    setSentence("")
                    setForm(null)
                    setResult(null)
                    setSteps(0)
                    setMarksOn(false)
                    setPhase("prompt")
                  }}
                >
                  <IconPlus />
                  Create another
                </button>
              </div>
              <TxNotice hash={result?.hash ?? hash} error={error} pending={busy} />
              <p>
                <VLink className="link" to="/">
                  Back to raffle list
                </VLink>
              </p>
            </div>
            <div className="ol-rail">
              <div className="card rail-sum">
                <span className="t-eyebrow">Summary</span>
                <FactList form={form} perShown={perShown} symbol={symbolShown} />
                {result?.createdId != null ? (
                  <VLink className="link" to={`/lottery/${result.createdId.toString()}`}>
                    Open this raffle
                  </VLink>
                ) : null}
              </div>
            </div>
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className="container" data-phase={phase}>
      {blocked ? <WhitelistAlert /> : null}
      {!isConnected ? <WalletNotice /> : null}
      <section id="s-confirm" data-state={phase === "parsing" ? "parsing" : "ready"} className={phase === "ready" ? "ready" : undefined} aria-labelledby="h-confirm">
        <div className="page-head ol-head">
          <div className="stack">
            <h1 id="h-confirm" className="t-h1" tabIndex={-1}>
              Confirm your giveaway
            </h1>
            <p className="line" style={{ color: "var(--t2)" }}>
              Edit any chip. Nothing is published yet.
            </p>
          </div>
          <div className="ol-head-actions">
            <button className="btn btn-ghost" type="button" onClick={() => setPhase("prompt")}>
              <IconPen />
              Edit sentence
            </button>
            <button className="btn btn-ghost" type="button" onClick={() => onManual(manualSeedFrom(form))}>
              Fill manually
            </button>
          </div>
        </div>
        <div className="ol-grid">
          <div className="ol-main">
            <section className="card sent" aria-labelledby="sentLab">
              <div className="sent-top">
                <span id="sentLab" className="t-eyebrow">
                  Your sentence
                </span>
                <ParserChip note={parserNote} />
              </div>
              <SentenceLine text={form.sentence} spans={form.spans} locale={form.locale} marksOn={marksOn || reduced} hot={hot} onHot={setHot} />
              <div className="scan" aria-hidden="true" />
              <ol className="pstatus" aria-live="polite" aria-label="Parsing progress">
                {STEP_LABELS.map((label, index) => (
                  <li key={label} className={steps > index ? "done" : undefined}>
                    <IconCheck />
                    {label}
                  </li>
                ))}
              </ol>
              <p className="hint sent-hint">
                {parserNote === "grok"
                  ? "Read by Grok on our server. Check every field."
                  : parserNote === "fallback"
                    ? "Grok was unavailable. This browser read it."
                    : "Runs in this browser. No request is sent."}
              </p>
            </section>
            <div className="gate" inert={phase === "parsing"}>
              <div className="chips" role="group" aria-label="Parsed fields — edit any value">
                <FieldChip field="prize" index={0} n={1} label="Prize" className="c-prize" htmlFor="fPrize" missing={issues.flags.prize} miss="Needs a value" missId="miss-prize" hot={hot === "prize"} onHot={setHot}>
                  <input id="fPrize" className="fin" autoComplete="off" maxLength={80} value={form.prizeLabel} aria-invalid={issues.flags.prize} aria-describedby={issues.flags.prize ? "miss-prize" : undefined} onChange={(event) => setForm(withEdit(form, "prize", event.target.value))} />
                </FieldChip>
                <FieldChip field="winners" index={1} n={2} label="Winners" className="c-win" htmlFor="fWin" missing={issues.flags.winners} miss="1 to 100" missId="miss-win" hot={hot === "winners"} onHot={setHot}>
                  <input id="fWin" className="fin num" inputMode="numeric" autoComplete="off" maxLength={3} value={form.winnersText} aria-invalid={issues.flags.winners} aria-describedby={issues.flags.winners ? "miss-win" : undefined} onChange={(event) => setForm(withEdit(form, "winners", event.target.value))} />
                  <span className="suf">max 100</span>
                </FieldChip>
                <FieldChip
                  field="per"
                  index={2}
                  n={5}
                  label="Per winner"
                  className="c-per"
                  htmlFor="fPer"
                  missing={issues.flags.per}
                  miss="Needs a value"
                  missId="miss-per"
                  hot={hot === "per"}
                  onHot={setHot}
                  tip={<InfoTip label="About per-winner amount" text="Per winner = stake ÷ winners. Edit it and the stake updates. For a physical prize this is the example estimate of one item, which you confirm before staking." />}
                >
                  <input id="fPer" className="fin num" inputMode="decimal" autoComplete="off" maxLength={14} value={form.perText} aria-invalid={issues.flags.per} aria-describedby={issues.flags.per ? "miss-per" : undefined} onChange={(event) => setForm(withEdit(form, "per", event.target.value))} />
                  <span className="tok mono">{symbolShown}</span>
                </FieldChip>
                <FieldChip
                  field="draw"
                  index={3}
                  n={3}
                  label="Draw time"
                  className="c-draw"
                  htmlFor="fDraw"
                  missing={issues.flags.draw}
                  miss="Pick a future time"
                  missId="miss-draw"
                  hot={hot === "draw"}
                  onHot={setHot}
                  tip={<InfoTip label="About the draw time" text="Shown in your own time zone. If your sentence gives a date but no time, 20:00 is used. Winners are drawn with Chainlink VRF." />}
                >
                  <input id="fDraw" className="fin" type="datetime-local" value={form.drawText} aria-invalid={issues.flags.draw} aria-describedby={issues.flags.draw ? "miss-draw" : undefined} onChange={(event) => setForm(withEdit(form, "draw", event.target.value))} />
                  <span className="suf">{tz}</span>
                </FieldChip>
                <FieldChip
                  field="stake"
                  index={4}
                  n={4}
                  label="Stake"
                  className="c-stake"
                  htmlFor="fStake"
                  missing={issues.flags.stake}
                  miss="Needs a value"
                  missId="miss-stake"
                  hot={hot === "stake"}
                  onHot={setHot}
                  tip={
                    <InfoTip
                      label="About the stake token"
                      text="The contract accepts whitelisted tokens only. Stablecoins in your sentence, such as USDT or USDC, use the stake token already selected on this page. It does not change the token address."
                    />
                  }
                >
                  <input id="fStake" className="fin num" inputMode="decimal" autoComplete="off" maxLength={14} value={form.stakeText} aria-invalid={issues.flags.stake} aria-describedby={issues.flags.stake ? "miss-stake" : undefined} onChange={(event) => setForm(withEdit(form, "stake", event.target.value))} />
                  <span className="tok mono">{symbolShown}</span>
                </FieldChip>
              </div>

              {form.physical ? (
                <section className="card phys" aria-labelledby="physT">
                  <div className="phys-head">
                    <h2 id="physT" className="t-title">
                      Physical prize → stablecoin
                    </h2>
                    <span className="chip">
                      <i />
                      Example estimate
                    </span>
                  </div>
                  <div className="est">
                    <label className="est-l" htmlFor="fEst">
                      Estimated value of {form.prizeLabel.trim() || "one item"}
                    </label>
                    <div className="est-row">
                      <Input
                        id="fEst"
                        inputMode="decimal"
                        autoComplete="off"
                        maxLength={14}
                        value={form.estimateText}
                        placeholder="Enter the amount you will stake"
                        aria-describedby="estNote"
                        onChange={(event) => setForm(withEdit(form, "estimate", event.target.value))}
                      />
                      <span className="tok mono">{symbolShown}</span>
                    </div>
                    <p id="estNote" className="est-note">
                      {form.locale === "zh" ? (
                        <>
                          <b lang="zh-CN">示例估价</b>
                          {" / "}
                        </>
                      ) : null}
                      example estimate — confirm before staking. This is not a live price and not a market quote.
                      <InfoTip
                        label="About the estimate"
                        text={
                          parserNote === "grok"
                            ? "An estimate from Grok, not a live price and not a market quote. You confirm or change the value before anything is staked. The winner receives that staked stablecoin equivalent."
                            : "A fixed figure from a small built-in table, not a live price and not a market quote. You confirm or change the value before anything is staked. The winner receives that staked stablecoin equivalent."
                        }
                      />
                    </p>
                  </div>
                  <p className="t-small">The winner receives the staked stablecoin equivalent. This contract does not ship an item.</p>
                </section>
              ) : null}

              <div className="adv">
                <details className="disc" ref={advRef}>
                  <summary>
                    <span className="sum-title">
                      <IconSliders />
                      Advanced settings
                    </span>
                    <span className={issues.postOk ? "adv-state" : "adv-state bad"}>{advLabel}</span>
                    <svg className="chev" width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
                      <path d="m5 8 5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </summary>
                  <div className="disc-body form">
                    <DraftBlock text={preDraft} lang={form.locale === "zh" ? "zh-CN" : "en"} headingId="preDraftT" />
                    <div className="field-row">
                      <div className="field">
                        <Label htmlFor="aPrize">Stated prize{symbol ? ` (${symbol})` : ""}</Label>
                        <Input id="aPrize" inputMode="decimal" value={form.stakeText} onChange={(event) => setForm(withEdit(form, "stake", event.target.value))} />
                      </div>
                      <div className="field">
                        <Label htmlFor="aWinners">Winner count (max 100)</Label>
                        <Input id="aWinners" inputMode="numeric" value={form.winnersText} onChange={(event) => setForm(withEdit(form, "winners", event.target.value))} />
                      </div>
                    </div>
                    <div className="field">
                      <Label htmlFor="aWhen">Draw time</Label>
                      <Input id="aWhen" type="datetime-local" value={form.drawText} onChange={(event) => setForm(withEdit(form, "draw", event.target.value))} />
                    </div>
                    <div className="field">
                      <div className="label-row">
                        <Label htmlFor="aToken">Stake token</Label>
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
                      <Input id="aToken" value={form.token} onChange={(event) => setForm({ ...form, token: event.target.value })} spellCheck={false} autoComplete="off" />
                    </div>
                    <label className="switch">
                      <span>Stake at creation (approve, then createAndStake)</span>
                      <input type="checkbox" role="switch" checked={form.stakeNow} onChange={(event) => setForm({ ...form, stakeNow: event.target.checked })} />
                    </label>
                    <div className="field">
                      <span className="label" id="rulesL">
                        Entry rules
                      </span>
                      <ul className="rules" aria-labelledby="rulesL">
                        <li className="chip">
                          <i />
                          Free entry
                        </li>
                        <li className="chip">
                          <i />
                          Chainlink VRF
                        </li>
                        <li className="chip">
                          <i />
                          Up to 100 winners
                        </li>
                      </ul>
                    </div>
                    <LearnMore>
                      <p>You can create only, or approve and call createAndStake in one flow to lock the prize immediately. Unstaked raffles stay in “Created”.</p>
                      <p>Your wallet asks twice: first to approve the stake token, then to create and stake. Nothing is transferred until you confirm both.</p>
                    </LearnMore>
                  </div>
                </details>
              </div>
            </div>
          </div>
          <div className="ol-rail gate" role="group" aria-label="Stake summary" inert={phase === "parsing"}>
            <div className="card rail-sum">
              <div className="vault">
                <Lockbox />
                <div style={{ display: "grid", gap: "0.375rem", minWidth: 0 }}>
                  <span className={form.stakeNow ? "v-lab" : "v-lab later"}>
                    {form.stakeNow ? "100% locked" : "Not staked yet"}
                    <InfoTip label="About the locked prize" text="The organizer locks 100% of the stated prize in the contract until it is paid to winners or refunded." />
                  </span>
                  <div>
                    <b>{formatGrouped(shownStake)}</b> <span className="mono dim">{symbolShown}</span>
                  </div>
                </div>
              </div>
              <FactList form={form} perShown={perShown} symbol={symbolShown} />
              <div className="life3 mini" aria-label="Lifecycle: locked, drawn, claimed">
                <ol>
                  <li aria-current="step">
                    <i />
                    <span>{form.stakeNow ? "Locked" : "Created"}</span>
                  </li>
                  <li>
                    <i style={{ ["--fill" as string]: 0 }} />
                    <span>Drawn</span>
                  </li>
                  <li>
                    <i style={{ ["--fill" as string]: 0 }} />
                    <span>Claimed</span>
                  </li>
                </ol>
              </div>
              <div className="field" data-missing={issues.postOk ? "false" : "true"}>
                <div className="label-row">
                  <Label htmlFor="aPost">X post ID</Label>
                  <InfoTip label="About the post ID" text="The post ID is stored on chain only and must be 1 to 19 digits. This page never requests X with it." />
                </div>
                <Input
                  id="aPost"
                  value={form.postId}
                  onChange={(event) => setForm({ ...form, postId: postIdFromInput(event.target.value) })}
                  placeholder="https://x.com/you/status/1234567890"
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={!issues.postOk}
                  aria-describedby={!issues.postOk ? "miss-post postHint" : "postHint"}
                />
                <p className="hint" id="postHint">
                  Paste an x.com or twitter.com status link, or the post ID.
                </p>
                <span className="miss" id="miss-post">
                  Post ID must be 1 to 19 digits.
                </span>
              </div>
              <p id="why" className="why" role="status">
                {needs.length ? `Needs: ${needs.join(", ")}` : ""}
              </p>
              {decimals === undefined ? <p className="hint">Reading decimals() and symbol(). Creation is blocked until they load.</p> : null}
              {error && visualStep === "idle" ? (
                <p className="hint" role="status">
                  Stake did not finish. Try again. An approval that already went through is skipped.
                </p>
              ) : null}
              {form.stakeNow && (visualStep === "approve" || visualStep === "create") ? (
                <ol className="stake-steps" aria-live="polite">
                  <li data-state={visualStep === "approve" ? "now" : "done"}>1/2 Approving the stake token</li>
                  <li data-state={visualStep === "create" ? "now" : "wait"}>2/2 Creating and staking</li>
                </ol>
              ) : null}
              {visualStep === "batch" ? (
                <p className="stake-steps batch" aria-live="polite">
                  Confirming the batch in your wallet
                </p>
              ) : null}
              <button
                id="signBtn"
                className="btn btn-primary btn-lg btn-block"
                type="button"
                disabled={hardStop || visualStep !== "idle"}
                aria-busy={visualStep !== "idle"}
                aria-disabled={publishDisabled || visualStep !== "idle" ? "true" : "false"}
                aria-describedby={needs.length ? "why signNote" : "signNote"}
                onClick={() => void onPublish()}
              >
                <IconWallet />
                <span>{actionLabel(visualStep, form.stakeNow)}</span>
              </button>
              <p className="own" id="signNote">
                <IconShield />
                <span>
                  {visualStep !== "idle"
                    ? "Waiting for wallet and on-chain confirmation…"
                    : form.stakeNow
                      ? "One confirmation when your wallet can batch both calls. Otherwise it approves, then creates and stakes."
                      : "Your wallet asks once to create the raffle. The prize stays unstaked until you stake later."}
                </span>
              </p>
              <TxNotice hash={hash} error={error} pending={busy} />
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}

function actionLabel(current: CreateStep, stakeNow: boolean): string {
  if (current === "approve") return "1/2 Approving the stake token"
  if (current === "batch") return "Confirming the batch in your wallet"
  if (current === "create" && stakeNow) return "2/2 Creating and staking"
  if (current === "create") return "Waiting for wallet and on-chain confirmation…"
  return stakeNow ? "Stake & create" : "Create only, stake later"
}

type ParserNote = "local" | "grok" | "fallback"

function ParserChip({ note }: { note: ParserNote }) {
  return (
    <>
      <span className="chip dparser">
        <i />
        {note === "grok" ? "Grok parser" : "Local parser"}
      </span>
      <InfoTip
        label={note === "grok" ? "About the Grok parser" : "About the local parser"}
        text={
          note === "grok"
            ? "Grok reads your sentence on our server; the API key stays there and never reaches this page. If it fails, fixed rules in this browser take over. Example estimates are not live prices or market quotes."
            : note === "fallback"
              ? "Grok did not answer, so this browser parsed your sentence with fixed rules. Example estimates are not live prices or market quotes."
              : "Parsing runs in this browser with fixed rules. Example estimates are not live prices or market quotes. No request is sent and no key is used. Another parser can replace this one later without changing the form."
        }
      />
    </>
  )
}

function WalletNotice() {
  return (
    <div className="notice" role="status">
      <i />
      Wallet not connected
      <InfoTip label="About wallet connection" text="Connect the organizer wallet to sign. You can still fill the form now." />
    </div>
  )
}

function WhitelistAlert() {
  return (
    <Alert variant="destructive">
      <AlertTitle>Token is not on the whitelist</AlertTitle>
      <AlertDescription>Stake-token whitelist is enabled. Switch to an allowed token, or ask the owner to call setStakeTokenAllowed first.</AlertDescription>
    </Alert>
  )
}

function FieldChip({
  field,
  index,
  n,
  label,
  className,
  htmlFor,
  missing,
  miss,
  missId,
  hot,
  onHot,
  tip,
  children,
}: {
  field: DraftField
  index: number
  n: number
  label: string
  className: string
  htmlFor: string
  missing: boolean
  miss: string
  missId: string
  hot: boolean
  onHot: (field: DraftField | null) => void
  tip?: ReactNode
  children: ReactNode
}) {
  return (
    <div
      className={`fchip ${className}${hot ? " hl" : ""}`}
      data-f={field}
      data-missing={missing ? "true" : "false"}
      style={{ ["--i" as string]: index }}
      onPointerEnter={() => onHot(field)}
      onPointerLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) onHot(null)
      }}
      onFocus={() => onHot(field)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) onHot(null)
      }}
    >
      <label className="fl" htmlFor={htmlFor}>
        <span className="n" aria-hidden="true">
          <span>{n}</span>
        </span>
        {label}
      </label>
      {tip}
      <div className="fv">{children}</div>
      <span className="miss" id={missId}>
        {miss}
      </span>
    </div>
  )
}

function SentenceLine({
  text,
  spans,
  locale,
  marksOn,
  hot,
  onHot,
}: {
  text: string
  spans: SentenceSpan[]
  locale: "zh" | "en"
  marksOn: boolean
  hot: DraftField | null
  onHot: (field: DraftField | null) => void
}) {
  const nodes: ReactNode[] = []
  let pos = 0
  let k = 0
  const ordered = [...spans].sort((a, b) => a.start - b.start || a.end - b.end)
  for (const span of ordered) {
    if (span.start < pos || span.end <= span.start) continue
    if (span.start > pos) nodes.push(text.slice(pos, span.start))
    const number = span.also ? `${FIELD_NO[span.field]}·${FIELD_NO[span.also]}` : String(FIELD_NO[span.field])
    const lit = hot === span.field || (span.also != null && hot === span.also)
    nodes.push(
      <mark
        key={`${span.start}-${span.field}`}
        className={marksOn ? (lit ? "mk on hl" : "mk on") : lit ? "mk hl" : "mk"}
        data-f={span.field}
        data-also={span.also}
        data-n={number}
        style={{ ["--k" as string]: k }}
      >
        {text.slice(span.start, span.end)}
        <span className={number.length > 1 ? "mk-n wide" : "mk-n"} aria-hidden="true">
          <span>{number}</span>
        </span>
      </mark>,
    )
    k += 1
    pos = span.end
  }
  if (pos < text.length) nodes.push(text.slice(pos))
  return (
    <p
      className="sentence"
      lang={locale === "zh" ? "zh-CN" : "en"}
      onPointerOver={(event) => onHot(fieldOf(event.target))}
      onPointerOut={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node)) onHot(null)
      }}
    >
      {nodes}
    </p>
  )
}

function FactList({ form, perShown, symbol }: { form: CreateFormState; perShown: string; symbol: string }) {
  return (
    <dl className="facts2">
      <div>
        <dt>Prize</dt>
        <dd>{form.prizeLabel || "—"}</dd>
      </div>
      <div>
        <dt>Winners</dt>
        <dd>{form.winnersText || "—"}</dd>
      </div>
      <div>
        <dt>Per winner</dt>
        <dd>
          {perShown} {symbol}
        </dd>
      </div>
      <div>
        <dt>Draw</dt>
        <dd>{formatDraw(form.drawText)}</dd>
      </div>
      {form.physical ? (
        <div>
          <dt>Delivery</dt>
          <dd>Stablecoin equivalent</dd>
        </div>
      ) : null}
    </dl>
  )
}

function DraftBlock({ text, lang, headingId }: { text: string; lang: string; headingId: string }) {
  const [copied, setCopied] = useState(false)
  const toast = useToast()
  return (
    <div className="draft">
      <div className="draft-head">
        <h2 className="t-title" id={headingId}>
          Post draft
        </h2>
        <span className="chip chip-dashed">Draft only · you post it yourself</span>
      </div>
      <p className="draft-text" lang={lang}>
        {text}
      </p>
      <button
        type="button"
        className="btn btn-primary"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text)
          } catch {
            // Clipboard can be denied; the label still reports the attempt.
          }
          setCopied(true)
          toast("Copied")
          window.setTimeout(() => setCopied(false), 1600)
        }}
      >
        <IconCopy />
        <span>{copied ? "Copied" : "Copy draft"}</span>
      </button>
    </div>
  )
}

function Lockbox() {
  return (
    <svg className="lockbox" viewBox="0 0 56 56" aria-hidden="true">
      <rect x="1" y="1" width="54" height="54" rx="16" fill="#0f0f12" stroke="rgb(110 231 183 / .4)" />
      <g fill="none" stroke="#6ee7b7" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="17" y="26" width="22" height="17" rx="4" />
        <path className="sh" d="M21 26v-5a7 7 0 0 1 14 0v5" />
        <path d="M28 32v5" />
      </g>
    </svg>
  )
}
