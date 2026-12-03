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
| `disputeBondAmount` | 1（最小单位） | 0（旧部署） | 非零，示例为 `1000000` 个最小单位；每场创建时快照，之后改全局值不影响进行中的活动 |
| `claimPeriod` | 7 days | 旧部署没有此字段 | **7 days**。未领取质押要等争议窗口和领取期都结束 |
| `resolutionDelay` | 0 | 0 | 建议至少 **24 hours** 时间锁 |
| 中奖证明 | 始终必须 | 旧部署可关闭 | **没有关闭开关**。证明必须对上 VRF 算出的下标 |
| `callbackGasLimit` | 200000 | 旧部署未设上下限 | 100000 到 2500000 |
| `vrfFulfillmentTimeout` | 7 days | 7 days | 1 hour 到 30 days，建议 7 days |
| `nativePayment` | false | 旧部署后来设为 true | 按订阅资金选择 |
| `authorizedBackends` | 空 | 部署者 | 与 owner、guardian、treasury 都不相同的后端地址 |
| `guardian` / `treasury` | 未单独设置 | 部署者 | 彼此不同，也不同于 owner 和后端 |
| `council` / `councilThreshold` | 部署者 1-of-1 | 部署者 1-of-1 | 至少 2-of-3。脚本会拒绝更低的配置 |
| `allowedStakeTokens` | 白名单默认开启 | 旧部署没有白名单 | 只允许要使用的稳定币 |

创建一场活动时，挑战期、争议窗口、争议保证金、领取期和时间锁会写进这场活动，之后再改全局参数不会追溯。快照提交之后，举办方和 owner 都不能单方面取消；随机数超时，或理事会决议，才可以取消。中奖者调用 `claim`。owner 应迁到多签。代码不能代替多签部署。

## 方式 A：准备好配置后跑脚本（推荐）

1. 复制 `launch-defaults.example.json` 为 `launch-defaults.json`（不要提交含真实运维地址的文件，若其中有密钥更不能提交）。
2. 填入真实的 `authorizedBackend`、`guardian`、`treasury`、`council`、`councilThreshold`、`disputeBondAmount`、`resolutionDelaySeconds`。零地址会被脚本拒绝。
3. 脚本要求挑战期至少 24 小时、争议窗口至少 72 小时、领取期至少 24 小时、保证金至少 1、理事会至少 2-of-3，并且 owner、后端、guardian、treasury 四个地址互不相同。中奖证明不能关闭。
4. 只在确认后执行：

```bash
APPLY_LAUNCH_DEFAULTS=YES LAUNCH_DEFAULTS_PATH=./launch-defaults.json \
  npx hardhat run scripts/apply-launch-defaults.js --network baseSepolia
```

不要在未填写配置或未确认的情况下运行。当前测试网演示**不应**马上套用生产窗口，否则正在进行的短窗口演示会受影响。

## 方式 B：owner 逐笔调用

用 owner 账户（区块浏览器或已连接的 Hardhat 控制台）调用：

1. `setChallengePeriod(86400)`
2. `setDisputeParams(604800, <nonZeroBond>, <resolutionDelay>)`
3. `setClaimPeriod(604800)`、`setCallbackGasLimit(200000)`、`setVrfFulfillmentTimeout(604800)`
4. `setStakeTokenAllowed(<stablecoin>, true)`
5. `setAuthorizedBackend(<productionBackend>, true)`，必要时 `setAuthorizedBackend(<testnetDeployer>, false)`
6. `setGuardian(<guardian>)`、`setTreasury(<treasury>)`，三个地址与 owner、后端都不同
7. `setCouncil([<member1>, <member2>, <member3>], 2)`
8. 若要把 ConfirmedOwner 迁到多签：按 Chainlink `ConfirmedOwner` 的两步转移（`transferOwnership` / `acceptOwnership`），先在测试网演练。

## 后端与 X API

- 未设置 `X_CLIENT_MODE` 时后端会直接失败，不会静默改用 mock。显式 `X_CLIENT_MODE=mock` 在 `NODE_ENV=production` 时也会被拒绝。
- 接入真数据时，在已 gitignore 的 `backend/.env` 写入 `X_BEARER_TOKEN` 和 OAuth client id，设 `X_CLIENT_MODE=live`。不要提交该文件，也不要把 Bearer 或私钥放进前端环境文件。本仓库不调用线上 `api.x.com`。
- 登录的 `state` 和 PKCE `code_verifier` 只留在服务端。绑定 nonce 由服务端签发并会过期。不要相信调用方自己传来的 `authenticatedUser`。
- 快照不完整、回复搜索超出 7 天、或 Premium 状态超过 TTL 时，后端拒绝提交。授权后端只提交 Merkle 根。中奖证明可以由任何人提交，但名次必须等于链上从随机数算出的下标。

## 质押代币

- 演示用 Mock USDC 可被任何人 mint，不能用于生产。
- 生产应使用相应网络的官方 USDC（或已审计的稳定币），先 `setStakeTokenAllowed`，并确认不是 fee-on-transfer 代币（合约会拒绝实收不足的转入）。
- 官方 Base Sepolia USDC：`0x036CbD53842c5426634e7929541eC2318f3dCF7e`。本轮部署者余额为 0，也没有铸币权限，故未用于演示。

## 上线前仍必须由外部完成的事项

- 取得真实 X API Bearer 和 OAuth 凭证，并用真实互动做一次绑定与快照演练。代码里没有这些凭证。
- 把 owner 迁到多签，理事会至少 2-of-3，treasury、guardian、后端地址彼此分开。这些地址要由运营方部署，不能写死在仓库里。
- 委托**独立的第三方审计公司**完成正式审计。本仓库的内部审阅和这次修复都不是那份审计。
- 准备主网密钥、主网 VRF 订阅、主网稳定币，再考虑主网部署。不要用这份代码直接对主网发交易。
