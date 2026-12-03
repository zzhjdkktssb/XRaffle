import { formatUnits, type Address } from "viem"

export const STATUS_LABELS = [
  "Created",
  "Staked",
  "Snapshot locked",
  "Awaiting randomness",
  "Drawn",
  "Marked paid",
  "In dispute",
  "Resolved with payout",
  "Cancelled",
] as const

export function statusLabel(status: number) {
  return STATUS_LABELS[status] ?? `Unknown status ${status}`
}

export function shortAddress(value: string) {
  if (!value || value.length < 10) return value
  return `${value.slice(0, 6)}…${value.slice(-4)}`
}

export function formatToken(amount: bigint, decimals: number, symbol: string) {
  const text = formatUnits(amount, decimals)
  const [whole, frac = ""] = text.split(".")
  const trimmed = frac.replace(/0+$/, "").slice(0, 4)
  return `${trimmed ? `${whole}.${trimmed}` : whole} ${symbol}`
}

export function formatWhen(unixSeconds: bigint | number) {
  const ms = Number(unixSeconds) * 1000
  if (!Number.isFinite(ms) || ms <= 0) return "—"
  return new Intl.DateTimeFormat("en-US", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(ms))
}

export function formatDuration(seconds: bigint | number) {
  const total = Number(seconds)
  if (!Number.isFinite(total) || total < 0) return "—"
  if (total < 90) return `${Math.round(total)}s`
  if (total < 3600) return `${Math.round(total / 60)} min`
  if (total < 86400) return `${Math.round(total / 3600)} hr`
  return `${Math.round(total / 86400)} day${Math.round(total / 86400) === 1 ? "" : "s"}`
}

export function remaining(until: number) {
  const delta = until - Math.floor(Date.now() / 1000)
  if (delta <= 0) return "Time reached"
  return `${formatDuration(delta)} left`
}

export function isZeroAddress(value: Address) {
  return /^0x0{40}$/i.test(value)
}

export function postUrl(postId: string) {
  return /^\d{6,}$/.test(postId.trim())
    ? `https://x.com/i/web/status/${postId.trim()}`
    : null
}

export function basescanAddress(address: string, chainId: number) {
  if (chainId === 84532) return `https://sepolia.basescan.org/address/${address}`
  return null
}

export function basescanTx(hash: string, chainId: number) {
  if (chainId === 84532) return `https://sepolia.basescan.org/tx/${hash}`
  return null
}
