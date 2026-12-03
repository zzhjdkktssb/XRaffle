# XRaffle project: feature list and smart-contract architecture

**Version**: v0.5  
**Date**: 2026-11-26  
**Goal**: Build a DApp / smart-contract system whose features roughly match Weibo’s lottery platform. Creating a lottery requires staking stablecoin equal to **100% of total prize value** as a **prize-delivery bond** (used to compensate winners who do not receive prizes; returned intact when fulfillment succeeds). Participants must be real X Blue (Premium) accounts. Supports crypto prizes and future X Money payouts. **Convenience first**: publishing, entering, and claiming should feel as close to native X as possible, with minimal external jumps.

---

## 1. Project overview

This project aims to provide a **fair, transparent, verifiable lottery system** for X (Twitter), with these core traits:

- Feature parity with Weibo’s official lottery platform (retweet / reply / like draws, filters, timed draws, public results, etc.).
- **Mandatory stake attestation**: organizers must stake on-chain stablecoin equal to **100% of total prize value** before a campaign can be activated. The stake is a good-faith bond—returnable after compliant completion, slashable on violation.
- **Strict participant eligibility**: only X Blue accounts (Premium subscribers that passed platform review) may enter, to keep participation human and limit large-account / Sybil attacks on fairness.
- Aimed at “real” giveaways, reducing fake lotteries and rug risk.
- Hybrid architecture: on-chain stake, prize pool, randomness, and state; off-chain X data verification (participant lists, Blue checks, filters, anti-bot).
- **Future-ready**: interfaces reserved so X could later take over staking with X Money.

**Recommended stack**:
- Chain: **Base (recommended)** — Coinbase L2, low fees, easy fiat on-ramps (especially for US and global Coinbase users), strong X-user overlap. Alternates: Arbitrum, Polygon.
- Contracts: Solidity + Hardhat / Foundry
- Randomness: Chainlink VRF
- Stablecoin: USDC (strong Base support) / USDT
- Frontend: Next.js / React + ethers.js / wagmi
- Backend (strongly recommended): Node.js + X API v2 for indexing participation, Blue verification, anti-Sybil.

---

## 2. Feature requirements (Weibo lottery parity + stake enhancement)

### 2.1 Entry modes (one per campaign)
| Mode | Description | Matching X action |
|------|-------------|-------------------|
| Retweet lottery | User retweets / quotes the original post | Retweet / Quote |
| Reply lottery | User replies to the original post | Reply |
| Like lottery | User likes the original post | Like |

### 2.2 Participation filters (combinable)
- **Required**: participant must be an X Blue account (Premium + platform-reviewed real account) used by a human.
- Must follow the organizer
- @ specified friends (up to 3)
- Include specified keywords
- Also follow other accounts (up to 1–3)
- Account age / activity thresholds (anti-bot / bulk accounts)
- Other extensible filters (region, etc., off-chain)
- Strict anti-Sybil: multi-account same identity and bulk ops filtered (X API + backend rules + optional on-chain reputation)

### 2.3 Prizes and campaign rules
- Prize types: physical goods, virtual vouchers/codes, stablecoin cash, platform points/NFTs, etc.
- Multiple prize tiers (up to 3 tiers per campaign, up to N winners per tier)
- Max campaign length 30 days
- Suggested per-prize amount cap (configurable; Weibo reference ~¥50,000)
- Timed draw + manual trigger
- Multiple draws on one X post (with limits)

### 2.4 Core: stake as prize-delivery bond
- After declaring total prize value, the organizer must stake = 100% value in stablecoin (USDC, etc.) into the contract.
- **Normal completion**: all prizes delivered (on-chain auto payout or off-chain confirmation) → organizer may request **full stake returned** to the original path.
- **Compensation**: winners who earned a slot but did not receive a prize (timeout, fake prize, etc.) → compensate from stake per preset rules (pro-rata or full).
- Supports partial compensation and dispute arbitration (see section 8 Dispute module).
- Reserve X Money stake / payout interfaces.

