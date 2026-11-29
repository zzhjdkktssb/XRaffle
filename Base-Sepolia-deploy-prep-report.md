# Base Sepolia 部署准备报告

**日期**：2026-11-27（Asia/Shanghai，UTC+8）  
**范围**：按你的要求，本轮没有在 Base Sepolia 上部署，也没有查找或使用私钥、RPC Key 或已充值账户。脚本已改好，供你明天用自己的测试钱包执行。

## 结论

- **未进行 Base Sepolia 测试网部署。**
- 部署脚本和 Hardhat 配置已整理为可在 Base Sepolia 使用的形态：填写 `.env` 中的 `PRIVATE_KEY` 和 `SUBSCRIPTION_ID` 后，即可运行 `npx hardhat run scripts/deploy.js --network baseSepolia`。
- **关键阻塞**：当前 `XLottery.sol` 使用 Chainlink **VRF v2**（`VRFConsumerBaseV2`）。官方文档只公布 Base Sepolia 的 **VRF v2.5** Coordinator 与 Key Hash。两者的 `requestRandomWords` 签名和订阅 ID 类型不同，现有合约直接指向该 Coordinator 后，`requestDraw` 无法按预期履约。建议先按官方迁移文档改到 `VRFConsumerBaseV2Plus`，再上测试网。
- 本地 Hardhat 测试套件 **3 个用例全部通过**；本地部署脚本也已跑通（临时网络，关闭后地址失效）。

## 官方 Base Sepolia VRF 参数

合约当前导入的是 `VRFConsumerBaseV2` / `VRFCoordinatorV2Interface`（VRF v2 API）。查阅时（2026-11-27）：

- https://docs.chain.link/vrf/v2/subscription/supported-networks 返回 **404**，因此**没有**可引用的官方 VRF v2 Base Sepolia Coordinator 或 Key Hash，本报告也不编造这类参数。
- 官方仍在维护的是 VRF v2.5 网络表：https://docs.chain.link/vrf/v2-5/supported-networks
- 官方说明 VRF v2 将于 **2026-11-30** 停止履约：同一页的提示，以及 https://docs.chain.link/vrf/v2-5/migration-from-v2

### 官方 VRF v2.5 参数（供迁移后的合约使用）

来源：https://docs.chain.link/vrf/v2-5/supported-networks （2026-11-27 查阅）

| 项目 | 值 |
|------|-----|
| VRF Coordinator | `0x5C210eF41CD1a72de73bF76eC39637bB0d3d7BEE` |
| 30 gwei Key Hash | `0x9e1344a1247c8a1785d0a4681a27152bffdb43666ae5bf7d14d24a5efd44bf71` |
| LINK Token | `0xE4aB69C077896252FAFBD49EFD26B5D171A32410` |
| 最低 / 最高确认数 | 0 / 200（合约当前 `requestConfirmations = 3`，在范围内） |
| 最大 Gas Limit | 2,500,000 |
| 订阅管理 | https://vrf.chain.link/base-sepolia |
| 创建与充值步骤 | https://docs.chain.link/vrf/v2-5/subscription/create-manage |

旧 `deploy.js` 注释里曾有一个以 `c0c0c0c0c0c0` 结尾的 Key Hash，并标明是「示例」。那不是官方值，已删除，改为上表中的官方 30 gwei Key Hash。Coordinator 地址与官方一致，予以保留。

VRF v2.5 与当前合约的主要差异（https://docs.chain.link/vrf/v2-5/migration-from-v2）：

- 基类改为 `VRFConsumerBaseV2Plus`
- 订阅 ID 从 `uint64` 改为 `uint256`
- `requestRandomWords` 改为传入 `VRFV2PlusClient.RandomWordsRequest` 结构体，并设置 `extraArgs`（可用 LINK 或原生 ETH 付费）

## 脚本与配置改动

1. 整理为标准 Hardhat 目录：`contracts/`、`scripts/`、`test/`。根目录旧 `deploy.js` 已移除，改由 `scripts/deploy.js` 承担部署。
2. 新增测试所需的 `contracts/MockERC20.sol`（原 `XLottery.test.js` 已引用该合约，但仓库中没有源文件，测试无法编译）。
3. 新增 `package.json`、`.gitignore`（忽略 `.env`、`node_modules`、`artifacts`、`cache`）。
4. 更新 `hardhat.config.js`：只有设置了 `PRIVATE_KEY` 时才挂部署账户，去掉原先不安全的占位私钥；`baseSepolia` 默认 RPC 为官方 `https://sepolia.base.org`（chainId `84532`）。
5. 重写 `scripts/deploy.js`：
   - 写入上述官方 v2.5 Coordinator / Key Hash / LINK，并注明文档来源与版本不兼容警告；
   - 本地网络自动部署 `MockVRFCoordinator` 和 Mock USDC；
   - 测试网若缺少 `SUBSCRIPTION_ID`（以及非 Base Sepolia 时缺少 Coordinator / Key Hash）会直接退出，不再静默使用订阅 ID `1`。
6. 更新 `.env.example` 与 `DEPLOY.md`（完整测试网操作说明）。

未改 `XLottery.sol` 的业务逻辑。编译时有一处原有警告：`fulfillRandomWords` 的 `randomWords` 参数未使用。

## 本地 Hardhat 测试结果

在本机执行 `npx hardhat test`：**3 passing（595ms）**。

