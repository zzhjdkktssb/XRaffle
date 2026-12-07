import { useEffect, useRef, useState } from "react"

function prefersReduced() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

export function Counter({ value, decimals = 0 }: { value: number; decimals?: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const played = useRef(prefersReduced())
  const [shown, setShown] = useState(() => (prefersReduced() ? value : 0))
  const width = Math.max(1, value.toFixed(decimals).length)

  useEffect(() => {
    if (played.current || prefersReduced()) {
      played.current = true
      setShown(value)
      return
    }
    const el = ref.current
    if (!el) return
    let frame = 0
    let finished = false
    const io = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting || finished) return
        finished = true
        io.disconnect()
        const end = value
        const started = performance.now()
        const step = (now: number) => {
          const progress = Math.min(1, (now - started) / 1100)
          const eased = 1 - (1 - progress) ** 4
          if (progress < 1) {
            setShown(end * eased)
            frame = requestAnimationFrame(step)
          } else {
            setShown(end)
            played.current = true
          }
        }
        frame = requestAnimationFrame(step)
      },
      { threshold: 0.2 },
    )
    io.observe(el)
    return () => {
      cancelAnimationFrame(frame)
      io.disconnect()
    }
  }, [decimals, value])

  return (
    <span ref={ref} style={{ display: "inline-block", minWidth: `${width}ch` }}>
      {shown.toFixed(decimals)}
    </span>
  )
}
