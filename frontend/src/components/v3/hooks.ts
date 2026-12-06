import { useCallback, useEffect, useRef, useState } from "react"

export function useReducedMotion() {
  const [reduced, setReduced] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia("(prefers-reduced-motion: reduce)").matches : false,
  )
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)")
    const onChange = () => setReduced(media.matches)
    media.addEventListener("change", onChange)
    return () => media.removeEventListener("change", onChange)
  }, [])
  return reduced
}

export function useReveal<T extends HTMLElement>() {
  const [shown, setShown] = useState(false)
  const obs = useRef<IntersectionObserver | null>(null)
  const ref = useCallback(
    (node: T | null) => {
      obs.current?.disconnect()
      obs.current = null
      if (!node || shown) return
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        setShown(true)
        return
      }
      const io = new IntersectionObserver(
        ([entry]) => {
          if (entry.isIntersecting || entry.boundingClientRect.top < 0) setShown(true)
        },
        { threshold: 0.12 },
      )
      obs.current = io
      io.observe(node)
    },
    [shown],
  )
  useEffect(() => () => obs.current?.disconnect(), [])
  return [ref, shown] as const
}

/** Pauses CSS animations when the node is offscreen or the tab is hidden. */
export function usePause<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let onScreen = true
    const sync = () => el.classList.toggle("paused", document.hidden || !onScreen)
    const io = new IntersectionObserver(
      ([entry]) => {
        onScreen = entry.isIntersecting
        sync()
      },
      { threshold: 0.15 },
    )
    io.observe(el)
    document.addEventListener("visibilitychange", sync)
    sync()
    return () => {
      io.disconnect()
      document.removeEventListener("visibilitychange", sync)
    }
  }, [])
  return ref
}

export function useTilt<T extends HTMLElement>(max = 5) {
  const ref = useRef<T>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)")
    let frame = 0
    const move = (event: PointerEvent) => {
      if (reduce.matches) return
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const rect = el.getBoundingClientRect()
        const x = (event.clientX - rect.left) / rect.width
        const y = (event.clientY - rect.top) / rect.height
        el.style.setProperty("--ry", `${((x - 0.5) * max).toFixed(2)}deg`)
        el.style.setProperty("--rx", `${((0.5 - y) * max).toFixed(2)}deg`)
        el.style.setProperty("--px", `${event.clientX - rect.left}px`)
        el.style.setProperty("--py", `${event.clientY - rect.top}px`)
      })
    }
    const leave = () => {
      el.style.setProperty("--rx", "0deg")
      el.style.setProperty("--ry", "0deg")
    }
    el.addEventListener("pointermove", move)
    el.addEventListener("pointerleave", leave)
    return () => {
      cancelAnimationFrame(frame)
      el.removeEventListener("pointermove", move)
      el.removeEventListener("pointerleave", leave)
    }
  }, [max])
  return ref
}