### 2.6 Convenience and UX requirements
- **Create lottery**: create quickly via X bot commands or a simplified form; wallet connect ideally once (account abstraction).
- **Enter lottery**: users only need the specified X interactions (retweet / reply / like); eligibility recorded without extra jumps.
- **Claim**:
  - Crypto / stablecoin: auto or one-click to the user’s bound wallet after draw.
  - X Money (future): in-platform payout.
  - Physical: collect details via X DM or a light page when possible.
- Goal: keep publish / enter / claim external jumps to at most one for ordinary users.

### 2.5 Other features
- Fair system randomness (Chainlink VRF)
- On-chain public results + auto-generated result post copy
- Winner notification (off-chain DM / push)
- Export winners (addresses + contact info)
- Upload logistics for physical prizes
- Filter bots / bulk accounts / non-Blue (off-chain X API + backend rules)
- Organizer campaign admin
- Users view participation and win history
- **X Money compatibility reserved**: staking accepts IERC20; admin can add new stake tokens or external attestation adapters for future X Money.

---

## 3. Roles and main flows

### Roles
1. **Organizer**: create campaigns, stake, set rules, fulfill prizes.
2. **Participant**: complete X interactions; system verifies and records eligibility.
3. **Platform admin**: review high-value campaigns, handle disputes, slash stake.
4. **Contract**: auto-run random draw and fund custody.

### Core flow
1. Organizer posts a rules-bearing lottery post on X.
2. Fill campaign info in the DApp (post ID, entry mode, filters, prize value, draw time).
3. Stake equal stablecoin → campaign activates.
4. During the campaign, backend collects eligible participants via X API and submits to the contract (or Merkle proofs).
5. At draw time → call VRF → winners drawn on-chain.
6. Publish results → organizer fulfills (on-chain transfer or off-chain) → request stake refund.

---

## 4. Smart-contract architecture

### 4.1 Module split
| Contract | Responsibility |
|----------|----------------|
| **LotteryFactory** | Create campaigns, manage IDs |
| **Lottery** (or single multi-campaign contract) | Per-campaign / multi-campaign state machine and rules storage |
| **StakingManager** | Receive, lock, return, slash stablecoin; abstract interface with X Money adapter reserved |
| **ParticipantVerifier** (mostly off-chain) | Verify Blue status, human use, anti-Sybil; submit results to contract |
| **PrizePool** | Prize fund custody (optional, separate from stake) |
| **RandomnessConsumer** | Chainlink VRF request and callback |
| **AccessControl / Ownable** | Roles (Admin, Organizer) |

Prefer a **single main contract + modular libraries**, or factory-deployed Lottery instances (isolate high-value campaigns).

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
- `stakeForLottery(uint256 lotteryId, uint256 amount)` → transfer stablecoin, activate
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

## 5. On-chain / off-chain interaction

**Hard problem**: retweet, reply, and like data on X cannot be read purely on-chain.

**Recommended approach (hybrid)**:
1. Backend uses X API (developer account required) to pull eligible users in real time or on a schedule.
2. Backend signs the participant list or builds a Merkle tree and submits to the contract.
3. Contract trusts only authorized backend addresses, or verifies EIP-712 signatures.
4. For higher security, Chainlink Functions can act as an external adapter.

**Prize fulfillment**:
- Stablecoin prizes: transfer directly from PrizePool.
- Physical / virtual prizes: fulfill off-chain; record status on-chain.

---

## 6. Security and risk considerations

- Reentrancy protection (ReentrancyGuard)
- Unpredictable randomness (must use VRF; no blockhash)
- Privilege separation (organizer cannot unilaterally choose winners)
- Strict stake lock timing and state-machine checks
- Backend key security and API rate limits
- Frontend phishing and signing-risk warnings
- Professional audit recommended before formal launch

---

## 8. Detailed risk analysis and improvements

Based on the current design (v0.2), the following highlights gaps that block a “perfect lottery + stake” system and gives concrete contract/process fixes for high-risk items.

