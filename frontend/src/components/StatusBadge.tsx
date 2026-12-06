import { statusLabel } from "@/lib/format.ts"

const TONE = ["idle", "ok", "ok", "warn", "ok", "ok", "danger", "ok", "idle"] as const

export function StatusBadge({ status }: { status: number }) {
  const tone = TONE[status] ?? "idle"
  return (
    <span className="pill" data-tone={tone === "idle" ? undefined : tone} data-live={status === 3 ? "true" : undefined}>
      <i aria-hidden="true" />
      {statusLabel(status)}
    </span>
  )
}
