# XLottery 上线运行手册（生产默认值）

本手册说明**以后**要把测试网合约（或未来的主网合约）从「演示配置」恢复/设置为生产默认值时，owner 需要做的事。

**当前 Base Sepolia 部署不是生产配置，不能按此状态上线。** 演示里已将挑战期改为 30 秒、争议窗口改为 1 小时，并把部署者设为授权后端。这些只为同一天走通流程。

本仓库的内部代码审阅**不是**独立第三方审计，也不能替代专业审计公司出具的报告。主网密钥与正式上线不在本次范围内。

## 已部署测试网（仅供对照）

| 项目 | 值 |
|------|-----|
| 网络 | Base Sepolia，chain ID 84532 |
| XLottery | `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB` |
| 当前 owner / 演示后端 | `0xb3124eea2a0dCcD4aeF624185Fea7F615b652435` |
| 演示质押代币（可任意 mint 的 Mock USDC） | `0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448` |
| 官方 Base Sepolia USDC（本轮未用于演示，部署者余额为 0） | `0x036CbD53842c5426634e7929541eC2318f3dCF7e` |
| 前端 | `frontend/.env.local`（无私钥） |
| 后端示例 | `backend/base-sepolia.env.example`；运行 `npm run backend:base-sepolia`（默认 `X_CLIENT_MODE=mock`） |

## 建议的生产默认值

在填写真实地址与债券数额之前，不要执行脚本。

| 参数 | 构造函数 / 部署时默认 | 当前测试网（演示后） | 建议生产值 |
|------|------------------------|----------------------|------------|
| `challengePeriod` | 24 hours | 30 seconds | **24 hours**（或更长） |
| `disputeWindow` | 7 days | 1 hour | **7 days**（或更长） |
| `disputeBondAmount` | 0 | 0 | 按产品决定的非零质押代币数量（防止无聊争议） |
| `resolutionDelay` | 0 | 0 | 建议至少 **24 hours** 时间锁 |
| `requireWinnerProofs` | false | **true**（演示已打开） | **保持 true** |
| `vrfFulfillmentTimeout` | 7 days | 7 days | 保持 ≥ 1 hour，建议 7 days |
| `nativePayment` | false → 部署后已设为 true | true | 按订阅资金选择；当前订阅用原生 ETH |
| `authorizedBackends` | 空，后改为部署者 | 部署者 | 专用后端地址；撤销测试用部署者（若不再使用） |
| `guardian` / `treasury` | 部署者 | 部署者 | 独立的运维/金库地址 |
| `council` / `councilThreshold` | 部署者 1-of-1 | 部署者 1-of-1 | 多人理事会与合理阈值（例如 2-of-3） |

`setChallengePeriod` 与 `setDisputeParams` **没有链上下限**。owner 密钥一旦泄露，可以把窗口改回 0。上线后应把 owner 迁到多签，并尽量减少再改窗口。

## 方式 A：准备好配置后跑脚本（推荐）

1. 复制 `launch-defaults.example.json` 为 `launch-defaults.json`（不要提交含真实运维地址的文件，若其中有密钥更不能提交）。
2. 填入真实的 `authorizedBackend`、`guardian`、`treasury`、`council`、`councilThreshold`、`disputeBondAmount`、`resolutionDelaySeconds`。零地址会被脚本拒绝。
3. 脚本要求挑战期和争议窗口都至少 24 小时，并会把 `requireWinnerProofs` 设为配置值（示例里是 `true`）。
4. 只在确认后执行：

```bash
APPLY_LAUNCH_DEFAULTS=YES LAUNCH_DEFAULTS_PATH=./launch-defaults.json \
  npx hardhat run scripts/apply-launch-defaults.js --network baseSepolia
```

不要在未填写配置或未确认的情况下运行。当前测试网演示**不应**马上套用生产窗口，否则正在进行的短窗口演示会受影响。

## 方式 B：owner 逐笔调用

用 owner 账户（区块浏览器或已连接的 Hardhat 控制台）调用：

1. `setChallengePeriod(86400)`
2. `setDisputeParams(604800, <bondAmount>, <resolutionDelay>)`
3. `setRequireWinnerProofs(true)`
4. `setAuthorizedBackend(<productionBackend>, true)`，必要时 `setAuthorizedBackend(<testnetDeployer>, false)`
5. `setGuardian(<guardian>)`、`setTreasury(<treasury>)`
6. `setCouncil([<member1>, <member2>, ...], <threshold>)`
7. 若要把 ConfirmedOwner 迁到多签：按 Chainlink `ConfirmedOwner` 的两步转移（`transferOwnership` / `acceptOwnership`），先在测试网演练。

## 后端与 X API

- 现在没有真实 X API Bearer。测试网后端默认 `X_CLIENT_MODE=mock`。
- 以后接入真数据：在 `backend/.env`（已 gitignore）写入 `X_BEARER_TOKEN`，设 `X_CLIENT_MODE=live`，切勿提交该文件，也切勿把 Bearer 或私钥放进 `frontend/.env.local`。
- 钱包绑定消息必须带 `BIND_CHAIN_ID=84532`（或主网的对应 chainId），以防跨链重放。用户需要签名绑定消息后，后端才会把 X 用户映射到钱包。
- 快照与开奖依赖**受信任的授权后端**：后端提交 Merkle 根，并在 VRF 回调后调用 `setWinnersWithProofs`。

## 质押代币

- 演示用 Mock USDC 可被任何人 mint，不能用于生产。
- 生产应使用相应网络的官方 USDC（或已审计的稳定币），并确认不是 fee-on-transfer 代币（合约会拒绝实收不足的转入）。
- 官方 Base Sepolia USDC：`0x036CbD53842c5426634e7929541eC2318f3dCF7e`。本轮部署者余额为 0，也没有铸币权限，故未用于演示。

## 上线前仍必须由外部完成的事项

- 取得真实 X API Bearer，并用真实蓝 V 互动做一次绑定与快照演练。
- 需要用户签名的操作：钱包绑定、组织者质押/标记发奖/退款、参与者争议等。
- 委托**独立的第三方审计公司**完成正式审计（本仓库的内部审阅不算）。
- 准备主网密钥、主网 VRF 订阅、主网稳定币，再考虑主网部署。