| 用例 | 结果 |
|------|------|
| Should create a lottery | 通过 |
| Should stake and activate | 通过（`createLottery` 后 `stakeForLottery`，状态变为 Staked） |
| Should request VRF, receive callback, and set winners | 通过（含 submitParticipantsRoot、lockSnapshot、requestDraw、Mock VRF 回调、setWinners） |

为使测试能运行，本轮补上了缺失的 `MockERC20`，并安装了 Hardhat、OpenZeppelin、Chainlink 等依赖。合约逻辑本身未为测试而改写。

另执行了 `npx hardhat run scripts/deploy.js --network hardhat`，在 **Hardhat 临时本地网络** 上部署成功。下列地址和交易哈希只属于那一次本地进程，网络退出后即失效，**不是** Base Sepolia 上的部署。

| 项目 | 值 |
|------|-----|
| 网络 | Hardhat，chainId 31337 |
| 部署账户 | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266`（Hardhat 默认账户 0） |
| MockVRFCoordinator | `0x5FbDB2315678afecb367f032d93F642f64180aa3` |
| Mock USDC | `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` |
| XLottery | `0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0` |
| 本地部署交易哈希 | `0x00535abe68c4fc4fd9997f7936634e07902f3c961ab33c7cf4ecf5412476e9af` |

## 测试网部署指南（供明天自行操作）

更完整的步骤也写在仓库的 `DEPLOY.md`。

### 1. 创建 MetaMask 测试钱包

1. 安装 MetaMask：https://metamask.io/
2. 新建一个仅用于测试网的账户，不要使用持有主网资产的账户导出私钥。
3. 按官方网络信息添加 Base Sepolia：https://docs.base.org/get-started/connect-to-base
   - RPC：`https://sepolia.base.org`
   - Chain ID：`84532`
   - 货币符号：ETH
   - 浏览器：https://sepolia.basescan.org
4. 导出该测试账户私钥，只写入本地 `.env` 的 `PRIVATE_KEY`，不要发给他人或提交到 git。

### 2. 领取测试 ETH、LINK、USDC

测试 ETH 用于支付 gas。官方水龙头列表：https://docs.base.org/get-started/get-funds

- Coinbase Developer Platform：https://portal.cdp.coinbase.com/onchain-tools/faucet
- Alchemy：https://www.alchemy.com/faucets/base-sepolia
- QuickNode：https://faucet.quicknode.com/base/sepolia
- thirdweb：https://thirdweb.com/base-sepolia-testnet
- Chainlink（测试 ETH 与测试 LINK）：https://faucets.chain.link/base-sepolia
- 测试 USDC（Circle，选择 Base Sepolia）：https://faucet.circle.com

水龙头通常有 24 小时领取限制。若一个不可用，换列表中的另一个。

### 3. 创建并充值 VRF 订阅、添加 Consumer

步骤摘自 https://docs.chain.link/vrf/v2-5/subscription/create-manage ：

1. 打开 https://vrf.chain.link/base-sepolia ，连接钱包，点击 Create subscription。
2. 在 My Subscriptions 中点进新的 Subscription ID，把该 ID 写入 `.env` 的 `SUBSCRIPTION_ID`。
3. 从 https://faucets.chain.link/base-sepolia 领取测试 LINK，再在订阅页选择 Actions → Fund subscription。v2.5 也可用原生 ETH 付费，迁移合约时需在 `extraArgs` 中设置 `nativePayment`。
4. **先部署合约，再添加 Consumer**：部署完成后，在订阅详情页选择 Add Consumer，填入 `XLottery` 地址。

### 4. 部署命令

```bash
cp .env.example .env
# 编辑 .env，填写 PRIVATE_KEY 和 SUBSCRIPTION_ID
# VRF_COORDINATOR 与 KEY_HASH 已预填官方 v2.5 值

npm install
npx hardhat compile
npx hardhat test
npx hardhat run scripts/deploy.js --network baseSepolia
```

记录输出中的合约地址和交易哈希，可在 https://sepolia.basescan.org 查看。

### 5. 部署后验证

1. 确认订阅已充值，且合约已添加为 Consumer。
2. 用部署账户调用 `setAuthorizedBackend(后端地址, true)`。
3. 如需缩短测试等待，可调用 `setChallengePeriod`（默认 24 小时）。
4. 最小流程（`requestDraw` 的官方履约需要合约已迁移到 VRF v2.5）：
   - `createLottery`
   - `stakeForLottery`（100% 质押，金额等于 `prizeValue`）
   - `submitParticipantsRoot`（仅授权后端）
   - 挑战期结束后 `lockSnapshot`
   - `drawTime` 到达后 `requestDraw`
   - 等待 VRF 回调，状态变为 Drawn，再由授权后端调用 `setWinners`
5. 用 `getLottery` / `getWinners` 或区块浏览器事件核对结果。

## 明天需要你准备的材料

- 一个仅用于测试网的钱包私钥（写入本地 `.env`，不要发给我或提交仓库）
- 该账户在 Base Sepolia 上的测试 ETH（付 gas）
- 测试 LINK（充值 VRF 订阅；若迁移后改用原生 ETH 付费，则按订阅余额准备测试 ETH）
- 在 https://vrf.chain.link/base-sepolia 创建订阅后得到的 `SUBSCRIPTION_ID`
- 建议先完成合约到 VRF v2.5 的迁移，再部署并跑 `requestDraw`
- 测试用稳定币（可用 Circle 水龙头的 Base Sepolia USDC）进行质押流程
- 可选：Basescan API Key，用于合约验证

本轮没有、也不会请你现在提供私钥。
