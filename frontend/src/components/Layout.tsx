import type { ReactNode } from "react"
import { NavLink } from "react-router-dom"
import { useAccount } from "wagmi"
import { AddressChip, ExtLink } from "@/components/v3/AddressChip.tsx"
import { IconGift, IconLock, IconShield, IconUser } from "@/components/v3/icons.tsx"
import { InfoTip } from "@/components/v3/InfoTip.tsx"
import { ToastProvider } from "@/components/v3/Toast.tsx"
import { useReducedMotion } from "@/components/v3/hooks.ts"
import { VLink } from "@/components/v3/VLink.tsx"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { WalletButton } from "@/components/WalletButton.tsx"
import { appConfig, chainLabel } from "@/config.ts"
import { basescanAddress, shortAddress } from "@/lib/format.ts"

const NOTICES = [
  {
    label: "Unofficial · Unaudited",
    icon: <IconShield />,
    text: "This is not an official X product, is not approved by X, and has not had a third-party audit.",
  },
  {
    label: "Free entry",
    icon: <IconGift />,
    text: "Participants enter for free—no payment and no stake.",
  },
  {
    label: "Prize 100% locked",
    icon: <IconLock />,
    text: "The organizer locks 100% of the stated prize in the contract until it is paid to winners or refunded.",
  },
  {
    label: "No X sign-in",
    icon: <IconUser />,
    text: "Sign in with X is not connected; the page will not show any account as verified.",
  },
] as const

export function Layout({ children }: { children: ReactNode }) {
  const { isConnected, chainId } = useAccount()
  const reduced = useReducedMotion()
  const wrongChain = isConnected && chainId !== appConfig.chainId
  const explorer = basescanAddress(appConfig.lottery, appConfig.chainId)

  return (
    <ToastProvider>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <div className="container header-row">
          <VLink to="/" className="brand">
            <Mark />
            <span className="brand-text">
              <b>XRaffle</b>
              <small>On-chain giveaways · {chainLabel}</small>
            </span>
            <span className="chip net-chip">
              <i />
              {chainLabel}
            </span>
          </VLink>
          <nav className="nav" aria-label="Primary">
            <NavLink to="/" end viewTransition={!reduced}>
              Raffles
            </NavLink>
            <NavLink to="/create" viewTransition={!reduced}>
              Create
            </NavLink>
          </nav>
          <WalletButton />
        </div>
      </header>
      <section className="container" aria-label="Important notices">
        <div className="trust-row" role="list">
          {NOTICES.map((notice) => (
            <span role="listitem" key={notice.label}>
              <InfoTip className="tchip" label={notice.label} text={notice.text}>
                {notice.icon}
                <span>{notice.label}</span>
              </InfoTip>
            </span>
          ))}
        </div>
      </section>
      {wrongChain ? (
        <div className="container" style={{ paddingTop: "1rem" }}>
          <Alert>
            <AlertTitle>Wrong wallet network</AlertTitle>
            <AlertDescription>
              Switch your wallet to {chainLabel} (chain ID {appConfig.chainId}). Contract address{" "}
              <span className="mono">{shortAddress(appConfig.lottery)}</span>.
            </AlertDescription>
          </Alert>
        </div>
      ) : null}
      <main id="main">{children}</main>
      <div className="container">
        <footer className="site-footer">
          <div className="footer-row">
            <span className="chip">
              <i />
              {chainLabel}
            </span>
            <AddressChip value={appConfig.lottery} label="Copy contract address" />
            {explorer ? <ExtLink href={explorer}>View contract on Basescan</ExtLink> : null}
          </div>
          <div className="legal">
            <p>
              This is not an official X product, is not approved by X, and has not had a third-party audit. Participants enter for free—no payment and no stake. The organizer locks 100% of the stated prize in the contract until it is paid to winners or refunded. Sign in with X is not connected; the page will not show any account as verified.
            </p>
            <p>
              The contract still uses the historical name XLottery. Current examples point at addresses already deployed on Base Sepolia and do not mean production launch. Likes, follows, and reposts are never performed by this page on your behalf.
            </p>
          </div>
        </footer>
      </div>
    </ToastProvider>
  )
}

function Mark() {
  return (
    <svg className="mark" viewBox="0 0 32 32" aria-hidden="true">
      <mask id="xr-mark">
        <rect width="32" height="32" fill="black" />
        <rect x="7" y="8" width="18" height="16" rx="2.5" fill="white" />
        <circle cx="7" cy="16" r="2.7" fill="black" />
        <circle cx="25" cy="16" r="2.7" fill="black" />
        <rect x="11" y="15.2" width="3.1" height="1.6" rx="0.4" fill="black" />
        <rect x="17.9" y="15.2" width="3.1" height="1.6" rx="0.4" fill="black" />
      </mask>
      <rect width="32" height="32" fill="currentColor" mask="url(#xr-mark)" />
    </svg>
  )
}
