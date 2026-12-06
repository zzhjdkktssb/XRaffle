import { formatToken } from "@/lib/format.ts"

export function amountParts(amount: bigint, decimals: number, symbol: string) {
  const full = formatToken(amount, decimals, symbol)
  const cut = full.lastIndexOf(" ")
  const num = cut === -1 ? full : full.slice(0, cut)
  const sym = cut === -1 ? symbol : full.slice(cut + 1)
  const fraction = num.includes(".") ? (num.split(".")[1]?.length ?? 0) : 0
  const value = Number(num)
  return { full, num, sym, fraction, value: Number.isFinite(value) ? value : 0 }
}
