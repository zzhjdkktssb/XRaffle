import { useReducedMotion, usePause } from "@/components/v3/hooks.ts"

const DOTS = [
  [236, 186, "0.00s"],
  [260, 186, "0.04s"],
  [284, 186, "0.08s"],
  [236, 210, "0.12s"],
  [260, 210, "0.16s"],
  [284, 210, "0.20s"],
  [236, 234, "0.24s"],
  [260, 234, "0.28s"],
  [284, 234, "0.32s"],
] as const

export function Story({ coin }: { coin: string }) {
  const reduced = useReducedMotion()
  const ref = usePause<HTMLElement>()
  return (
    <figure ref={ref} className={reduced ? "story" : "story play"} aria-label="How a raffle works">
      <svg viewBox="0 0 520 330" role="img" aria-label="The prize is locked in the contract, a winner is drawn with Chainlink VRF, and the winner claims the prize.">
        <line className="s-track" x1="90" y1="86" x2="430" y2="86" />
        <line className="s-progress" x1="90" y1="86" x2="430" y2="86" />
        <rect className="s-node-box" x="38" y="158" width="104" height="104" rx="22" />
        <rect className="s-ring r1" x="34" y="154" width="112" height="112" rx="26" />
        <g className="s-icon">
          <rect x="72" y="204" width="36" height="28" rx="6" />
          <path className="s-shackle" d="M79 204v-8a11 11 0 0 1 22 0v8" />
          <path d="M90 214v8" />
        </g>
        <rect className="s-node-box" x="208" y="158" width="104" height="104" rx="22" />
        <rect className="s-ring r2" x="204" y="154" width="112" height="112" rx="26" />
        {DOTS.map(([cx, cy, delay]) => (
          <circle key={delay} className="s-dot" cx={cx} cy={cy} r="5" style={{ ["--d" as string]: delay }} />
        ))}
        <circle className="s-win" cx="260" cy="210" r="6" />
        <rect className="s-node-box" x="378" y="158" width="104" height="104" rx="22" />
        <rect className="s-ring r3" x="374" y="154" width="112" height="112" rx="26" />
        <g className="s-icon">
          <rect x="410" y="196" width="42" height="30" rx="7" />
          <path d="M410 205h42" />
          <circle cx="443" cy="215" r="2.5" />
        </g>
        <path className="s-check" d="M447 186l7 7 13-14" transform="translate(-6 -4)" />
        <text className="s-label" x="90" y="292">Locked</text>
        <text className="s-sub" x="90" y="312">100% stake</text>
        <text className="s-label" x="260" y="292">Drawn</text>
        <text className="s-sub" x="260" y="312">Chainlink VRF</text>
        <text className="s-label" x="430" y="292">Claimed</text>
        <text className="s-sub" x="430" y="312">by the winner</text>
        <g className="s-coin">
          <circle cx="90" cy="86" r="24" />
          <text x="90" y="86">{coin}</text>
        </g>
      </svg>
    </figure>
  )
}

export function Ambient() {
  const ref = usePause<HTMLDivElement>()
  return (
    <div ref={ref} className="ambient" aria-hidden="true">
      <span className="glow" />
      <span className="glow b" />
    </div>
  )
}

export function Seal() {
  const ref = usePause<HTMLDivElement>()
  return (
    <div ref={ref} className="seal" aria-hidden="true">
      <svg viewBox="0 0 84 84">
        <g className="spin">
          <circle cx="42" cy="42" r="40" fill="none" stroke="rgb(110 231 183 / .35)" strokeDasharray="2 5" />
        </g>
        <circle cx="42" cy="42" r="30" fill="#0b0b0d" stroke="rgb(255 255 255 / .12)" />
        <path d="m31 43 7 7 15-16" fill="none" stroke="#6ee7b7" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </div>
  )
}
