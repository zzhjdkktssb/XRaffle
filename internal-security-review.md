# XLottery 内部安全审阅

**性质：内部代码与配置审阅，不是独立的第三方审计，也不是审计报告。**  
不能把本文件、Grok、或本机器人的结论表述成 “已通过第三方审计” 或 “Grok 审计”。上线前应聘请独立审计公司，并提供 `audit-prep-brief.md`。

- 审阅日期：2026-11-29（Asia/Shanghai，UTC+8）
- 范围：仓库 `/workspace/x-lottery` 当前代码（`contracts/XLottery.sol`、后端、前端配置、测试）以及已部署的 Base Sepolia 实例
- 已部署合约：`0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB`（chain ID 84532）
- 编译：solc `0.8.20+commit.a1b79de6`，optimizer 200 runs，evm `paris`（与 Sourcify exact match 一致）

## 信任模型（必须先读）

合约把「谁有资格参与」和「最终中奖名单」的很大一部分信任放在 **authorized backend** 上：

1. 只有授权后端能 `submitParticipantsRoot`。叶子是 `keccak256(abi.encodePacked(address))`，链上不验证这些地址是否真的是蓝 V，也不验证是否绑定了某个 X 用户。
2. VRF 只把随机种子写到 `lotteryRandomWord`，并不在链上选人。
3. 授权后端随后调用 `setWinners` 或 `setWinnersWithProofs`。即使打开 `requireWinnerProofs`，后端仍可在快照地址中任意挑选满足人数的子集；证明只保证「中奖地址在已提交的 Merkle 根里」，不保证选择算法或 X 数据诚实。
4. 在 `lockSnapshot` 之前，后端可以**反复覆盖** `participantsRoot` 并重置 `snapshotTime`，从而延长或重启挑战期。这是当前实现，不是隐藏行为；已在 `test/Audit.test.js` 中用测试记录。

X 数据路径（蓝 V 过滤、钱包绑定、Merkle 生成）完全在链下。没有真实 X API Bearer 时，任何快照都只能是 mock / 预先绑定的名单，不能当成直播的 X 结果。

Owner 权限很大：可改挑战期、争议参数、理事会、后端授权、VRF 参数、暂停/恢复、取消抽奖。Guardian 只能暂停、不能恢复，这点是合理的职责分离，但目前 guardian、treasury、理事会都是部署者本人。

## 当前测试网配置（演示后，非生产）

| 参数 | 部署时默认 | 演示后（2026-11-29） |
|------|------------|----------------------|
| `challengePeriod` | 24 hours | **30 seconds** |
| `disputeWindow` | 7 days | **1 hour** |
| `disputeBondAmount` | 0 | 0 |
| `resolutionDelay` | 0 | 0 |
| `requireWinnerProofs` | false | **true** |
| `authorizedBackends` | 无 | 部署者 `0xb3124eea2a0dCcD4aeF624185Fea7F615b652435` |
| `guardian` / `treasury` / 1-of-1 council | 部署者 | 部署者 |
| `nativePayment` | false，部署后已设 true | true |
| 质押代币 | 由每场 `createLottery` 指定 | 演示使用 Mock USDC `0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448`（**任何人可 mint**） |

缩短窗口、启用证明、用 Mock USDC，都是为了同一天走通测试网流程。**不能把该实例称为生产就绪。** 恢复生产默认值的步骤见 `PRODUCTION-RUNBOOK.md`。

## 发现

评级是内部严重程度，供后续正式审计参考，不是审计结论。

### 高：授权后端与 owner 的中心化信任

- 恶意或被盗的后端可以提交任意快照，并在证明模式下仍从该快照中指定中奖者。
- 恶意 owner 可以把 `challengePeriod` 设为 0（函数没有下限）、改理事会为自身、授权自己为后端、在未打开证明时调用 `setWinners`（当前测试网已打开证明）。
- 建议：生产后端与 owner 分离；owner 使用多签；保持 `requireWinnerProofs=true`；对改窗口的 owner 函数加下限或冻结参数；链下对快照做公开可验证日志。

### 中：`submitParticipantsRoot` 在锁定前可被覆盖

- 状态保持 `Staked`，覆盖根会重置挑战时钟。设计上便于更正，但也让后端能在即将锁定时抢先换根。
- 建议：产品上只允许提交一次，或要求覆盖必须发生在首次提交后的短窗口内，或发出更明确的「根被替换」运维告警。当前测试已锁定该行为。

