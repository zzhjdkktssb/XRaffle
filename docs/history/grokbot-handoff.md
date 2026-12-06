> **Historical.** Handoff from 2026-11-26, when the project was a skeleton. Winner selection here is described as the backend choosing winners and calling `setWinners`. The current contracts derive winning indexes on-chain from the VRF word. Use the repository README, not this file, for the current deployment.

# X Raffle project — Grok Bot handoff

**Handoff date**: 2026-11-26  
**Current stage**: Contract skeleton + tests + deploy scripts + backend skeleton are done; ready for full implementation and integration.

---

## 1. Core project goal

Build an X (Twitter) raffle system with feature parity close to Weibo’s raffle platform, with these extra constraints:

- **Creating a raffle requires staking 100% of the prize value in stablecoins** as a “prize delivery bond.”
  - All prizes delivered successfully → stake returned to the organizer.
  - A winner is listed but does not receive the prize → compensate from the stake.
- **Only Blue-V (X Premium verified) accounts may participate**, with strict anti-Sybil rules.
- Support stablecoins / crypto as automatically distributed prizes, and leave room for a future X Money integration.
- **Convenience first**: publish, enter, and claim as much as possible inside X; minimize external jumps.

---

## 2. Confirmed key requirements

| Item | Detail |
|------|--------|
| Entry mode | Repost / reply / like (one mode per raffle) |
| Filters | Follow, @friends, keywords, also-follow others, etc. + **mandatory Blue-V** |
| Stake ratio | 100% |
| Target chain | **Base** (recommended: low fees + Coinbase-friendly) |
| Randomness | Chainlink VRF |
| Participant verification | Merkle root + challenge period |
| Winner selection | Hybrid: VRF provides the seed; backend computes from the Merkle tree and calls `setWinners` |
| Convenience | X bot helpers, account abstraction, auto payouts, near-zero jumps |

---

## 3. Current code inventory

### Smart contracts
- `XLottery.sol` — main contract (stake bond, Merkle, VRF, compensation, state machine)
- `MockVRFCoordinator.sol` — local VRF mock

### Tests
- `XLottery.test.js` — basic flow + full VRF request → callback → `setWinners` (3 passing)

### Deploy
- `deploy.js` — Hardhat deploy script
- `hardhat.config.js` — Sepolia / Base Sepolia / Polygon Amoy / Arbitrum Sepolia configured
- `../../DEPLOY.md` — deploy notes
- `.env.example` — env template

### Backend
- `backend-index.js` — Node.js backend skeleton
  - Merkle root generation and submit
  - X API Blue-V checks (`isBlueVerified` / `fetchBlueParticipants`)
  - Event-driven auto draw (listen for `RandomnessRequested` → wait for Drawn → auto `setWinners`)
- `backend.env.example` — backend env template

### Design docs
- `feature-list-and-architecture.md` — full design (v0.5), including risk analysis, convenience plans, and architecture

---

## 4. Core contract flow (summary)

```
createLottery → stakeForLottery (100%) → submitParticipantsRoot
→ lockSnapshot (after challenge period) → requestDraw (VRF)
→ fulfillRandomWords → setWinners (backend)
→ markPrizesDistributed → refundStake
or raiseDispute → compensateWinner
```

---

## 5. Suggested next steps for Grok Bot

1. **Finish the backend** — done locally: wallet bind signature checks (now include chainId + expiry), select winners from on-chain `lotteryRandomWord` / `RandomnessFulfilled`, Blue-V filter and paginated client. Still missing a real X API Bearer and live subscription.
2. **Minimal frontend prototype** — done (local Hardhat): create / stake / status and winner board; injected wallet + local test accounts only on chainId 31337. Account abstraction is still reserved, not shipped.
3. **Testnet deploy verification** — not done. Do not deploy to Base Sepolia without clear authorization and test funds / VRF subscription.
4. **Security hardening** — done locally (`npx hardhat test` should all pass):
   - Full dispute path: bond, 7-day window, evidence hash, council multisig, optional `resolutionDelay` timelock, partial slash, restore status after dismiss.
   - Emergency pause: owner or guardian can `pause`; **only owner can `unpause`**. VRF callbacks and dispute paths still work while paused.
   - Fixes after red/blue review: after completion notice, stake refunds wait for the dispute window; `distributeCryptoPrize` deducts `stakeAmount` and can only pay listed winners; `setWinners` is not overwriteable; optional forced Merkle proofs (`setRequireWinnerProofs(true)`); `cancelLottery` before draw / after VRF timeout; zero-bond disputes limited to stakeholders; fee-on-transfer tokens rejected; bind signatures include chainId/expiry; snapshots can be persisted.

---

## 6. Key file paths (artifacts)

- Design doc: `feature-list-and-architecture.md`
- Main contract: `XLottery.sol`
- Mock VRF: `MockVRFCoordinator.sol`
- Backend: `backend-index.js`
- Deploy script: `deploy.js`
- Hardhat config: `hardhat.config.js`

---

**Handoff complete.**  
Provide this document with the code files above to Grok Bot to continue development seamlessly.
