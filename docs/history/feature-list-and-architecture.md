> **Historical — early design, not the built system.** Version v0.5, dated 2026-11-26, before the contracts were finished. It describes ideas that the code does not implement (a Next.js app, stake returned in full on success, and the backend picking winners). Current behavior is `contracts/`, `backend/`, and `test/`. The current Base Sepolia deployment is in the repository README.

# X Raffle project: feature list and smart-contract architecture design

**Version**: v0.5  
**Date**: 2026-11-26  
**Goal**: Build a DApp / smart-contract system whose features roughly match Weibo’s raffle platform. Creating a raffle requires staking stablecoins equal to **100% of total prize value** as a **prize delivery bond** (used to compensate winners who do not receive prizes; returned in full when delivery completes successfully). Participants must be X Blue-V real-person accounts. Support crypto and future X Money as direct prize payouts. **Convenience with no upper bound**: publish / enter / claim should feel as native to X as possible, with minimal external jumps.

---

## 1. Project overview

This project aims to give the X (Twitter) platform a **fair, transparent, verifiable raffle system**, with these core traits:

- Feature parity with Weibo’s official raffle platform (repost / reply / like raffles, filters, timed draws, result posting, etc.).
- **Mandatory stake attestation**: organizers must stake on-chain stablecoins equal to **100% of total prize value** before a raffle can be formally triggered / activated. The stake is a good-faith bond: returned after compliant completion, slashable on violation.
- **Strict participant eligibility**: only X Blue-V accounts (Premium subscribers that pass platform review as real accounts) may enter, ensuring real-person participation and blocking mass-account / Sybil attacks on fairness.
- Aimed at “real raffles,” reducing fake raffles and rug risk.
- Hybrid architecture: on-chain handles stake, prize pool, random draw, and state; off-chain handles X platform data verification (participant lists, Blue-V checks, filters, anti-bot).
- **Future compatibility**: leave interfaces so X’s official stack can later take over staking with X Money.

**Recommended stack**:
- Blockchain: **Base (recommended)** — Coinbase L2, low fees, easy fiat on-ramps (especially friendly to US and global Coinbase users), strong X-user coverage. Alternatives: Arbitrum, Polygon.
- Smart contracts: Solidity + Hardhat / Foundry
- Randomness: Chainlink VRF
- Stablecoins: USDC (strong native support on Base) / USDT
- Frontend: Next.js / React + ethers.js / wagmi
- Backend (strongly recommended): Node.js + X API v2, for indexing participation, verifying Blue-V status, and anti-Sybil work.

---

## 2. Feature requirements (Weibo raffle parity + stake enhancements)

### 2.1 Entry modes (one mode per raffle)
| Mode | Description | Matching X action |
|------|-------------|-------------------|
| Repost raffle | User reposts / quotes the original post | Retweet / Quote |
| Reply raffle | User replies to the original post | Reply |
| Like raffle | User likes the original post | Like |

### 2.2 Participation filters (combinable)
- **Mandatory**: participant must be an X Blue-V account (Premium subscription that passed X’s real-account review), used by a real person.
- Must follow the organizer
- @ specified friends (up to 3)
- Include specified keywords
- Also follow other accounts (up to 1–3)
- Account age / activity thresholds (anti-bot / bulk accounts)
- Other extensible filters (region, etc., off-chain)
- Strict anti-Sybil: same identity with many accounts, bulk ops filtered (X API + backend rules + optional on-chain reputation)

### 2.3 Prizes and raffle rules
- Prize types: physical goods, virtual vouchers / redemption codes, stablecoin cash, platform points / NFTs, etc.
- Multiple prize tiers (up to 3 tiers per raffle, up to N winners per tier)
- Max raffle duration 30 days
- Suggested per-prize amount cap (configurable; Weibo reference: CNY 50,000)
- Timed draws + manual draw triggers
- Multiple draws per X post (with limits)

### 2.4 Core: stake as prize delivery bond
- After declaring total prize value, the organizer must stake = 100% of that value in stablecoins (USDC, etc.) into the contract.
- **Normal completion**: all prizes delivered (auto on-chain or confirmed off-chain) → organizer may request a **full refund** of the stake.
- **Compensation case**: a winner is listed but does not receive the prize (late / never shipped, fake prizes, etc.) → compensate the winner from the stake under preset rules (pro-rata or full).
- Support partial compensation and dispute arbitration (see Section 8 Dispute module).
- Leave room for X Money stake / payout interfaces.

