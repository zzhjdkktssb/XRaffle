import { formatUnits, type Address } from "viem"

export const STATUS_LABELS = [
  "已创建",
  "已质押",
  "快照已锁定",
  "等待随机数",
  "已开奖",
  "已标记发放",
  "争议中",
  "已补偿结案",
  "已取消",
] as const

export function statusLabel(status: number) {
  return STATUS_LABELS[status] ?? `未知状态 ${status}`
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
  return new Intl.DateTimeFormat("zh-CN", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(ms))
}

export function formatDuration(seconds: bigint | number) {
  const total = Number(seconds)
  if (!Number.isFinite(total) || total < 0) return "—"
  if (total < 90) return `${Math.round(total)} 秒`
  if (total < 3600) return `${Math.round(total / 60)} 分钟`
  if (total < 86400) return `${Math.round(total / 3600)} 小时`
  return `${Math.round(total / 86400)} 天`
}

export function remaining(until: number) {
  const delta = until - Math.floor(Date.now() / 1000)
  if (delta <= 0) return "已到时间"
  return `还剩 ${formatDuration(delta)}`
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
