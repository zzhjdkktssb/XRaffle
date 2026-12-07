import { STATUS_LABELS } from "@/lib/format.ts"
import { useReveal } from "@/components/v3/hooks.ts"

const STEPS = STATUS_LABELS.slice(0, 6)

export function Lifecycle({ status }: { status: number }) {
  const [ref, shown] = useReveal<HTMLDivElement>()
  const current = Math.min(Math.max(status, 0), 5)
  return (
    <div ref={ref} className={shown ? "life2 anim in" : "life2 anim"} data-reveal="" role="group" aria-label="Raffle progress">
      <ol>
        {STEPS.map((label, index) => (
          <li key={label} style={{ ["--i" as string]: index }} aria-current={index === current ? "step" : undefined}>
            <i style={{ ["--fill" as string]: index <= current ? 1 : 0 }} />
            <span>{label}</span>
          </li>
        ))}
      </ol>
      <span className="life-now2">{STEPS[current]}</span>
    </div>
  )
}

export function MiniLife({ status }: { status: number }) {
  if (status > 5) return null
  return (
    <div className="mini-life" aria-hidden="true">
      {STEPS.map((label, index) => (
        <i key={label} data-on={index <= status ? "1" : "0"} data-now={index === status ? "1" : "0"} />
      ))}
    </div>
  )
}