### 2.6 Convenience and UX requirements
- **Publishing a raffle**: support X bot commands or a simplified form; wallet connect ideally once (account abstraction).
- **Entering a raffle**: users only need the specified X interaction (repost / reply / like); no extra jump to be recorded as eligible.
- **Claiming**:
  - Crypto / stablecoin prizes: auto or one-click payout to the user’s bound wallet after the draw.
  - X Money prizes (future): in-platform payout.
  - Physical prizes: collect details via X DM or a lightweight page when possible.
- Target: for ordinary users, jumps for publish / enter / claim stay at most about one.

### 2.5 Other features
- Fair system randomness (Chainlink VRF)
- On-chain result posting + auto-generated result post copy
- Winner notifications (off-chain DM / push)
- Winner export (addresses + contact info)
- Physical prize shipping info upload
- Filter bots / bulk accounts / non–Blue-V accounts (off-chain X API + backend rules)
- Organizer activity management console
- Users can view participation and win history
- **X Money compatibility reserved**: staking accepts IERC20, with admin ability to add new stake tokens or external attestation interfaces so X can later plug in X Money.

---

## 3. Roles and main flows

### Roles
1. **Organizer**: create raffles, stake, set rules, distribute prizes.
2. **Participant**: complete the X interaction; system verifies and records eligibility.
3. **Platform admin (Admin)**: review high-value raffles, handle disputes, slash stakes.
4. **Contract**: auto random draw and fund custody.

### Core flow
1. Organizer posts a raffle post with rules on X.
2. Fill raffle details in the DApp (post ID, entry mode, filters, prize value, draw time).
3. Stake equal-value stablecoins → raffle activates.
4. During the raffle, the backend collects eligible participants via the X API and submits them to the contract (or Merkle proofs).
5. At draw time → call VRF → winners selected on-chain.
6. Publish results → organizer distributes prizes (on-chain transfer or off-chain) → request stake refund.

---

## 4. Smart-contract architecture

### 4.1 Module split
| Contract | Responsibility |
|----------|----------------|
| **LotteryFactory** | Create raffles, manage raffle IDs |
| **Lottery** (or one contract, many raffles) | State machine and rule storage for one / many raffles |
| **StakingManager** | Receive, lock, refund, slash stablecoins; abstract interface, X Money adapter reserved |
| **ParticipantVerifier** (mostly off-chain) | Verify Blue-V, real-person use, anti-Sybil; submit results to the contract |
| **PrizePool** | Prize fund custody (optional, separate from stake) |
| **RandomnessConsumer** | Chainlink VRF request and callback |
| **AccessControl / Ownable** | Roles (Admin, Organizer) |

Prefer a **single main contract + modular libraries**, or a factory that deploys isolated Lottery instances (isolation for high-value raffles).

### 4.2 Core data structures (example)
```solidity
struct Lottery {
    uint256 id;
    address organizer;
    string xPostId;           // X post ID
    LotteryType lotteryType;  // Retweet / Reply / Like
    uint256 prizeValue;       // Total prize value (stablecoin units)
    uint256 stakeAmount;      // Actual stake amount
    uint256 startTime;
    uint256 endTime;
    uint256 drawTime;
    Status status;            // Created, Staked, Active, Drawn, Completed, Cancelled
    address[] winners;
    // Filters stored as bytes or mappings
}

enum Status { Created, Staked, Active, Drawn, Completed, Cancelled, Penalized }
```

### 4.3 Main function interfaces
- `createLottery(...)` → returns lotteryId
- `stakeForLottery(uint256 lotteryId, uint256 amount)` → pull stablecoins, activate
- `submitParticipants(uint256 lotteryId, address[] calldata participants)` → authorized backend only (or signature verification)
- `requestRandomness(uint256 lotteryId)` → trigger VRF
- `fulfillRandomness(...)` → VRF callback, select winners
- `claimStakeBack(uint256 lotteryId)` → organizer claims after completion
- `penalize(uint256 lotteryId)` → Admin slash
- `getLottery(uint256 id)` → query

### 4.4 Events (for frontend listeners)
- `LotteryCreated`
- `Staked`
- `ParticipantsSubmitted`
- `RandomnessRequested`
- `WinnersDrawn`
- `StakeReturned` / `StakePenalized`

---

## 5. On-chain / off-chain interaction design

**Hard problem**: repost, reply, and like data on X cannot be read purely on-chain.

**Recommended approach (hybrid)**:
1. Backend uses the X API (developer account required) to pull eligible users in real time or on a schedule.
2. Backend signs the participant list or builds a Merkle tree and submits it to the contract.
3. Contract trusts only authorized backend addresses, or verifies EIP-712 signatures.
4. For higher security needs, Chainlink Functions can act as an external adapter.

