import { QueryClient } from "@tanstack/react-query"
import { createConfig, http } from "wagmi"
import { baseSepolia, hardhat } from "wagmi/chains"
import { injected } from "wagmi/connectors"
import { appConfig } from "./config.ts"

const chain =
  appConfig.chainId === 31337
    ? { ...hardhat, rpcUrls: { default: { http: [appConfig.rpcUrl] } } }
    : {
        ...baseSepolia,
        id: appConfig.chainId,
        rpcUrls: { default: { http: [appConfig.rpcUrl] } },
      }

const localDemo =
  import.meta.env.DEV &&
  import.meta.env.VITE_ENABLE_LOCAL_ACCOUNTS === "true" &&
  Number(import.meta.env.VITE_CHAIN_ID || 84532) === 31337

const localConnectors = localDemo
  ? (await import("./wallet/localDemoConnector.ts")).createLocalDemoConnectors(chain, appConfig.rpcUrl)
  : []

export const wagmiConfig = createConfig({
  chains: [chain],
  connectors: [injected({ shimDisconnect: true }), ...localConnectors],
  transports: {
    [chain.id]: http(appConfig.rpcUrl, { batch: true, retryCount: 2 }),
  },
  ssr: false,
})

export const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
})

declare module "wagmi" {
  interface Register {
    config: typeof wagmiConfig
  }
}
