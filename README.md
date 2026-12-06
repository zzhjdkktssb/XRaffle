# XRaffle（XLottery）

XRaffle 是做在 X（原 Twitter）上的赠奖 / 抽奖工具，也叫 XLottery，做法接近微博抽奖：主办方发帖，满足条件的人参与，到点开奖。

它现在是 **Base Sepolia 上的测试网原型**。用来减少「主办方拿了互动就跑路」。它不是 X 或 xAI 的产品。

## 为什么做这个

X 上有太多虚假抽奖。主办方不发奖，或者暗箱操作，却吸引了大量本不该发生的转发、点赞、关注。这些互动是空的，浪费了用户的注意力，也占用了平台的资源。

XRaffle 用两件事对付这个问题：主办方必须把宣称奖金的 100% 以稳定币质押进合约，作为交付保障；开奖用链上可以核对的随机数，主办方不能自己指定中奖者。真实的抽奖可以被验证，虚假的抽奖无利可图。

## 项目是做什么的

参与的人不用付钱，也不用质押。要先把钱放进来的是主办方。

主办方在 X 上发出抽奖帖，再到这里创建一场活动，并把声明的奖金 **全额** 锁进合约。钱在合约里，不在主办方自己的钱包里。中奖的人自己从合约领取自己的那一份，主办方不能改金额，也不能指定打给谁。还没被领走的部分，要等 **争议窗口和领取期都结束**，并且没有未处理的争议，主办方才能取回。

谁中奖不由主办方点名。报名结束后，授权的后端把参与者名单做成一棵默克尔树，只把树根写上链。在挑战期内，其他人可以缴纳保证金，对这份名单提出质疑；质疑还没处理时，开奖会停住。开奖随机数来自 Chainlink VRF v2.5。中奖名次由这一个随机数在链上算出来，再对照名单里的位置。任何人都可以提交对应的证明，证明对不上就写不进中奖名单。

能进名单的，应当是真实的 X 蓝V账号。后端看的是用户 **自己登录之后**，官方接口返回的付费订阅类型（Basic、Premium、PremiumPlus），不把主页上的认证标记当成资格。同一个钱包只保留一条。关注等额外条件，可以按这场活动的规则在链下核对。官方 X API 的读取和登录已经写进后端，并用模拟数据测过；**还没有用真实的 X 开发者凭证对线上接口跑过**。网页上的「用 X 登录」目前是关着的。浏览器里的资格勾选只留在这台电脑上，不会被当成已经通过验证。

觉得名单或发奖有问题的人，可以在窗口里押一笔保证金发起争议。争议由合约里的理事会处理，结果可以是驳回、用质押补偿、罚没或退回剩余资金。锁进合约的是主办方的钱。测试网上的理事会仍是部署时的默认设置，还不是一套分散的治理。

## 测试网上的合约

当前部署在 **Base Sepolia**（链 ID `84532`）。源码已在 Basescan 验证。

- XLottery 合约：`0x46C04AfDCbae97645B56Cf71EC71aa7E8b20fAa1`  
  https://sepolia.basescan.org/address/0x46C04AfDCbae97645B56Cf71EC71aa7E8b20fAa1#code
- XLotteryLogic 库：`0x5EDecD51462b075905E1438E345D51bbC64bab5F`  
  开奖、领取、争议和挑战的具体记账在这个库里，由 XLottery 调用。
- 测试网质押币是 Mock USDC：`0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448`  
  符号 `mUSDC`，6 位小数，名字是 “Mock USDC (Base Sepolia demo)”。任何人都可以增发。它不是主网 USDC，也不能当成真钱。

更早的合约 `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB` 是 **旧版已弃用**。仓库里的前端默认地址、`frontend/.env.example` 和 `backend/base-sepolia.env.example` 仍写着它。看当前部署时，请在不提交的本地环境文件里改成上面的新地址。

合约源码里的默认时间：挑战期 24 小时（最短 1 小时），争议窗口 7 天（最短 72 小时），领取期 7 天（最短 1 天）。链上如果被改过，以链上读数为准。部署和 VRF 的更细步骤见 `DEPLOY.md`。

## 快速开始

在仓库根目录：

```bash
npm install
npx hardhat test
```

`npm test` 和 `npx hardhat test` 是同一条测试。

前端是 Vite + React，开发服务器端口 `43127`：

```bash
cd frontend
npm install
npm run dev
```

也可以在根目录执行 `npm run frontend:dev`。不创建环境文件也能打开页面，但默认连的是上面标为旧版已弃用的合约。要连当前部署，把 `frontend/.env.example` 复制成只留在本机的 `frontend/.env.local`（不要提交），设置：

- `VITE_XLOTTERY_ADDRESS=0x46C04AfDCbae97645B56Cf71EC71aa7E8b20fAa1`
- `VITE_STAKE_TOKEN_ADDRESS=0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448`
- `VITE_ENABLE_LOCAL_ACCOUNTS=false`

后端：

```bash
npm run backend
```

本地 `.env` 里需要 `BACKEND_PRIVATE_KEY` 和 `LOTTERY_ADDRESS`（填当前合约），并显式写出 `X_CLIENT_MODE`。未设置时，后端不会改用模拟数据，也不会去请求 X。本地测试用 `X_CLIENT_MODE=mock`。变量名见 `backend.env.example`，把密钥只写在本机，不要提交。

`npm run backend:base-sepolia` 会读 `backend/.env`。示例文件里的合约地址仍是旧版已弃用的那个，复制后请改成当前地址。没有真实 Bearer 时保持 `X_CLIENT_MODE=mock`。

只在本机走通一遍、不需要 X 凭证或测试网 ETH 时：在根目录执行 `npm run local:frontend`（会起本地节点并写入 `frontend/.env.local`），再执行 `npm run frontend:dev`。质押之后可以执行 `npm run local:demo`。

## 项目状态与免责声明

- 这是测试网原型，供试用和审阅。尚未经过第三方安全审计。`internal-security-review.md` 只是内部记录。
- 尚未部署到主网，不能当作生产系统或真钱抽奖使用。
- X 和 xAI 没有批准或背书这个项目。
- 官方 X API（读取互动、OAuth 登录、按订阅类型筛选）已经实现，并用模拟响应做过测试。还没有用真实开发者凭证对 `api.x.com` 做过线上调用。
- 测试网锁住的是可增发的 Mock USDC。
- 页面不会代替用户点赞、关注或转发。

## 仓库里有什么

- `contracts/`：`XLottery.sol`、`XLotteryLogic.sol`，以及测试用的 `MockERC20.sol`、`MockVRFCoordinator.sol`。
- `backend/`、`backend-index.js`：名单、钱包绑定和 X API 客户端。
- `frontend/`：当前的中文界面（浏览、创建、质押、活动详情）。
- `test/`：Hardhat 测试，覆盖合约、后端和 X API 客户端的模拟。
- `scripts/`：部署、本地演示和测试网辅助脚本。
- 更长的说明在 `DEPLOY.md`、`X-API-integration-notes.md`。那些文档不是审计报告。

## 关于作者

作者没有编程背景。这个仓库里的代码，是 AI 助手 Grok 写的。作者用语音和聊天把需求和想法告诉 Grok，Grok 负责写代码、测试和部署。产品规则和每一条需求是作者设计的，并逐项确认过。

这是一个零代码背景的人，和 AI 一起做出来的项目。

作者的 X 账号：[@DwD99999](https://x.com/DwD99999)
