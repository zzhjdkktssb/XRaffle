import { getAddress, isAddress, type Address } from "viem"

function storageKey(chainId: number, lotteryId: string) {
  return `xraffle.roster.${chainId}.${lotteryId}`
}

export function readRoster(chainId: number, lotteryId: string): Address[] {
  try {
    const raw = localStorage.getItem(storageKey(chainId, lotteryId))
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed
      .filter((item): item is string => typeof item === "string" && isAddress(item))
      .map((item) => getAddress(item))
  } catch {
    return []
  }
}

export function writeRoster(chainId: number, lotteryId: string, accounts: readonly Address[]) {
  const unique = [...new Set(accounts.map((account) => getAddress(account)))]
  localStorage.setItem(storageKey(chainId, lotteryId), JSON.stringify(unique))
  return unique
}

export function parseAddressList(text: string) {
  const found: Address[] = []
  for (const part of text.split(/[\s,;]+/)) {
    const value = part.trim()
    if (!value) continue
    if (!isAddress(value)) throw new Error(`Unrecognized address: ${value}`)
    found.push(getAddress(value))
  }
  return [...new Set(found)]
}
