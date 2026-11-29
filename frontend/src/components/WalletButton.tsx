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
        {isConnected && address ? shortAddress(address) : "连接钱包"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>钱包</DialogTitle>
            <DialogDescription>
              读写链上活动需要 {chainLabel}。浏览名单不需要连接。这里没有 X 登录。
            </DialogDescription>
          </DialogHeader>
          {wrongChain ? (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-sm">
              <p>当前钱包在另一条链上。切换到 {chainLabel} 后再签名。</p>
              <Button
                className="mt-3"
                size="lg"
                disabled={switching}
                onClick={() => switchChain({ chainId: appConfig.chainId })}
              >
                {switching ? "正在切换…" : `切换到 ${chainLabel}`}
              </Button>
            </div>
          ) : null}
          {isConnected && address ? (
            <div className="space-y-3 text-sm">
              <p className="font-mono break-all">{address}</p>
              <Button variant="outline" onClick={() => disconnect()}>
                断开连接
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
                  这个浏览器还没有注入钱包。可以安装 MetaMask 或其他支持 EIP-1193 的钱包，装好后刷新页面。不连接也能查看已经上链的活动。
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
