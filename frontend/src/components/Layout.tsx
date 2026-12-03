import type { ReactNode } from "react"
import { Link, NavLink } from "react-router-dom"
import { useAccount } from "wagmi"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { WalletButton } from "@/components/WalletButton.tsx"
import { appConfig, chainLabel } from "@/config.ts"
import { shortAddress } from "@/lib/format.ts"

export function Layout({ children }: { children: ReactNode }) {
  const { isConnected, chainId } = useAccount()
  const wrongChain = isConnected && chainId !== appConfig.chainId

  return (
    <div className="min-h-svh">
      <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-4 px-4 py-3">
          <Link to="/" className="flex min-w-0 items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-md bg-primary font-display text-lg text-primary-foreground">
              X
            </span>
            <span className="min-w-0">
              <span className="block font-display text-xl leading-none">XRaffle</span>
              <span className="mt-1 block truncate text-xs text-muted-foreground">
                On-chain giveaways · {chainLabel}
              </span>
            </span>
          </Link>
          <nav className="ml-auto hidden items-center gap-4 text-sm sm:flex">
            <NavLink to="/" className="text-muted-foreground hover:text-foreground">
              Raffles
            </NavLink>
            <NavLink to="/create" className="text-muted-foreground hover:text-foreground">
              Create
            </NavLink>
          </nav>
          <WalletButton />
        </div>
      </header>
      <div className="border-b bg-primary/8">
        <p className="mx-auto max-w-5xl px-4 py-2 text-xs leading-5 text-muted-foreground">
          This is not an official X product, is not endorsed by X, and has not been third-party audited.
          Entry is free for participants — no payment and no stake. Organizers lock 100% of the declared
          prize in the contract until it is paid to winners or refunded. Sign in with X is not connected;
          this page will never show any account as verified.
        </p>
      </div>
      {wrongChain ? (
        <div className="mx-auto max-w-5xl px-4 pt-4">
          <Alert variant="destructive">
            <AlertTitle>Wrong wallet network</AlertTitle>
            <AlertDescription>
              Switch your wallet to {chainLabel} (chain ID {appConfig.chainId}). Contract address{" "}
              {shortAddress(appConfig.lottery)}.
            </AlertDescription>
          </Alert>
        </div>
      ) : null}
      <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
      <footer className="mx-auto max-w-5xl px-4 pb-10 text-xs leading-5 text-muted-foreground">
        The contract still uses the historical name XLottery. The sample deployment points at addresses on
        Base Sepolia and is not a production launch. Likes, follows, and reposts are never performed by this page.
      </footer>
    </div>
  )
}
