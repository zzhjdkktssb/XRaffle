# Base Sepolia XLottery 部署报告

**时间**：2026-11-29（Asia/Shanghai，UTC+8）  
**网络**：Base Sepolia，chain ID `84532`  
**RPC**：`https://sepolia.base.org`（官方公共节点，本轮 Hardhat 调用未遇到 403）  
**结果**：部署与 VRF v2.5 配置成功。以下地址与交易哈希均已在链上复核（`eth_getCode` / 合约只读调用 / 交易回执 `status=success`）。未编造任何参数。

## 合约与账户

| 项目 | 值 |
|------|-----|
| XLottery | `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB` |
| 部署者（owner） | `0xb3124eea2a0dCcD4aeF624185Fea7F615b652435` |
| 字节码 | 已存在，21078 bytes |
| 区块浏览器 | https://sepolia.basescan.org/address/0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB |

链上读取核对：`owner()` 为部署者；`s_vrfCoordinator()`、`keyHash()`、`subscriptionId()` 与下表一致；`nativePayment()` 为 `true`。

未改动合约默认业务参数（理事会、保证金、挑战期/时间锁、中奖证明等）。构造函数仅写入官方 Coordinator、真实订阅 ID 与官方 30 gwei Key Hash。`guardian` / `treasury` / 1-of-1 council 为当前构造函数默认（部署者）。

## 交易哈希

所有交易均由部署者发出，回执成功。时间戳已从区块时间（Unix UTC）转换到 Asia/Shanghai。

| 步骤 | 交易哈希 | Nonce | 区块 | 时间（Asia/Shanghai） | Gas used |
|------|----------|-------|------|------------------------|----------|
| 创建 VRF 订阅 | `0xbb94ccdf074f4a00126cff555ce4ff0d9fe480accc92425d1f9fb0b0e4f62af7` | 0 | 64884103 | 2026-11-29 04:44:49 CST | 109806 |
| 向订阅充值 0.05 ETH（原生） | `0x90009467f29c0a03c8f762dd3c339afb312fb42952e4c0cfaf031d44842e6dcf` | 1 | 64884109 | 2026-11-29 04:44:50 CST | 56137 |
| 部署 XLottery | `0x05e4b2e26d2ca21deef582a272a022d9e6dddfd9643bab24be78fe84f10cb52b` | 2 | 64884194 | 2026-11-29 04:45:07 CST | 4969280 |
| 添加 Consumer | `0x7da119f044bafa1e39272f712f7aa86e7898ddeaaf8400f0bba1b31dc1a55af4` | 3 | 64884290 | 2026-11-29 04:45:26 CST | 95278 |
| `setNativePayment(true)` | `0x0a0a62c2227fe5ba88756c3e00b3e93875585d9893bc1ee9f6eb0ce80851532a` | 4 | 64884294 | 2026-11-29 04:45:27 CST | 28864 |

部署交易的 `contractAddress` 与上表 XLottery 地址一致。

## Chainlink VRF v2.5

来源：https://docs.chain.link/vrf/v2-5/supported-networks  
订阅管理：https://vrf.chain.link/base-sepolia

| 项目 | 值 |
|------|-----|
| Coordinator | `0x5C210eF41CD1a72de73bF76eC39637bB0d3d7BEE` |
| 30 gwei Key Hash | `0x9e1344a1247c8a1785d0a4681a27152bffdb43666ae5bf7d14d24a5efd44bf71` |
| Subscription ID | `1379759898207141505239779560247566549025885036972932604484898830950630761658` |
| 订阅 owner | `0xb3124eea2a0dCcD4aeF624185Fea7F615b652435` |
| 订阅 LINK 余额 | 0 |
| 订阅原生余额 | 0.05 ETH |
| Consumers | `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB` |
| `nativePayment` | `true` |
| 请求计数 | 0 |

