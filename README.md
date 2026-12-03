# XRaffle

XRaffle（合约里的历史名称是 XLottery）是面向在 X 上宣布的赠奖活动。参与者免费入场，不付款、不质押。举办方出奖金，并把宣称奖金的 100% 锁在链上，直到发给中奖者或退回。

这不是 X 的官方产品，没有获得 X 的批准，也没有第三方审计。仓库里的 `launch-defaults.example.json` 只是示例，不要把它套到当前这条已经缩短窗口的 Base Sepolia 部署上。

## 仓库里有什么

- `frontend/`：当前的中文界面（Vite、React、wagmi、viem）。这是正在使用的前端，不要用压缩包里的旧界面覆盖它。
- `contracts/`：`XLottery.sol`、测试币 `MockERC20.sol`、本地用的 `MockVRFCoordinator.sol`，以及 `contracts/test/FeeOnTransferERC20.sol`。
- `backend/` 与 `backend-index.js`：Node 后端。必须显式设置 `X_CLIENT_MODE`。未设置时不会退回 mock，也不会调用 `api.x.com` 或 `api.twitter.com`。
- `test/`：Hardhat 测试，覆盖合约、后端、本地演示和 X API 客户端的 mock。
- `scripts/`：部署、本地演示、测试网流程和 VRF 辅助脚本。
- 文档：`DEPLOY.md`、`PRODUCTION-RUNBOOK.md`、`X-API-integration-notes.md`、`internal-security-review.md`、`audit-prep-brief.md`，以及部署报告和中文说明。内部审阅不是第三方审计。

`contracts/XLottery.sol` 与 Sourcify 上 Base Sepolia 部署的 exact match 一致，压缩包里的同名文件也一致，因此没有改动。`contracts/MockERC20.sol` 保留的是已部署 Mock USDC 的 Sourcify 源码（构造函数会给部署者铸造初始供应量）。压缩包里的版本没有这段铸造，参数名也不同，没有覆盖。

## 现在能做什么

前端连上钱包后可以浏览和创建活动。创建可以只登记，也可以在批准后代调用 `createAndStake` 把奖金一次锁进合约。未质押的活动会显示「尚未质押」。授权后端在报名结束后提交 Merkle 快照。Chainlink VRF 的随机数在链上决定中奖下标，任何人都可以提交对应证明。中奖者自己 `claim` 固定份额。举办方只能在争议窗口和领取期都结束后取回还没被领走的部分。

资格勾选和「用 X 登录」只存在这台浏览器里。登录按钮是关闭的，不会请求 X 的 API，也不会显示成验证成功。页面不会代你点赞、关注或转发。

后端在 mock 模式下可以用预先准备的名单做绑定和快照。`backend.env.example` 和 `backend/base-sepolia.env.example` 里的 Bearer、OAuth 和私钥都是空的。

## 现在没有的

- 没有实时的 Sign in with X，也没有可用的 X API 凭证
- 没有把点赞、关注、回复或 Premium 状态做成已核验结果
- 不是生产部署，也不是 X 批准过的产品
- 没有第三方安全审计。`internal-security-review.md` 只是内部审阅

## 已部署的 Base Sepolia 合约

| 项目 | 值 |
| --- | --- |
| 链 | Base Sepolia，链 ID `84532` |
| RPC | `https://sepolia.base.org` |
| XLottery | `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB` |
| Mock USDC | `0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448`（6 位小数，测试网可 `mint`） |

浏览器访问官方 RPC 时会自带 User-Agent。脚本直接请求时如果遇到 403，加上浏览器 User-Agent，或换成别的 Base Sepolia RPC。

上面的地址是修复前的 Base Sepolia 演示部署，挑战期和争议窗口被缩短过，接口也还是旧的。以那条链上的读数为准，不要把它们当成当前源码或生产参数。新部署要重新 `scripts/deploy.js`，并按 `PRODUCTION-RUNBOOK.md` 设置多签、理事会和白名单。更完整的旧部署记录见 `Base-Sepolia-deploy-report.md` 和 `DEPLOY.md`。

## 运行前端

```bash
cd frontend
npm install
npm run dev
```

开发服务器监听 `43127`。不创建 `.env` 也会连到上面的公开测试网地址。需要改地址时，复制 `frontend/.env.example` 为只留在本机的 `frontend/.env.local`。不要提交 `.env` 或 `.env.local`。

`VITE_ENABLE_LOCAL_ACCOUNTS` 在示例配置里是 `false`。只有开发构建（`import.meta.env.DEV`）、这个开关为 `true`、并且 `VITE_CHAIN_ID=31337` 时，才会注册 `frontend/src/wallet/localAccounts.js` 里的 Hardhat 公开演示账户。生产构建不会把这些账户打进去。那个文件只有文档中公开的本地私钥。

## 运行合约测试和后端

在仓库根目录：

```bash
npm install
npm test
npm run backend
```

根目录 `.env.example` 里的 `PRIVATE_KEY` 是空的。复制成 `.env` 之后再在本机填写，不要提交。本地测试要显式写 `X_CLIENT_MODE=mock`。测试网后端示例见 `backend/base-sepolia.env.example`，用 `npm run backend:base-sepolia` 启动，同样不访问 X。

`npm run local:setup` 会写 `frontend/.env.local`，合约地址变量名是 `VITE_XLOTTERY_ADDRESS`，和当前前端一致。这些脚本只写本地环境文件，不会替换 `frontend/src`。
