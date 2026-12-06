import type { ReactNode } from "react"
import { Link, NavLink } from "react-router-dom"
import { useAccount } from "wagmi"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { WalletButton } from "@/components/WalletButton.tsx"
import { appConfig, chainLabel } from "@/config.ts"
import { shortAddress } from "@/lib/format.ts"

function navClass(isActive: boolean) {
  return isActive
    ? "font-medium text-foreground"
    : "text-muted-foreground transition-colors hover:text-foreground"
}

export function Layout({ children }: { children: ReactNode }) {
  const { isConnected, chainId } = useAccount()
  const wrongChain = isConnected && chainId !== appConfig.chainId

  return (
    <div className="min-h-svh">
      <header className="sticky top-0 z-40 border-b bg-background/85 backdrop-blur-md">
        <div className="mx-auto flex min-h-14 max-w-5xl items-center gap-3 px-4 py-2">
          <Link to="/" className="flex min-w-0 items-center gap-2.5">
            <Mark />
            <span className="min-w-0">
              <span className="block text-[15px] leading-none font-semibold tracking-tight">XRaffle</span>
              <span className="mt-1 hidden truncate text-[11px] text-muted-foreground sm:block">
                On-chain giveaways · {chainLabel}
              </span>
            </span>
          </Link>
          <nav className="ml-auto flex items-center gap-3 text-sm sm:gap-4">
            <NavLink to="/" end className={({ isActive }) => navClass(isActive)}>
              Raffles
            </NavLink>
            <NavLink to="/create" className={({ isActive }) => navClass(isActive)}>
              Create
            </NavLink>
          </nav>
          <WalletButton />
        </div>
      </header>
      <div className="border-b">
        <p className="mx-auto max-w-5xl px-4 py-2.5 text-xs leading-5 text-muted-foreground">
          This is not an official X product, is not approved by X, and has not had a third-party audit. Participants enter for free—no payment and no stake. The organizer locks 100% of the stated prize in the contract until it is paid to winners or refunded. Sign in with X is not connected; the page will not show any account as verified.
        </p>
      </div>
      {wrongChain ? (
        <div className="mx-auto max-w-5xl px-4 pt-4">
          <Alert variant="destructive">
            <AlertTitle>Wrong wallet network</AlertTitle>
            <AlertDescription>
              Switch your wallet to {chainLabel} (chain ID {appConfig.chainId}). Contract address{" "}
              <span className="font-mono">{shortAddress(appConfig.lottery)}</span>.
            </AlertDescription>
          </Alert>
        </div>
      ) : null}
      <main className="mx-auto max-w-5xl px-4 py-8">{children}</main>
      <footer className="mx-auto max-w-5xl border-t px-4 py-6 text-xs leading-5 text-muted-foreground">
        The contract still uses the historical name XLottery. Current examples point at addresses already deployed on Base Sepolia and do not mean production launch. Likes, follows, and reposts are never performed by this page on your behalf.
      </footer>
    </div>
  )
}

function Mark() {
  return (
    <svg viewBox="0 0 32 32" className="size-7 shrink-0 text-foreground" aria-hidden="true">
      <mask id="xraffle-mark">
        <rect width="32" height="32" fill="black" />
        <rect x="7" y="8" width="18" height="16" rx="2.5" fill="white" />
        <circle cx="7" cy="16" r="2.7" fill="black" />
        <circle cx="25" cy="16" r="2.7" fill="black" />
        <rect x="11" y="15.2" width="3.1" height="1.6" rx="0.4" fill="black" />
        <rect x="17.9" y="15.2" width="3.1" height="1.6" rx="0.4" fill="black" />
      </mask>
      <rect width="32" height="32" fill="currentColor" mask="url(#xraffle-mark)" />
    </svg>
  )
}
