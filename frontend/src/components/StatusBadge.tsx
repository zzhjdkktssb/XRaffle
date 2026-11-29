import { Badge } from "@/components/ui/badge"
import { statusLabel } from "@/lib/format.ts"

const TONE = [
  "bg-secondary text-secondary-foreground",
  "bg-amber-100 text-amber-950",
  "bg-sky-100 text-sky-950",
  "bg-indigo-100 text-indigo-950",
  "bg-emerald-100 text-emerald-950",
  "bg-emerald-700 text-white",
  "bg-destructive/15 text-destructive",
  "bg-stone-700 text-white",
  "bg-stone-200 text-stone-700",
]

export function StatusBadge({ status }: { status: number }) {
  return (
    <Badge variant="outline" className={`border-transparent ${TONE[status] ?? ""}`}>
      {statusLabel(status)}
    </Badge>
  )
}