`.env` 中原先 `SUBSCRIPTION_ID` 为空，且部署者 nonce 为 0（此前无交易），因此新建了订阅，而不是复用已有订阅。付费方式为原生 ETH（`fundSubscriptionWithNative`），未购买或领取 LINK。

## 部署者余额

| 项目 | 值 |
|------|-----|
| 开始 | 0.15 ETH（nonce 0） |
| 结束后 | **0.09994069805011802 ETH**（wei: 99940698050118020，nonce 5） |
| 订阅内锁定 | 0.05 ETH |
| Gas 合计约 | 0.000059 ETH（Base Sepolia 费率很低） |

已保留超过约 0.04 ETH 的 gas 余量，可供后续测试交易（例如 `setAuthorizedBackend`、创建抽奖等）。未触碰用户钱包 `0xAAF0D6717409045d94e47C7ca25Be9e58b951b1C`。

## 前端

已更新 `frontend/.env.local`（仅合约地址、RPC、chain ID 及相关开关，**不含私钥**）：

- `VITE_CHAIN_ID=84532`
- `VITE_RPC_URL=https://sepolia.base.org`
- `VITE_LOTTERY_ADDRESS=0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB`
- `VITE_STAKE_TOKEN_ADDRESS=`（本轮未部署测试 USDC，故留空；原先本地 Hardhat 地址已去掉）
- `VITE_ENABLE_LOCAL_ACCOUNTS=false`

已执行 `npm run sync:abi`，将当前 ABI 同步到 `frontend/src/abi/XLottery.json` 与 `MockERC20.json`。根目录 `.env` 未被复制到 frontend。`.env` 权限仍为 `0600`。

## 源码验证（2026-11-29，Asia/Shanghai）

验证**不需要钱包签名或验证码**，也未使用用户钱包或任何私钥。构造参数已对照部署交易输入、`scripts/deploy.js` 与链上读取，三者一致：

- `_vrfCoordinator`: `0x5C210eF41CD1a72de73bF76eC39637bB0d3d7BEE`
- `_subscriptionId`: `1379759898207141505239779560247566549025885036972932604484898830950630761658`
- `_keyHash`: `0x9e1344a1247c8a1785d0a4681a27152bffdb43666ae5bf7d14d24a5efd44bf71`

编译设置与部署一致：solc `0.8.20+commit.a1b79de6`，optimizer enabled、runs 200，evmVersion `paris`。

### Sourcify：已验证（exact match）

`@nomicfoundation/hardhat-verify@2.1.4`（与 Hardhat 2.30 兼容的版本）调用的仍是 **Sourcify API v1**。官方已于 2026-07-07 关闭 v1，命令失败，错误为：

`Failed to send contract verification request. Endpoint URL: https://sourcify.dev/server/check-all-by-addresses?... Status code: 404 ... "API v1 is removed. Use API v2."`

随后改用官方 **Sourcify API v2**（无需 API key）提交 Hardhat build-info 中的 Standard JSON Input，并附上部署交易哈希。结果：

- Job ID: `40744de1-2d60-46a9-b838-ccdfe86b021f`
- 完成时间：2026-11-28T20:52:18Z（**2026-11-29 04:52:18 CST，Asia/Shanghai**）
- `match` / `creationMatch` / `runtimeMatch`: 均为 `exact_match`
- matchId: `60182097`

已在线复核的源码页（页面标题/描述含 XLottery、Verified、exact match、0.8.20）：

- https://repo.sourcify.dev/84532/0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB
- API：https://sourcify.dev/server/v2/contract/84532/0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB

### Blockscout：已验证（fully verified）

Sourcify 完成 exact match 后，源码也被 Base Sepolia Blockscout 收录。API 显示 `is_verified=true`、`is_fully_verified=true`（经由 Verifier Alliance / eth-bytecode-db；`is_verified_via_sourcify=false`）。编译设置、构造参数与部署一致。链上合约页：

- https://base-sepolia.blockscout.com/address/0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB?tab=contract

Blockscout 记录的验证时间：2026-11-28T20:53:01Z（**2026-11-29 04:53:01 CST，Asia/Shanghai**）。