### 中：奖金兑付在很大程度上是荣誉系统

- `markPrizesDistributed` 只改状态，不转账。链下兑付（例如社交平台发奖）无法被合约验证。
- `distributeCryptoPrize` 可从 100% 质押中向已公示中奖者转账，但不是自动的，组织者或 owner 必须主动调用。
- 争议与补偿依赖理事会（目前 1-of-1）在窗口内介入。
- 建议：若承诺链上兑付，应强制从质押支付；若保持链下兑付，应在产品文案中写清楚，并保留足够的争议保证金与理事会程序。

### 中：测试网 Mock USDC 可被任意铸造

- `MockERC20.mint` 没有 access control。这只应用于本地/测试网演示。官方 USDC（`0x036CbD53842c5426634e7929541eC2318f3dCF7e`）本轮无法铸造，部署者余额为 0。
- 生产必须改用官方或已审计稳定币，永远不要把该 Mock 用到主网。

### 低：无下限的窗口与债券参数

- `setChallengePeriod` / `setDisputeParams` 接受 0。测试网正是靠这一点才把窗口缩短的。生产中这是一把可以关掉用户保护的开关。
- `vrfFulfillmentTimeout` 倒是有 ≥ 1 hour 的下限。

### 低：参与人数与 `winnerCount` 没有在提交或锁定时校验

- 若合格地址少于 `winnerCount`，VRF 费用可能已经花掉，但 `setWinners` 会失败。后端应在提交根之前检查；合约也可在 `lockSnapshot` 时拒绝（不过根里没有人数元数据）。

### 低：暂停时的不对称

- 暂停会堵住创建、质押、开奖请求、设中奖者、退款和标记发奖，但 `fulfillRandomWords` 与 `raiseDispute` 仍可用（测试已覆盖）。这通常是对的，但运维需要知道暂停不能阻止 VRF 回调。

### 信息：构造函数把关键角色都设成部署者

- guardian、treasury、1-of-1 理事会初始都是 `msg.sender`。测试网可以，生产必须改掉。手册与 `scripts/apply-launch-defaults.js` 已准备好，但尚未执行（也不应在未填真实地址时执行）。

## 已有的加固（测试里已覆盖，视为既有修复/防护）

这些来自当前测试套件（`Audit.test.js`、`Security.test.js`、`Backend.test.js` 等），不是本轮新做的审计结论：

- 争议窗口关闭前，即使已 `markPrizesDistributed` 也不能 `refundStake`
- 中奖名单不能被覆盖；证明模式下非快照地址会被拒绝；打开 `requireWinnerProofs` 后禁止无证明的 `setWinners`
- `distributeCryptoPrize` 会扣减质押，并拒绝非中奖者
- 债券为 0 时，无关路人不能争议；配置债券后可以
- 开奖前组织者可取消并取回质押；开奖成功后不能取消；卡在 `Drawing` 时需等待 `vrfFulfillmentTimeout`
- 拒绝 fee-on-transfer 代币，保证 100% 质押实收
- 暂停/恢复：owner 或 guardian 可暂停，**只有 owner 能恢复**
- 争议债券在补偿后可退回，驳回时没收；理事会可 2-of-3；决议可带时间锁；可部分罚没并退回剩余质押
- 后端绑定消息校验 chainId 与过期时间；快照可持久化后在新进程里 finalize
- 已迁移到 Chainlink VRF v2.5，测试网订阅用原生 ETH 支付，合约已在 Sourcify 做 exact match 验证

## 本轮测试网流程中观察到的点

- `callbackGasLimit = 200000` 足够本次 `fulfillRandomWords` 在 Base Sepolia 上成功回调（fulfillment tx `0x12713c181f5c1ef0d1a05d3ec4c4c3b6fa6a6ffc95f34b6b195df36842907066`）。以后若增加回调逻辑，应先提高该上限，以免抽奖卡在 `Drawing`。
- 演示抽奖 0 已完整走到 `setWinnersWithProofs`。VRF 履行很快（约 1 分钟内）。这不能外推到主网延迟或可靠性。

## 明确未覆盖

- 未做形式化验证、模糊测试、经济模型或专业渗透测试
- 未评估 Chainlink VRF 协调器、官方 USDC、或 RPC 提供方本身
- 未审阅尚未编写的生产后端托管、密钥管理、X API 配额与合规
- 前端账户抽象仍是占位（`src/aa/extensionPoint.js`）
- 本文件作者不是独立审计方
