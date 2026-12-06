import { createConnector } from "wagmi"
import {
  createWalletClient,
  fromHex,
  getAddress,
  http,
  numberToHex,
  type Chain,
  type Hex,
} from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { getHardhatDemoAccounts } from "./localAccounts.js"

type JsonRpcRequest = { method: string; params?: unknown }

async function forward(rpcUrl: string, request: JsonRpcRequest) {
  const response = await fetch(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: request.method, params: request.params ?? [] }),
  })
  const body = (await response.json()) as { result?: unknown; error?: { message?: string } }
  if (body.error) throw new Error(body.error.message || "Local node rejected the request")
  return body.result
}

function asHex(value: unknown): Hex | undefined {
  if (typeof value !== "string" || !value.startsWith("0x")) return undefined
  return value as Hex
}

export function createLocalDemoConnectors(chain: Chain, rpcUrl: string) {
  return getHardhatDemoAccounts(import.meta.env.VITE_ENABLE_LOCAL_ACCOUNTS, chain.id, import.meta.env.DEV).map(
    (demo) => {
      const account = privateKeyToAccount(demo.privateKey)
      let connected = false
      return createConnector(() => ({
        id: `local-demo-${account.address.toLowerCase()}`,
        name: `Local demo ${demo.name}`,
        type: "localDemo",
        async connect({ withCapabilities = false } = {}) {
          connected = true
          return {
            accounts: withCapabilities
              ? [{ address: account.address, capabilities: {} }]
              : [account.address],
            chainId: chain.id,
          } as never
        },
        async disconnect() {
          connected = false
        },
        async getAccounts() {
          return connected ? [account.address] : []
        },
        async getChainId() {
          return chain.id
        },
        async isAuthorized() {
          return connected
        },
        async switchChain({ chainId }) {
          if (chainId !== chain.id) throw new Error("Local demo accounts are only for Hardhat chain 31337")
          return chain
        },
        onAccountsChanged() {},
        onChainChanged() {},
        async onDisconnect() {
          connected = false
        },
        async getProvider() {
          const wallet = createWalletClient({ account, chain, transport: http(rpcUrl) })
          return {
            request: async ({ method, params }: { method: string; params?: unknown[] }) => {
              if (method === "eth_chainId") return numberToHex(chain.id)
              if (method === "eth_accounts" || method === "eth_requestAccounts") {
                return [account.address]
              }
              if (method === "personal_sign") {
                const message = params?.[0]
                if (typeof message !== "string") throw new Error("Invalid signature payload")
                return wallet.signMessage({ message: { raw: message as Hex } })
              }
              if (method === "eth_sendTransaction") {
                const tx = (params?.[0] ?? {}) as Record<string, unknown>
                return wallet.sendTransaction({
                  account,
                  chain,
                  to: tx.to ? getAddress(String(tx.to)) : undefined,
                  data: asHex(tx.data),
                  value: tx.value != null ? BigInt(String(tx.value)) : undefined,
                  gas: tx.gas != null ? BigInt(String(tx.gas)) : undefined,
                })
              }
              if (method === "wallet_switchEthereumChain") {
                const request = params?.[0]
                if (!request || typeof request !== "object" || !("chainId" in request)) {
                  throw new Error("Missing target chain")
                }
                const next = fromHex((request as { chainId: Hex }).chainId, "number")
                if (next !== chain.id) throw new Error("Local demo accounts are only for Hardhat chain 31337")
                return null
              }
              return forward(rpcUrl, { method, params })
            },
          }
        },
      }))
    },
  )
}