### Basescan / Etherscan：已验证

2026-11-29（Asia/Shanghai）已通过 Etherscan API v2（`chainid=84532`）提交并验证成功。Hardhat 回报成功后，又用 `getsourcecode` 复核：`status=1`，合约名为 `XLottery`，编译器 `v0.8.20+commit.a1b79de6`，optimizer 开启、200 runs，EVM `paris`，源码非空。

合约源码页：https://sepolia.basescan.org/address/0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB#code

API 密钥仅保存在根目录 `.env`（权限 0600），未写入前端或本报告。因密钥曾出现在聊天中，建议在 Etherscan 上作废并更换。Hardhat 自带 Sourcify 插件本轮仍因 API v1 已关闭返回 404，不影响此前 Sourcify exact match，也不影响本次 Basescan 验证。

## 未完成 / 注意事项

- Sourcify、Blockscout 与 Basescan 源码均已验证通过。
- 测试网授权后端、Mock USDC、缩短窗口、以及抽奖 0 的完整开奖流程，见文末「测试网就绪补充」。这些**不是**生产配置。
- 仍需外部完成、本次无法代替的事项：真实 X API Bearer；用户侧签名（绑定钱包、用用户钱包组织/争议等）；独立第三方审计（内部审阅不算）；主网密钥与主网部署。

## 问题与处理

部署本身无阻塞。官方 RPC 可用，无需改 User-Agent。构造函数要求先有订阅 ID，已先创建并充值再执行 `npm run deploy:base-sepolia`。合约默认 `nativePayment = false`，部署后已成功调用 `setNativePayment(true)`。

源码验证：Hardhat 自带的 Sourcify 插件仍走已关闭的 API v1，此前已改用官方 Sourcify API v2 完成 exact match。Basescan 已于 2026-11-29 通过 Etherscan API v2 验证成功。


## 测试网就绪补充（2026-11-29，Asia/Shanghai）

本段记录演示配置与同一天走通的链上流程。**这些设置不是生产默认值，合约也尚未经过独立第三方审计。** 内部审阅见 `internal-security-review.md`，给审计公司的材料见 `audit-prep-brief.md`，上线参数见 `PRODUCTION-RUNBOOK.md`。Grok / 本机器人不能被表述为第三方审计方。

### 代币与权限

| 项目 | 值 | 交易 |
|------|-----|------|
| Mock USDC（演示，可任意 mint，6 位小数） | `0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448` | `0xd7d03860345f6f8e997ae4a62ace101e5faac02c642636db99db87aaa6df2adb` |
| 向部署者铸造 1,000,000 mUSDC | | `0xd290407869e30ce7550f53ef98673a60c30a2d8883c9cf31de32431fdf7b8cad` |
| 向用户地址铸造 10,000 mUSDC（仅方便其日后使用，本轮未用其私钥） | `0xAAF0D6717409045d94e47C7ca25Be9e58b951b1C` | `0xf1c4494fcfe8db6ab33796778fa6c690edf3f289977d1ab6c8424c0d9b9114d8` |
| 官方 USDC | `0x036CbD53842c5426634e7929541eC2318f3dCF7e` | 部署者余额为 0，无法铸造，故未使用 |
| `setAuthorizedBackend(部署者, true)` | `0xb3124eea2a0dCcD4aeF624185Fea7F615b652435` | `0xcaeb80fac8092f3f2c1f5554dc57c2addacaad3c2d71ff6b9345d3f94399b41b` |

前端 `frontend/.env.local` 仅增加了 `VITE_STAKE_TOKEN_ADDRESS`（以及既有的合约地址 / RPC / chain ID），**不含私钥**。后端示例见 `backend/base-sepolia.env.example`，以 mock X 模式运行：`npm run backend:base-sepolia`。真实 Bearer 以后放进已 gitignore 的 `backend/.env`，设 `X_CLIENT_MODE=live`。

### 测试网专用窗口（相对部署时默认值）

