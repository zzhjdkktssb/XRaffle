import type { ReactNode } from "react"
import { Link, NavLink } from "react-router-dom"
import { useAccount } from "wagmi"
import symbolSvg from "../../../docs/brand/xraffle-symbol.svg?raw"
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
  const markup = symbolSvg
    .replace(
      'width="1024" height="1024"',
      'width="28" height="28" class="size-7 shrink-0 text-foreground" aria-hidden="true"',
    )
    .replace('stroke="#111114"', 'stroke="currentColor"')
    .replace('fill="#5B5BFF"', 'fill="#7A7CFF"')
  return <span className="inline-flex shrink-0" dangerouslySetInnerHTML={{ __html: markup }} />
}