### 8.1 High-risk items

**1. Centralized backend trust (core vulnerability)**  
Participant eligibility (Blue, interaction filters, anti-Sybil) fully depends on the off-chain backend + X API list submission. A compromised, malicious, or API-limited backend can directly control winners.

**Improvements**:
- Add a `ParticipantRegistry` module: backend submits Merkle Root + signature, not raw address lists.
- Users may submit challenge proofs during a challenge window (e.g. 24–48 hours) with off-chain evidence + a small on-chain bond, triggering multisig or Admin review.
- Introduce `IParticipantVerifier` so Chainlink Functions or decentralized oracles can replace the backend later.
- Critical functions callable only by authorized backend addresses; record submission hashes for audit.

**2. Blue ≠ guaranteed human (residual Sybil)**  
Blue mainly means Premium + platform review; farmed accounts, studios, or automation can still appear.

**Improvements**:
- Multi-layer off-chain controls: account age ≥ N days, historical interaction quality scores, anomaly detection (burst interactions).
- Contract stores hashed X handles for post-hoc tracing.
- Reporting: any user can bond a small amount to report suspected Sybil accounts; on confirmation, slash related rights and reward the reporter.
- Optional: require wallet bind plus a small on-chain interaction as a “human proof.”

**3. X API dependency and data completeness**  
Rate limits, latency, permission changes, or policy shifts can leave lists incomplete or interrupt service.

**Improvements**:
- “Final snapshot” mechanism: finish collection in a fixed pre-draw window; record snapshot time and Merkle Root on-chain.
- Backend incremental sync + multi-node redundant fetch with source timestamps.
- Degradation path: in extremes, allow organizer to submit supplemental lists (multisig required) and publish raw data for community checks.
- Long term: explore partnerships with X or trusted indexers.

**4. Missing slash and dispute resolution**  
Who decides “fake / undelivered prize” and slashes 100% stake? Single Admin power is too large without a clear arbitration path.

**Improvements**:
- Introduce `DisputeModule`:
  - User or platform may open a dispute within N days after the campaign (with a bond).
  - Stake locks while the dispute is open.
  - Multisig (e.g. 3/5 platform + community) or timelock + governance vote decides slash / return.
- Clear slash conditions and evidence standards (on-chain records + off-chain evidence hashes).
- Partial slash: return a portion based on severity.
- Emit events for all slash ops for public audit.

### 8.2 Medium-risk items (brief)

- **Non-cash prize valuation disputes**: require valuation proofs (invoice / market-price screenshot hashes); high-value campaigns need platform pre-review.
- **Draw timing and list freeze**: Merkle Root must be locked before requesting VRF; no later edits.
- **Stablecoin and fund safety**: prefer USDC; add emergency Pause and timelocked withdrawals; consider an insurance fund.
- **UX barriers**: offer account abstraction (AA) or social login to lower non-crypto friction.

### 8.3 Adjusted core flow after improvements (summary)

1. Organizer stakes 100% → campaign activates.
2. Backend collects Blue-eligible participants → builds Merkle Root → submits to contract.
3. After challenge period, Root locks.
4. Request Chainlink VRF → draw winners against the Root.
5. After fulfillment, organizer requests stake refund; disputes enter Dispute flow if any.

---

## 9. Next steps (updated)

1. Confirm improvement priorities (especially Merkle + challenge and Dispute module).
2. Write a Solidity skeleton that includes the above improvements.
3. Design backend participant verification and Merkle generation.
4. Stand up a minimal runnable prototype and test dispute scenarios.

---

## 10. Unlimited-convenience detail plan (v0.5)

### 10.1 Design principles
- **X first**: if it can be done inside X, do not jump out.
- **Bind once, reuse**: after wallet ↔ X account linkage, later ops should feel invisible.
- **Automate first**: auto payout, notify, and refund whenever possible.
- **Degrade gracefully**: extremes still have a path, but the main path stays minimal.

