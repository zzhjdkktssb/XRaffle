import { getAddress, type Address } from "viem"

const DEFAULT_LOTTERY = "0x46C04AfDCbae97645B56Cf71EC71aa7E8b20fAa1"
const DEFAULT_TOKEN = "0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448"

function addressEnv(value: string | undefined, fallback: string): Address {
  const raw = (value || fallback).trim()
  return getAddress(raw)
}

const chainId = Number(import.meta.env.VITE_CHAIN_ID || 84532)

export const appConfig = {
  chainId: Number.isFinite(chainId) ? chainId : 84532,
  rpcUrl: (import.meta.env.VITE_RPC_URL || "https://sepolia.base.org").trim(),
  lottery: addressEnv(import.meta.env.VITE_XLOTTERY_ADDRESS, DEFAULT_LOTTERY),
  stakeToken: addressEnv(import.meta.env.VITE_STAKE_TOKEN_ADDRESS, DEFAULT_TOKEN),
  stakeDecimals: Number(import.meta.env.VITE_STAKE_TOKEN_DECIMALS || 6),
  stakeSymbol: (import.meta.env.VITE_STAKE_TOKEN_SYMBOL || "mUSDC").trim(),
  enableLocalAccounts: import.meta.env.VITE_ENABLE_LOCAL_ACCOUNTS === "true",
}

export const chainLabel =
  appConfig.chainId === 84532
    ? "Base Sepolia"
    : appConfig.chainId === 31337
      ? "Local Hardhat"
      : `Chain ${appConfig.chainId}`