| 参数 | 部署时默认 | 演示后 | 交易 |
|------|------------|--------|------|
| `challengePeriod` | 86400（24h） | **30 秒** | `0x25f863ff7499cad8e511a3db324c67f3cfb0d2418276754731c3bd76349aa1ed` |
| `disputeWindow` | 604800（7d） | **3600（1 小时）** | `0x4b1e16411c8669e3e070bf076c19c19920b799c1f7ba1db341bde536f9587498` |
| `disputeBondAmount` / `resolutionDelay` | 0 / 0 | 仍为 0 | 同上 `setDisputeParams` |
| `requireWinnerProofs` | false | **true** | `0xb238b01d4b2b909b49aa54f986352b4ac190f3af12218b738459eca0ae7719fd` |

未改动：`vrfFulfillmentTimeout`（7 天）、理事会 1-of-1、guardian、treasury、`callbackGasLimit`（200000）、`nativePayment`（true）。

### 演示抽奖 ID 0（模拟蓝 V，无真实 X API）

帖子 ID：`demo-post-base-sepolia-no-x-api`。合格地址为部署者加两个新生成的演示地址（只使用地址，未保存私钥）：`0xb3124eea2a0dCcD4aeF624185Fea7F615b652435`、`0x47E2F1b3F665bd8C6fDE65d9ac02169852fD1D0e`、`0xf0b671938EED70085A6bF3FF9f345d7B97859893`。Merkle 根：`0x185d77bb88880a92c3e19460f75e2ed097e55e3025f33af3ee9096a6195268a2`。奖品 / 质押：100 mUSDC。

| 步骤 | 时间（Asia/Shanghai） | 交易 |
|------|------------------------|------|
| createLottery | 约 05:51 CST | `0xa9a4396913e7f1042932b5c1cd5ed8c1f54054860b6e2e2ff5714d57a8a5438c` |
| approve | | `0x6de2f30381c278347b2783c94afb71b3b5b8cc6e82dd9537acaaca23f81e74c5` |
| stakeForLottery | | `0x233925a6509da83d6dac4d0b08eb4e9b6f9a2d688fa8d5d3bd2dfa80ff5746ad` |
| submitParticipantsRoot | 快照 2026-11-29 05:51:59 CST | `0x2249a29cd5ccec2a74a9f5cf465e994df1a9b4429265ce5439a6b8d4e03fb3b2` |
| lockSnapshot | 挑战期于 05:52:29 CST 结束 | `0x0576cd5648465582ba39252435a0223a49a2595d65f5b6fdb271b2803f03a82c` |
| requestDraw | drawTime 05:53:56 CST | `0xb7b461a7348f2b5e8cc7b96592c6d90e9276a8ebb41e5a72efb6a8c895992987` |
| VRF fulfillRandomWords | 05:54:00 CST，区块 64904857 | `0x12713c181f5c1ef0d1a05d3ec4c4c3b6fa6a6ffc95f34b6b195df36842907066` |
| setWinnersWithProofs | 05:54:45 CST，区块 64905083 | `0x1d1efe4e4c5f043754e736fecb17ceb03303fada7d1b712c3b828403efa7e8aa` |

- VRF request ID：`91189987387272621009418589187373502251862783108459918756356756065833678726681`
- 链上随机数：`112987341044695665979605896798618235712497919433886665065284002766477319357384`
- 中奖者（1 名，经 Merkle 证明）：`0xb3124eea2a0dCcD4aeF624185Fea7F615b652435`
- 流程已走到 **Drawn + 已 setWinners**。尚未 `markPrizesDistributed` / `refundStake`。测试网争议窗口约到 **2026-11-29 06:54:00 CST（Asia/Shanghai）**（从 VRF 履行时间起 1 小时）。
- 部署者余额约 **0.099921152288010756 ETH**（nonce 19）。用户钱包未被用来签名。

完整字段（无私钥）也写在 `data/base-sepolia-demo-flow.json`。
