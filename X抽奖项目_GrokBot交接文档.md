# X抽奖项目 - Grok Bot 交接文档

**交接日期**：2026-11-26  
**当前阶段**：合约骨架 + 测试 + 部署脚本 + 后端骨架已完成，准备进入完整实现与集成。

---

## 1. 项目核心目标

构建一个**功能对标微博抽奖平台**的 X（Twitter）抽奖系统，但增加以下关键约束：

- **发起抽奖必须质押 100% 奖品价值的稳定币**作为「奖品交付保障金」。
  - 奖品全部交付成功 → 质押金原路退回组织者。
  - 中奖用户获得名额但未收到奖品 → 用质押金补偿中奖者。
- **仅蓝V（X Premium 真人账号）可参与**，严格防女巫攻击。
- 支持稳定币 / 加密货币直接作为奖品自动发放，并预留未来 X Money 接入接口。
- **便利性优先**：尽量在 X 内完成发布、参与、领奖，最小化外部跳转。

---

## 2. 已确认的关键需求

| 需求项 | 具体内容 |
|--------|----------|
| 抽奖方式 | 转发 / 评论 / 点赞（每次只能选一种） |
| 筛选条件 | 关注、@好友、关键词、同时关注他人等 + **强制蓝V** |
| 质押比例 | 100% |
| 目标链 | **Base**（推荐，低费 + Coinbase 友好） |
| 随机数 | Chainlink VRF |
| 参与者验证 | Merkle Root + 挑战期 |
| 中奖者确定 | 混合模式：VRF 提供随机种子，后端根据 Merkle 计算后调用 `setWinners` |
| 便利性 | X 机器人辅助、账户抽象、自动发奖、近零跳转 |

---

## 3. 当前代码资产清单

### 智能合约
- `XLottery.sol` — 主合约（质押保障金、Merkle、VRF、补偿、状态机）
- `MockVRFCoordinator.sol` — 本地测试用 VRF 模拟器

### 测试
- `XLottery.test.js` — 包含基础流程 + 完整 VRF 请求→回调→setWinners 测试（3 passing）

### 部署
- `deploy.js` — Hardhat 部署脚本
- `hardhat.config.js` — 已配置 Sepolia / Base Sepolia / Polygon Amoy / Arbitrum Sepolia
- `DEPLOY.md` — 部署说明
- `.env.example` — 环境变量模板

### 后端
- `backend-index.js` — Node.js 后端骨架
  - Merkle Root 生成与提交
  - X API 蓝V验证（`isBlueVerified` / `fetchBlueParticipants`）
  - 事件监听自动开奖（监听 `RandomnessRequested` → 等待 Drawn → 自动 `setWinners`）
- `backend.env.example` — 后端环境变量模板

### 设计文档
- `X抽奖_功能清单与合约架构设计.md` — 完整设计文档（v0.5），含风险分析、便利性方案、架构设计

---

## 4. 核心合约流程摘要

```
createLottery → stakeForLottery (100%) → submitParticipantsRoot
→ lockSnapshot (挑战期后) → requestDraw (VRF)
→ fulfillRandomWords → setWinners (后端)
→ markPrizesDistributed → refundStake
或 raiseDispute → compensateWinner
```

---

## 5. 建议 Grok Bot 下一步工作

1. **完善后端** — 已完成（本地）：钱包绑定签名校验（现含 chainId + 过期时间）、从链上 `lotteryRandomWord` / `RandomnessFulfilled` 选获胜者、Blue-V 过滤与分页客户端。仍缺真实 X API Bearer 与线上订阅。
2. **前端最小原型** — 已完成（本地 Hardhat）：创建/质押/状态与中奖公示；注入钱包 + 仅 chainId 31337 的本地测试账户。账户抽象仍为预留，未上线。
3. **测试网部署验证** — 未做。不要在未获明确授权且无测试币/VRF 订阅时向 Base Sepolia 部署。
4. **安全加固** — 已完成（本地，`npx hardhat test` 应全部通过）：
   - 完整 Dispute：保证金、7 天窗口、证据哈希、理事会多签、可选 `resolutionDelay` 时间锁、部分罚没、驳回后恢复状态。
   - 紧急暂停：owner 或 guardian 可 `pause`；**仅 owner 可 `unpause`**。VRF 回调与争议路径在暂停期间仍可走。
   - 红蓝审查后的修复：完成公示后质押须等争议窗口结束才能退回；`distributeCryptoPrize` 会扣减 `stakeAmount` 且仅能打给已公示中奖者；`setWinners` 不可覆盖；可选强制 Merkle 证明（`setRequireWinnerProofs(true)`）；开奖前/VRF 超时可 `cancelLottery`；零保证金争议仅限利害关系人；拒绝手续费代币；绑定签名带 chainId/过期；快照可落盘。

---

## 6. 关键文件路径（artifacts 目录）

- 设计文档：`X抽奖_功能清单与合约架构设计.md`
- 主合约：`XLottery.sol`
- Mock VRF：`MockVRFCoordinator.sol`
- 后端：`backend-index.js`
- 部署脚本：`deploy.js`
- Hardhat 配置：`hardhat.config.js`

---

**交接完成。**  
将此文档连同上述代码文件一起提供给 Grok Bot，即可无缝继续开发。
