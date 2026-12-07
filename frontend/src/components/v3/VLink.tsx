import { forwardRef } from "react"
import { Link, type LinkProps, useNavigate } from "react-router-dom"
import { useReducedMotion } from "@/components/v3/hooks.ts"

export const VLink = forwardRef<HTMLAnchorElement, LinkProps>(function VLink({ onClick, to, ...props }, ref) {
  const reduced = useReducedMotion()
  const navigate = useNavigate()
  return (
    <Link
      {...props}
      ref={ref}
      to={to}
      viewTransition={!reduced}
      onClick={(event) => {
        onClick?.(event)
        if (event.defaultPrevented || reduced) return
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
        const doc = document as Document & { startViewTransition?: unknown }
        if (typeof doc.startViewTransition === "function") return
        event.preventDefault()
        const fade = document.body.animate([{ opacity: 1 }, { opacity: 0 }], {
          duration: 140,
          easing: "cubic-bezier(0.22, 1, 0.36, 1)",
          fill: "forwards",
        })
        fade.onfinish = () => {
          Promise.resolve(navigate(to)).then(() => {
            document.body.animate([{ opacity: 0 }, { opacity: 1 }], {
              duration: 220,
              easing: "cubic-bezier(0.22, 1, 0.36, 1)",
              fill: "forwards",
            })
          })
        }
      }}
    />
  )
})
