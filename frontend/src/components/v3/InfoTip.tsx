import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { IconInfo } from "@/components/v3/icons.tsx"

const closers = new Set<(except: string) => void>()

export function InfoTip({
  label,
  text,
  className = "info",
  children,
}: {
  label: string
  text: ReactNode
  className?: string
  children?: ReactNode
}) {
  const id = useId()
  const btnRef = useRef<HTMLButtonElement>(null)
  const tipRef = useRef<HTMLSpanElement>(null)
  const [open, setOpen] = useState(false)
  const pinned = useRef(false)

  useEffect(() => {
    const closeIfOther = (except: string) => {
      if (except === id) return
      pinned.current = false
      setOpen(false)
    }
    closers.add(closeIfOther)
    return () => {
      closers.delete(closeIfOther)
    }
  }, [id])

  useLayoutEffect(() => {
    if (!open || !btnRef.current || !tipRef.current) return
    const btn = btnRef.current
    const tip = tipRef.current
    tip.style.left = "0px"
    tip.style.top = "0px"
    const width = tip.offsetWidth || 300
    const height = tip.offsetHeight || 60
    const rect = btn.getBoundingClientRect()
    let x = rect.left + rect.width / 2 - width / 2
    x = Math.max(12, Math.min(x, window.innerWidth - width - 12))
    let y = rect.bottom + 8
    if (y + height > window.innerHeight - 12) y = Math.max(12, rect.top - height - 8)
    tip.style.left = `${x}px`
    tip.style.top = `${y}px`
  }, [open, text])

  useEffect(() => {
    if (!open) return
    const onDoc = (event: MouseEvent) => {
      const target = event.target as Node
      if (btnRef.current?.contains(target) || tipRef.current?.contains(target)) return
      pinned.current = false
      setOpen(false)
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      pinned.current = false
      setOpen(false)
      btnRef.current?.focus()
    }
    const onScroll = () => {
      if (!pinned.current) return
      pinned.current = false
      setOpen(false)
    }
    document.addEventListener("click", onDoc)
    document.addEventListener("keydown", onKey)
    window.addEventListener("scroll", onScroll, true)
    return () => {
      document.removeEventListener("click", onDoc)
      document.removeEventListener("keydown", onKey)
      window.removeEventListener("scroll", onScroll, true)
    }
  }, [open])

  function show(nextPinned: boolean) {
    for (const close of closers) close(id)
    pinned.current = nextPinned
    setOpen(true)
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={className}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-describedby={id}
        aria-label={label}
        onPointerEnter={(event) => {
          if (event.pointerType === "mouse" && !pinned.current) show(false)
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === "mouse" && !pinned.current) setOpen(false)
        }}
        onFocus={() => {
          if (!pinned.current) show(false)
        }}
        onBlur={() => {
          if (!pinned.current) setOpen(false)
        }}
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          if (pinned.current) {
            pinned.current = false
            setOpen(false)
            return
          }
          show(true)
        }}
      >
        {children ?? <IconInfo />}
      </button>
      {open
        ? createPortal(
            <span ref={tipRef} className="tip" id={id} role="tooltip" data-open="true">
              {text}
            </span>,
            document.getElementById("main") ?? document.body,
          )
        : (
            <span className="tip" id={id} role="tooltip" data-open="false">
              {text}
            </span>
          )}
    </>
  )
}
