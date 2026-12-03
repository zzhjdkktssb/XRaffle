# XRaffle project — Grok Bot handoff

**Handoff date**: 2026-11-26  
**Current stage**: Contract skeleton + tests + deploy scripts + backend skeleton done; ready for full implementation and integration.

---

## 1. Core project goals

Build an X (Twitter) lottery system with **feature parity to Weibo’s lottery platform**, plus these hard constraints:

- **Creating a lottery requires staking 100% of prize value in stablecoin** as a “prize-delivery bond.”
  - All prizes delivered successfully → stake returned to the organizer.
  - Winners who earned a slot but did not receive a prize → compensate winners from the stake.
- **Only Blue (X Premium real accounts) may enter**, with strict anti-Sybil controls.
- Support stablecoin / crypto as auto-paid prizes, and reserve future X Money integration.
- **Convenience first**: publish, enter, and claim inside X when possible; minimize external jumps.

---

## 2. Confirmed key requirements

| Item | Detail |
|------|--------|
| Entry modes | Retweet / reply / like (one per campaign) |
| Filters | Follow, @ friends, keywords, also-follow others, etc. + **mandatory Blue** |
| Stake ratio | 100% |
| Target chain | **Base** (recommended: low fees + Coinbase-friendly) |
| Randomness | Chainlink VRF |
| Participant verification | Merkle Root + challenge period |
| Winner selection | Hybrid: VRF supplies the seed; backend computes from Merkle then calls `setWinners` |
| Convenience | X bot assist, account abstraction, auto payout, near-zero jumps |

---

## 3. Current code inventory

### Smart contracts
- `XLottery.sol` — main contract (stake bond, Merkle, VRF, compensation, state machine)
- `MockVRFCoordinator.sol` — local VRF mock for tests

### Tests
- `XLottery.test.js` — basic flow + full VRF request → callback → setWinners (3 passing)

### Deploy
- `deploy.js` — Hardhat deploy script
- `hardhat.config.js` — Sepolia / Base Sepolia / Polygon Amoy / Arbitrum Sepolia configured
- `DEPLOY.md` — deploy notes
- `.env.example` — env template

### Backend
- `backend-index.js` — Node.js backend skeleton
  - Merkle Root generation and submit
  - X API Blue verification (`isBlueVerified` / `fetchBlueParticipants`)
  - Event-driven auto draw (listen `RandomnessRequested` → wait Drawn → auto `setWinners`)
- `backend.env.example` — backend env template

### Design docs
- `Feature-list-and-contract-architecture.md` — full design (v0.5), including risk analysis, convenience plan, architecture

---

## 4. Core contract flow summary

```
createLottery → stakeForLottery (100%) → submitParticipantsRoot
→ lockSnapshot (after challenge period) → requestDraw (VRF)
→ fulfillRandomWords → setWinners (backend)
→ markPrizesDistributed → refundStake
or raiseDispute → compensateWinner
```

---

## 5. Suggested next work for Grok Bot

1. **Finish backend** — done locally: wallet-bind signature checks (now include chainId + expiry), winners selected from on-chain `lotteryRandomWord` / `RandomnessFulfilled`, Blue-V filter and paginated client. Still missing a real X API Bearer and live subscriptions.
2. **Minimal frontend prototype** — done (local Hardhat): create / stake / status and winner display; injected wallet + local test accounts only on chainId 31337. Account abstraction remains reserved, not shipped.
3. **Testnet deploy verification** — not done. Do not deploy to Base Sepolia without explicit authorization and without test ETH / VRF subscription.
4. **Security hardening** — done locally (`npx hardhat test` should all pass):
   - Full Dispute: bond, 7-day window, evidence hash, council multisig, optional `resolutionDelay` timelock, partial slash, restore status on rejection.
   - Emergency pause: owner or guardian can `pause`; **only owner can `unpause`**. VRF callback and dispute paths still work while paused.
   - Post red/blue review fixes: after public results, stake refund waits until dispute window ends; `distributeCryptoPrize` decrements `stakeAmount` and can only pay published winners; `setWinners` cannot be overwritten; optional forced Merkle proofs (`setRequireWinnerProofs(true)`); `cancelLottery` before draw / on VRF timeout; zero-bond disputes limited to interested parties; fee-on-transfer tokens rejected; bind signatures include chainId/expiry; snapshots can persist to disk.

---

## 6. Key file paths (artifacts directory)

- Design doc: `Feature-list-and-contract-architecture.md`
- Main contract: `XLottery.sol`
- Mock VRF: `MockVRFCoordinator.sol`
- Backend: `backend-index.js`
- Deploy script: `deploy.js`
- Hardhat config: `hardhat.config.js`

---

**Handoff complete.**  
Provide this document together with the code files above to Grok Bot to continue development seamlessly.
