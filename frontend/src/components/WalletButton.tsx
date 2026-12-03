import { useState } from "react"
import { useAccount, useConnect, useDisconnect, useSwitchChain } from "wagmi"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { appConfig, chainLabel } from "@/config.ts"
import { shortAddress } from "@/lib/format.ts"

export function WalletButton() {
  const [open, setOpen] = useState(false)
  const { address, isConnected, chainId } = useAccount()
  const { connect, connectors, isPending, error } = useConnect()
  const { disconnect } = useDisconnect()
  const { switchChain, isPending: switching } = useSwitchChain()
  const wrongChain = isConnected && chainId !== appConfig.chainId

  return (
    <>
      <Button variant={isConnected ? "outline" : "default"} size="lg" onClick={() => setOpen(true)}>
        {isConnected && address ? shortAddress(address) : "Connect wallet"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Wallet</DialogTitle>
            <DialogDescription>
              Reading and writing on-chain raffles requires {chainLabel}. Browsing the list does not require a
              connection. There is no X login here.
            </DialogDescription>
          </DialogHeader>
          {wrongChain ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm">
              <p>Your wallet is on another chain. Switch to {chainLabel} before signing.</p>
              <Button
                className="mt-3"
                size="lg"
                disabled={switching}
                onClick={() => switchChain({ chainId: appConfig.chainId })}
              >
                {switching ? "Switching…" : `Switch to ${chainLabel}`}
              </Button>
            </div>
          ) : null}
          {isConnected && address ? (
            <div className="space-y-3 text-sm">
              <p className="font-mono break-all">{address}</p>
              <Button variant="outline" onClick={() => disconnect()}>
                Disconnect
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              {connectors.map((connector) => (
                <Button
                  key={connector.uid}
                  className="w-full justify-start"
                  variant="outline"
                  size="lg"
                  disabled={isPending}
                  onClick={() => connect({ connector })}
                >
                  {connector.name}
                </Button>
              ))}
              {typeof window !== "undefined" && !("ethereum" in window) ? (
                <p className="text-sm text-muted-foreground">
                  This browser has no injected wallet. Install MetaMask or another EIP-1193 wallet, then refresh.
                  You can still browse on-chain raffles without connecting.
                </p>
              ) : null}
            </div>
          )}
          {error ? <p className="text-sm text-destructive">{error.message}</p> : null}
        </DialogContent>
      </Dialog>
    </>
  )
}
