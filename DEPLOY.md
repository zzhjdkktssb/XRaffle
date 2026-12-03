# XLottery 部署说明（Base Sepolia 准备）

当前仓库已配置好 Hardhat 本地网络与 Base Sepolia 网络。本说明供你稍后用自己的测试钱包执行测试网部署。此处不会也不应写入私钥。

## VRF 版本：已迁移到 v2.5

`XLottery.sol` 已改为继承 `VRFConsumerBaseV2Plus`，按官方 VRF v2.5 方式请求随机数：`s_vrfCoordinator.requestRandomWords(VRFV2PlusClient.RandomWordsRequest({...}))`。订阅 ID 类型为 `uint256`。`extraArgs` 中的 `nativePayment` 默认为 `false`（用 LINK 付费）；部署后可由 owner 调用 `setNativePayment(true)` 改为用原生 ETH 付费。

参考：

- https://docs.chain.link/vrf/v2-5/supported-networks
- https://docs.chain.link/vrf/v2-5/migration-from-v2
- https://docs.chain.link/vrf/v2-5/subscription/create-manage

下面的 Coordinator / Key Hash 是官方 Base Sepolia VRF v2.5 参数（2026-11-28 再核实）。上测试网前仍需：创建并充值订阅、把合约添加为 Consumer，并备有测试 ETH（gas）和测试 LINK（或原生余额，若开启 nativePayment）。

## 本地编译与测试

```bash
cd /path/to/x-lottery
npm install
npx hardhat compile
npx hardhat test
npx hardhat run scripts/deploy.js --network hardhat
```

本地部署脚本会自动部署官方风格的 VRF v2.5 `MockVRFCoordinator`、创建并充值模拟订阅、添加 Consumer，以及部署 `Mock USDC`，不需要私钥。

完整本地演示（不需要 X API / 测试网 ETH）见 `frontend/README.md`。常用命令：`npm run local:frontend`，然后 `npm run frontend:dev`，质押后可 `npm run local:demo`。不要把根目录 `.env` 复制到 `frontend/`。


## Base Sepolia 官方 VRF v2.5 参数

来源：https://docs.chain.link/vrf/v2-5/supported-networks （2026-11-28 再核实）

| 项目 | 值 |
|------|-----|
| VRF Coordinator | `0x5C210eF41CD1a72de73bF76eC39637bB0d3d7BEE` |
| 30 gwei Key Hash | `0x9e1344a1247c8a1785d0a4681a27152bffdb43666ae5bf7d14d24a5efd44bf71` |
| LINK Token | `0xE4aB69C077896252FAFBD49EFD26B5D171A32410` |
| 最低确认数 / 最高确认数 | 0 / 200（合约当前 `requestConfirmations = 3`，在范围内） |

订阅管理：https://vrf.chain.link/base-sepolia  
创建与充值步骤：https://docs.chain.link/vrf/v2-5/subscription/create-manage

## 测试网部署步骤（需你提供测试账户）

### 1. 创建 MetaMask 测试钱包

1. 安装 MetaMask：https://metamask.io/
2. 新建钱包，或新建一个仅用于测试网的账户。不要使用持有主网资产的账户来导出私钥。
3. 按官方网络信息手动添加 Base Sepolia（https://docs.base.org/get-started/connect-to-base）：
   - 网络名称：Base Sepolia
   - RPC：`https://sepolia.base.org`
   - Chain ID：`84532`
   - 货币符号：ETH
   - 浏览器：https://sepolia.basescan.org
4. 在 MetaMask 中导出该测试账户私钥，只写入本地 `.env` 的 `PRIVATE_KEY`，不要发给他人或写入仓库。

### 2. 领取 Base Sepolia 测试 ETH（以及测试 LINK / USDC）

测试 ETH 用于支付 gas。官方整理的水龙头列表：https://docs.base.org/get-started/get-funds

常用入口（均已在该官方页面列出，或为 Chainlink 官方水龙头）：

- Coinbase Developer Platform：https://portal.cdp.coinbase.com/onchain-tools/faucet
- Alchemy：https://www.alchemy.com/faucets/base-sepolia
- QuickNode：https://faucet.quicknode.com/base/sepolia
- thirdweb：https://thirdweb.com/base-sepolia-testnet
- Chainlink（测试 ETH 与测试 LINK）：https://faucets.chain.link/base-sepolia
- 测试 USDC（Circle，选择 Base Sepolia）：https://faucet.circle.com

