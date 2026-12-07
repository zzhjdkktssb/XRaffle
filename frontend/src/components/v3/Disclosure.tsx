import { useEffect, useRef, type ReactNode } from "react"
import { IconChev } from "@/components/v3/icons.tsx"

export function Disclosure({
  title,
  icon,
  state,
  defaultOpen = false,
  order,
  children,
}: {
  title: string
  icon?: ReactNode
  state?: string
  defaultOpen?: boolean
  order?: number
  children: ReactNode
}) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    if (ref.current && defaultOpen) ref.current.open = true
  }, [defaultOpen])
  return (
    <details className="disc" ref={ref} style={order === undefined ? undefined : { order }}>
      <summary>
        <span className="sum-title">
          {icon}
          {title}
        </span>
        {state ? <span className="state">{state}</span> : null}
        <IconChev />
      </summary>
      <div className="disc-body">{children}</div>
    </details>
  )
}