### 10.2 Create lottery (organizer) — goal: one light action

**Ideal path (recommended main path)**:
1. Organizer posts on X (normal rules + prize copy).
2. Reply to the official bot (or @ the bot) with a simple command, e.g.:  
   `@XLotteryBot create type:retweet prize:100USDC draw:2026-12-01`
3. Bot DMs a **one-time light link** (or future in-X embed) only to:
   - Confirm total prize value
   - Connect / confirm the bound wallet
   - One-click stake 100% bond (AA supported; platform may sponsor gas)
4. After successful stake, the bot comments under the original post “Verified lottery #LotteryID” and locks the campaign.

**Further optimizations**:
- “Template posts”: bot generates standard lottery copy; organizer one-click publishes.
- Unbound wallets: first stake guides bind (social login + AA wallet creation); later creates need no reconnect.
- High-value campaigns can optionally add platform pre-review (bot guides proof upload).

### 10.3 Enter lottery (user) — goal: pure X interaction, zero jumps

**Main path**:
- User only completes the specified X action (retweet / reply / like) from a Blue account.
- Backend auto-detects via X API and records eligibility—**no extra user steps**.
- Users can reply to the bot with `check` or use a fixed bot menu to see if they are entered.

**Enhancements**:
- Bot pins a comment under the campaign post showing “current eligible participant count” live.
- Before draw, bot can DM reminders to already-entered users.
- Support “follow + interact” guidance (still entirely inside X).

### 10.4 Claims and result notices — goal: auto credit or finish in X

**Crypto / stablecoin prizes**:
- After draw, contract auto-sends prizes to the user’s pre-bound wallet (or user one-click Claim).
- Bot immediately DMs winners: “Congrats—XX USDC sent to your wallet.”
- Unbound winners: bot guides one bind, then auto backfill payout.

**X Money prizes (future)**:
- Reserved interfaces: after draw, system requests payout from X, or issues a claimable X Money voucher.
- Users finish claiming entirely inside X.

**Physical / virtual voucher prizes**:
- Bot DMs winners a **minimal info form** (address / contact only); organizers export from admin.
- After shipping, organizer uploads tracking; bot notifies the winner.

**Bond handling**:
- After all prizes are confirmed delivered, organizer requests refund in bot or light page; stake returns to original path.
- On non-delivery: enter compensation; stake auto- or arbitration-allocated to affected winners per rules.

### 10.5 Key capabilities enabling convenience

| Capability | Role | Approach |
|------------|------|----------|
| Account abstraction (AA) | Gasless, social recovery, one-click ops | ERC-4337 + platform-sponsored gas |
| X account ↔ wallet bind | Bind once, lasting link | Signature verification + backend mapping |
| Official X bot | Create, query, notify, guide—all in X | X API + Webhook |
| Auto payout | Less manual claiming | Contract transfer or batch airdrop |
| Light embed pages | Only when needed (stake / bind) | Responsive SPA with mobile deep links |
| Result / status push | Users need not poll | Bot DM + post comments |

### 10.6 Perceived jump-count targets

| Action | Ideal jumps | Notes |
|--------|-------------|-------|
| Create lottery | 0–1 | Light jump only on first wallet bind or stake |
| Enter lottery | 0 | Pure X interaction |
| Check eligibility / results | 0 | Bot reply or DM |
| Claim crypto prize | 0 | Auto credit |
| Claim physical prize | 0–1 | In X DM or minimal form |
| Refund stake | 0–1 | Bot command or one-click confirm |

### 10.7 Extreme degradation
- X API temporarily down: allow organizer to upload participant lists (multisig required) and publish raw data.
- User has no wallet: “platform-custodied claim” (hold prize until bind) or physical-only entry.
- Bot rate-limited: offer a backup web entry, but keep X as the main path.

With the above, ordinary users can **almost entirely publish, enter, and claim inside X**, with at most one very light jump on first wallet bind or stake.

---

**End of document**

Say if you want any rule adjusted, features added, or to move straight into implementation.
