import type { ReactNode } from "react"
import { IconPlus } from "@/components/v3/icons.tsx"

export function LearnMore({ children, label = "Learn more" }: { children: ReactNode; label?: string }) {
  return (
    <details className="more">
      <summary>
        <IconPlus />
        {label}
      </summary>
      {children}
    </details>
  )
}
