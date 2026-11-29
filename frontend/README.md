# XRaffle 前端

简体中文界面，用 Vite、React、wagmi 和 viem 读写已部署的 XLottery 合约。

## 运行

```bash
npm install
npm run dev
```

默认打开 Base Sepolia（链 ID 84532）：

- XLottery `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB`
- Mock USDC `0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448`

不创建 `.env` 也能跑。要改公开地址时，复制 `.env.example` 为 `.env.local`，不要提交它。示例里的 `VITE_ENABLE_LOCAL_ACCOUNTS` 必须保持 `false`。Hardhat 演示私钥只在 `src/wallet/localAccounts.js`，并且只有链 ID 为 31337 且该开关为 `true` 时才会接上。

## 已实现

连接钱包、浏览和创建活动、批准并 100% 质押、活动详情和状态、本机演示资格、快照、请求随机数、带 Merkle 证明的中奖名单、从质押转账、标记已发放、争议、取消和退回剩余质押。加载、空列表和读链失败都有单独提示。

## 没有实现

没有实时 Sign in with X，不会调用 `api.x.com` 或 `api.twitter.com`。「用 X 登录」是关闭的，资格勾选不会被显示成验证成功。没有自动点赞、关注或转发。这不是 X 的官方或已批准产品，不是生产上线配置，也没有第三方审计。
