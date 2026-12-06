import { statusLabel } from "@/lib/format.ts"

const DOT = [
  "bg-neutral-500",
  "bg-emerald-400",
  "bg-neutral-300",
  "bg-amber-400",
  "bg-emerald-400",
  "bg-emerald-400",
  "bg-red-400",
  "bg-emerald-400",
  "bg-neutral-500",
]

export function StatusBadge({ status }: { status: number }) {
  return (
    <span className="inline-flex h-6 items-center gap-1.5 rounded-full border border-border bg-transparent px-2 text-xs font-medium text-foreground">
      <span className={`size-1.5 shrink-0 rounded-full ${DOT[status] ?? "bg-neutral-500"}`} aria-hidden="true" />
      {statusLabel(status)}
    </span>
  )
}
