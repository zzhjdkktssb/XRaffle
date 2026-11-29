# XLottery 正式审计准备简报

供未来聘请的**独立第三方审计公司**使用。本简报和仓库内的 `internal-security-review.md` 都**不是**审计报告，也不能被陈述为 Grok 或本机器人提供的第三方审计。

## 产品一句话

XLottery 是一个链上抽奖托管合约：组织者按奖品价值 100% 质押稳定币，授权后端提交参与者 Merkle 快照，Chainlink VRF v2.5 提供随机种子，后端设置中奖者，之后可标记发奖、退回质押，并可用理事会流程处理争议与补偿。

## 建议审计范围

**应纳入：**

- `contracts/XLottery.sol` 及其继承关系（`VRFConsumerBaseV2Plus` / `ConfirmedOwner`、OpenZeppelin `ReentrancyGuard`、`Pausable`、`SafeERC20`、`MerkleProof`）
- 构造函数、所有 owner/guardian/backend/council 入口、状态机（Created → … → Cancelled）
- 质押与退款会计、`distributeCryptoPrize`、争议债券、提案时间锁
- Merkle 叶子格式与 `setWinnersWithProofs`
- VRF 请求 / 回调 / 超时取消
- 后端信任边界：`backend/lotteryBackend.js`、`backend/bindings.js`、`backend/xClient.js`（蓝 V 过滤、绑定签名、链下选人算法）
- 部署与权限参数：测试网已部署实例 vs 计划中的生产默认值（见 `PRODUCTION-RUNBOOK.md`）
- 测试套件作为行为说明书：`test/Audit.test.js`、`test/Security.test.js`、`test/Backend.test.js`、`test/XLottery.test.js`

**通常应排除或单独开范围：**

- 前端视觉 / UX（但钱包授权额度、错误的网络配置值得看一眼）
- MockERC20（仅测试，且任何人可 mint）
- 主网部署密钥与托管流程（部署后提供）
- Chainlink 协调器、稳定币合约、X 平台本身

## 已部署代码（Base Sepolia，非生产）

| 项目 | 值 |
|------|-----|
| Chain | Base Sepolia (84532) |
| XLottery | `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB` |
| 部署交易 | `0x05e4b2e26d2ca21deef582a272a022d9e6dddfd9643bab24be78fe84f10cb52b` |
| Owner | `0xb3124eea2a0dCcD4aeF624185Fea7F615b652435` |
| 编译器 | solc 0.8.20+commit.a1b79de6，optimizer on，200 runs，evm paris |
| Sourcify | exact match：https://repo.sourcify.dev/84532/0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB |
| Blockscout | https://base-sepolia.blockscout.com/address/0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB?tab=contract |
| VRF Coordinator | `0x5C210eF41CD1a72de73bF76eC39637bB0d3d7BEE` |
| 构造参数 | coordinator 如上；subscription ID `1379759898207141505239779560247566549025885036972932604484898830950630761658`；30 gwei key hash `0x9e1344a1247c8a1785d0a4681a27152bffdb43666ae5bf7d14d24a5efd44bf71` |

测试网演示额外部署了 Mock USDC `0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448`（可任意 mint）。官方 USDC `0x036CbD53842c5426634e7929541eC2318f3dCF7e` 未用于该演示。

**重要：** 该测试网实例在演示中被改成 30 秒挑战期、1 小时争议窗口、部署者作为授权后端。这不是生产配置。审计时应同时阅读 `PRODUCTION-RUNBOOK.md` 与 `launch-defaults.example.json` 中的目标默认值。

## 已知问题与信任假设（请务必审阅）

详情与内部评级见 `internal-security-review.md`。请至少覆盖：

1. 授权后端是快照与中奖名单的可信方；`requireWinnerProofs` 不能消除这种信任。
2. 锁定前可重复提交并覆盖 Merkle 根、重置挑战时钟。
3. Owner 可把挑战期/争议窗口设为 0；缺少链上下限。
4. `markPrizesDistributed` 不进行链上兑付；链下发奖无法验证。
5. 默认（及当前测试网）guardian、treasury、理事会均为同一部署者，理事会为 1-of-1。
6. 无正式第三方审计。本内部审阅不能替代。
7. 生产必须更换不可任意 mint 的稳定币。
8. 尚无真实 X API 集成验证；绑定与蓝 V 过滤只在 mock / 单元测试中覆盖。

## 审计公司还需要我们提供的材料

- 本仓库的固定 commit / 发布标签，以及与已部署字节码匹配的编译设置（已有 Sourcify exact match）
- 本简报、内部审阅、`PRODUCTION-RUNBOOK.md`、`DEPLOY.md`、`Base-Sepolia-deploy-report.md`
- 明确的威胁模型：组织者作恶、后端作恶、owner 密钥泄露、路人争议、VRF 延迟、稳定币异常
- 生产权限设计：多签 owner、理事会成员、后端托管、谁持有 X Bearer
- 若有代理/升级计划：当前实现**没有**代理，合约逻辑不可升级，只能改 owner 可控参数
- 测试说明：`npx hardhat test`
- 如需复现测试网流程：`data/base-sepolia-demo-flow.json`（无私钥）与演示抽奖 ID 0

## 明确的剩余外部依赖（审计无法代替）

- 真实 X API Bearer，以及由此产生的生产数据管道
- 用户签名（钱包绑定、组织者质押与退款、争议等）
- 独立第三方审计本身与问题修复再审
- 主网密钥、主网 VRF 订阅、主网稳定币与主网部署决策
