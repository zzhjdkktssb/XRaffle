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
              奖
            </span>
            <span className="min-w-0">
              <span className="block font-display text-xl leading-none">XRaffle</span>
              <span className="mt-1 block truncate text-xs text-muted-foreground">
                链上赠奖 · {chainLabel}
              </span>
            </span>
          </Link>
          <nav className="ml-auto hidden items-center gap-4 text-sm sm:flex">
            <NavLink to="/" className="text-muted-foreground hover:text-foreground">
              活动
            </NavLink>
            <NavLink to="/create" className="text-muted-foreground hover:text-foreground">
              创建
            </NavLink>
          </nav>
          <WalletButton />
        </div>
      </header>
      <div className="border-b bg-primary/8">
        <p className="mx-auto max-w-5xl px-4 py-2 text-xs leading-5 text-muted-foreground">
          这不是 X 的官方产品，没有获得 X 的批准，也没有第三方审计。参与者免费入场，不付款、不质押。举办方把宣称奖金的 100% 锁进合约，直到发给中奖者或退回。用 X 登录尚未接通，页面不会把任何账号显示成已验证。
        </p>
      </div>
      {wrongChain ? (
        <div className="mx-auto max-w-5xl px-4 pt-4">
          <Alert variant="destructive">
            <AlertTitle>钱包网络不对</AlertTitle>
            <AlertDescription>
              请在钱包里切换到 {chainLabel}（链 ID {appConfig.chainId}）。合约地址{" "}
              {shortAddress(appConfig.lottery)}。
            </AlertDescription>
          </Alert>
        </div>
      ) : null}
      <main className="mx-auto max-w-5xl px-4 py-6">{children}</main>
      <footer className="mx-auto max-w-5xl px-4 pb-10 text-xs leading-5 text-muted-foreground">
        合约仍使用历史名称 XLottery。当前示例指向 Base Sepolia 上已经部署的地址，不代表生产上线。点赞、关注和转发都不会由这个页面代为执行。
      </footer>
    </div>
  )
}