**Prize distribution**:
- Stablecoin prizes: transfer directly from the PrizePool contract.
- Physical / virtual prizes: distribute off-chain; record status on-chain.

---

## 6. Security and risk considerations

- Reentrancy protection (ReentrancyGuard)
- Unpredictable randomness (must use VRF; no blockhash)
- Separation of powers (organizer cannot pick winners alone)
- Strict stake lock timing and state-machine checks
- Backend key security, API rate limits
- Frontend phishing and signature risk warnings
- Professional audit recommended before production

---

## 8. Detailed risk analysis and improvements

The following analysis is based on the then-current design (v0.2). It focuses on critical gaps that block a “perfect raffle + stake” system, with concrete contract and process fixes for high-risk items.

### 8.1 High-risk items

**1. Backend trust centralization (core vulnerability)**  
Participant eligibility (Blue-V, interaction filters, anti-Sybil) fully depends on the off-chain backend + X API submitting the list. If the backend is compromised, malicious, or API-limited, the winner list can be manipulated directly.

**Improvements**:
- Add a `ParticipantRegistry` module: backend submits a Merkle root + signature, not a raw address list.
- Users may challenge within a window (e.g. 24–48 hours) with off-chain evidence + a small on-chain bond, triggering multisig or Admin review.
- Introduce an `IParticipantVerifier` interface so Chainlink Functions or a decentralized oracle can replace the backend later.
- Critical functions callable only by authorized backend addresses; record submission hashes for audit.

**2. Blue-V ≠ absolute real person (residual Sybil risk)**  
Blue-V mainly means Premium + platform review; bulk farmed accounts, studio ops, or automation can still exist.

**Improvements**:
- Multi-layer off-chain controls: account age ≥ N days, historical real-interaction quality scores, anomaly detection (mass interaction in a short window).
- Contract records participant X handle hashes for later tracing.
- Reporting: any user may post a small bond to report a suspected Sybil; after verification, slash related rights of the reported party and reward the reporter.
- Optional: require participants to bind a wallet and complete one small on-chain interaction as a “liveness proof.”

**3. X API dependency and data completeness**  
Rate limits, data lag, permission changes, or policy shifts can leave lists incomplete or take the service down.

**Improvements**:
- “Final snapshot” mechanism: finish data collection in a fixed window before the draw; record snapshot time and Merkle root on-chain.
- Backend incremental sync + multi-node redundant crawl; record source timestamps.
- Fallback: in extremes, allow the organizer to submit a supplemental list (multisig confirmation) and publish raw data for community checks.
- Longer term: explore partnership with X official or a trusted indexing service.

**4. Missing stake slash and dispute resolution**  
Who decides “fake prize / no delivery” and slashes 100% of the stake? A single Admin is too powerful; arbitration flow is unclear.

**Improvements**:
- Introduce a `DisputeModule`:
  - User or platform may open a dispute within N days after the raffle ends (requires a bond).
  - Once opened, the stake locks.
  - Multisig (e.g. 3/5 platform + community) or timelock + governance vote decides slash / refund.
- Clear slash conditions and evidence standards (on-chain records + off-chain evidence hashes).
- Partial slash: return a portion based on severity.
- Emit events for every slash for public audit.

### 8.2 Medium-risk items (brief)

- **Non-cash prize valuation disputes**: require organizers to upload valuation proofs (invoice / market-price screenshot hashes); high-value raffles need platform pre-review.
- **Draw timing and list freeze**: Merkle root must be finalized and locked before requesting VRF; no later edits.
- **Stablecoin and fund safety**: prefer USDC; add emergency pause and timelocked withdrawals; consider an insurance fund.
- **UX barriers**: offer wallet abstraction (AA) or social login to lower the bar for non-crypto users.

### 8.3 Adjusted core flow after improvements (summary)

1. Organizer stakes 100% → raffle activates.
2. Backend collects Blue-V eligible participants → builds Merkle root → submits to the contract.
3. After the challenge period, the root locks.
4. Request Chainlink VRF → select winners against the root.
5. After prizes are delivered, organizer requests stake refund; disputes enter the Dispute flow.

---

## 9. Next steps (updated)

1. Confirm improvement priority (especially Merkle + challenge and the Dispute module).
2. Write a Solidity contract skeleton that includes the improvements above.
3. Design backend participant verification and Merkle generation.
4. Build a minimal runnable prototype and test dispute scenarios.

---

## 10. Convenience “no upper bound” detail plan (v0.5)

