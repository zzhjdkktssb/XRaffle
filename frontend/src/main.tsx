import { StrictMode } from "react"
import { createRoot } from "react-dom/client"
import { QueryClientProvider } from "@tanstack/react-query"
import { BrowserRouter } from "react-router-dom"
import { WagmiProvider } from "wagmi"
import { Toaster } from "@/components/ui/sonner"
import App from "./App.tsx"
import { queryClient, wagmiConfig } from "./wagmi.ts"
import "./index.css"
import "./v3.css"
import "./oneline.css"

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <WagmiProvider config={wagmiConfig}>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <App />
          <Toaster position="top-center" />
        </BrowserRouter>
      </QueryClientProvider>
    </WagmiProvider>
  </StrictMode>,
)