水龙头通常有 24 小时领取限制。若一个不可用，换列表中的另一个。

### 3. 创建并充值 Chainlink VRF 订阅

步骤摘自 https://docs.chain.link/vrf/v2-5/subscription/create-manage ：

1. 打开 https://vrf.chain.link/base-sepolia（也可从 https://vrf.chain.link/ 进入后选择 Base Sepolia），连接钱包，点击 **Create subscription**。
2. 创建成功后回到 **My Subscriptions**，点进新的 Subscription ID。
3. 用 https://faucets.chain.link/base-sepolia 领取测试 LINK，然后在订阅页选择 **Actions → Fund subscription**，资产选 LINK，输入金额并确认。也可以用原生 ETH 余额付费（v2.5 支持）。默认用 LINK；若要用原生 ETH，部署后调用 `setNativePayment(true)`。
4. **先部署合约，再添加 Consumer**：部署完成后，在订阅详情页选择 **Add Consumer**，填入 `XLottery` 合约地址并确认。

部署脚本在 `SUBSCRIPTION_ID` 未填写时会拒绝在测试网部署，避免用错误的默认订阅 ID。

### 4. 配置环境并部署

```bash
cp .env.example .env
# 编辑 .env：填写 PRIVATE_KEY 和 SUBSCRIPTION_ID
# VRF_COORDINATOR 与 KEY_HASH 已预填官方 Base Sepolia v2.5 值，一般无需改

npm install
npx hardhat run scripts/deploy.js --network baseSepolia
```

记录输出中的合约地址和部署交易哈希，稍后可在 https://sepolia.basescan.org 查看。

### 5. 部署后验证步骤

1. 在 VRF 订阅中把合约添加为 Consumer，并确认订阅已充值。
2. 用部署账户调用 `setAuthorizedBackend(后端地址, true)`。
3. 如需缩短测试等待，可调用 `setChallengePeriod`（默认挑战期为 24 小时）。
4. 最小链上流程：
   - `createLottery` 或原子的 `createAndStake`。`xPostId` 必须是 1 到 19 位数字，`stakeToken` 必须在白名单里，`winnerCount` 为 1 到 100。也可以先 `approve` 再 `stakeForLottery`。
   - 报名结束（`drawTime`）之后，被授权后端调用 `submitParticipantsRoot(lotteryId, root, participantCount, rosterURI, rosterHash)`。叶子是 `keccak256(keccak256(abi.encode(index, account)))`。
   - 挑战期内可以 `challengeRoot`。挑战期结束且没有未处理挑战时，任何人都可以 `lockSnapshot`。
   - `requestDraw` 在快照锁定且开奖时间已到之后是无许可的。
   - Chainlink 回调后，状态变为 `Drawn`（4）。中奖下标由 `lotteryRandomWord` 和 `participantCount` 在链上决定。任何人都可以 `setWinnersWithProofs`，证明必须对上这些下标。
   - 中奖者自己调用 `claim(lotteryId)` 领取固定份额。第一名额外领取余数。举办方不能指定转账金额。
5. 用 `getLottery` / `getWinners` 核对状态，或在区块浏览器查看对应事件。

## 常见网络信息

| 网络 | Chain ID | 官方 RPC | 浏览器 |
|------|----------|----------|--------|
| Base Sepolia | 84532 | https://sepolia.base.org | https://sepolia.basescan.org |

## 前端最小原型

本地界面说明见 `frontend/README.md`。在仓库根目录执行 `npm run local:node`、`npm run local:setup`，再执行 `npm run frontend:dev`。不要把根目录 `.env` 复制到 frontend。

## 测试网现状与上线准备（2026-11-29）

Base Sepolia 合约已部署，演示流程与当前**非生产**窗口见 `Base-Sepolia-deploy-report.md`。前端指向测试网时不要复制根目录 `.env`。后端默认为 mock X（`npm run backend:base-sepolia`）；真实 Bearer 以后写入 `backend/.env`。生产默认值与 owner 操作见 `PRODUCTION-RUNBOOK.md`。内部审阅（**不是第三方审计**）见 `internal-security-review.md` 与 `audit-prep-brief.md`。