### 10.1 Design principles
- **X first**: if it can be done inside X, do not jump away.
- **Bind once, use long-term**: after wallet and X account are linked once, later ops should feel invisible.
- **Automation first**: auto payout, auto notify, auto refund whenever possible — never force manual work.
- **Graceful degradation**: extreme cases still have a path, but the main path stays minimal.

### 10.2 Publishing a raffle (organizer) — goal: one lightweight action

**Ideal path (recommended main path)**:
1. Organizer posts on X (normal raffle rules + prizes).
2. Reply to the official bot (or @ the bot) with a simple command, e.g.:  
   `@XLotteryBot create type:retweet prize:100USDC draw:2026-12-01`
3. Bot DMs a **one-time lightweight link** (or a future in-X page) only to:
   - Confirm total prize value
   - Connect / confirm the bound wallet
   - One-click stake 100% bond (AA supported; platform may sponsor gas)
4. After stake succeeds, the bot comments under the original post “Verified raffle #LotteryID” and locks the activity.

**Further optimizations**:
- “Template posts”: bot generates standard raffle copy; organizer publishes in one tap.
- Unbound wallets: first stake guides bind (social login + AA wallet create); later publishes need no reconnect.
- High-value raffles may add optional platform pre-review (bot guides proof upload).

### 10.3 Entering a raffle (user) — goal: pure X interaction, zero jumps

**Main path**:
- User only completes the specified X action (repost / reply / like) with a Blue-V account.
- Backend auto-detects via X API and records eligibility — **no extra user action**.
- Users can reply to the bot with `check` or use a fixed bot menu anytime to see if they are in.

**Enhanced UX**:
- Bot pins a comment under the raffle post with live “current eligible participant count.”
- Before the draw, bot can DM entered users that the draw is soon.
- “One-tap follow + interact” guidance (still entirely inside X).

### 10.4 Claiming and result notification — goal: auto credit or finish inside X

**Crypto / stablecoin prizes**:
- After the draw, the contract auto-sends the prize to the user’s pre-bound wallet (or one-click Claim).
- Bot immediately DMs winners: “Congratulations — XX USDC has been sent to your wallet.”
- Winners without a bound wallet: bot guides one bind, then auto backfills payout.

**X Money prizes (future)**:
- Reserved interface: after the draw, the system requests payout from X, or issues a voucher redeemable in X Money.
- Users claim entirely inside X.

**Physical / virtual voucher prizes**:
- Bot DMs winners a **minimal info form** (address / contact only); organizers export from the console after submit.
- After shipping, organizer uploads tracking; bot auto-notifies the winner.

**Bond handling**:
- After all prizes are confirmed delivered, organizer one-click requests refund via bot or lightweight page; stake returns the same way it came.
- Undelivered cases enter compensation: stake is allocated to affected winners automatically or via arbitration under the rules.

### 10.5 Key capabilities that enable convenience

| Capability | Role | How |
|------------|------|-----|
| Account abstraction (AA) | Gasless, social recovery, one-tap ops | ERC-4337 + platform-sponsored gas |
| X account ↔ wallet bind | Bind once, lasting link | Signature verification + backend mapping |
| Official X bot | Create, query, notify, guide — all in X | X API + Webhook |
| Auto payout | Less manual claiming | Contract `transfer` or batch airdrop |
| Lightweight embed page | Only when needed (stake / bind) | Responsive single page, mobile deep links |
| Result / status push | Users need not poll | Bot DM + post comments |

### 10.6 Target perceived jump counts

| Action | Ideal jumps | Notes |
|--------|-------------|-------|
| Publish raffle | 0–1 | Possible lightweight jump only on first wallet bind or stake |
| Enter raffle | 0 | Pure X interaction |
| Check eligibility / results | 0 | Bot reply or DM |
| Claim crypto prize | 0 | Auto credit |
| Claim physical prize | 0–1 | Inside X DM or minimal form |
| Refund stake | 0–1 | Bot command or one-click confirm |

### 10.7 Extreme-case fallbacks
- X API temporarily down: allow organizer to upload the participant list manually (multisig confirmation) and publish raw data.
- User has no wallet at all: optional “platform-custodied claim” (hold prize until bind) or physical-prize-only entry.
- Bot rate-limited: provide a backup web entry, but keep X as the preferred main path.

With the design above, ordinary users can **almost entirely publish, enter, and claim inside X** in most scenarios, with at most one very light jump on first wallet bind or stake.

---

**End of document**

If you need any rule changed, more features, or to move straight into implementation, say so anytime.
