# XLottery internal security review

**Nature: internal code and configuration review—not an independent third-party audit, and not an audit report.**  
Do not present this file, Grok, or this bot’s conclusions as “third-party audited” or a “Grok audit.” Before launch, hire an independent audit firm and provide `audit-prep-brief.md`.

- Review date: 2026-11-29 (Asia/Shanghai, UTC+8)
- Scope: current code in `/workspace/x-lottery` (`contracts/XLottery.sol`, backend, frontend config, tests) and the deployed Base Sepolia instance
- Deployed contract: `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB` (chain ID 84532)
- Compile: solc `0.8.20+commit.a1b79de6`, optimizer 200 runs, evm `paris` (matches Sourcify exact match)

## Trust model (read first)

The contract places much of “who is eligible” and “final winners” trust on the **authorized backend**:

1. Only an authorized backend can `submitParticipantsRoot`. Leaves are `keccak256(abi.encodePacked(address))`; on-chain code does not verify that those addresses are Blue accounts or bound to an X user.
2. VRF only writes the random seed to `lotteryRandomWord`; it does not select winners on-chain.
3. The authorized backend then calls `setWinners` or `setWinnersWithProofs`. Even with `requireWinnerProofs` on, the backend can still pick any qualifying-sized subset of snapshot addresses; proofs only guarantee “winner addresses are in the submitted Merkle root,” not that the selection algorithm or X data is honest.
4. Before `lockSnapshot`, the backend can **repeatedly overwrite** `participantsRoot` and reset `snapshotTime`, extending or restarting the challenge period. That is the current design, not hidden behavior; it is covered in `test/Audit.test.js`.

The X data path (Blue filter, wallet bind, Merkle generation) is entirely off-chain. Without a real X API Bearer, any snapshot is only mock / pre-bound lists—not live X results.

Owner powers are large: change challenge period, dispute params, council, backend auth, VRF params, pause/unpause, cancel lotteries. Guardian can pause but not unpause—sensible separation—but today guardian, treasury, and council are all the deployer.

## Current testnet config (after demo, non-production)

| Parameter | Deploy default | After demo (2026-11-29) |
|-----------|----------------|-------------------------|
| `challengePeriod` | 24 hours | **30 seconds** |
| `disputeWindow` | 7 days | **1 hour** |
| `disputeBondAmount` | 0 | 0 |
| `resolutionDelay` | 0 | 0 |
| `requireWinnerProofs` | false | **true** |
| `authorizedBackends` | none | deployer `0xb3124eea2a0dCcD4aeF624185Fea7F615b652435` |
| `guardian` / `treasury` / 1-of-1 council | deployer | deployer |
| `nativePayment` | false, then set true after deploy | true |
| Stake token | per `createLottery` | demo uses Mock USDC `0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448` (**anyone can mint**) |

Short windows, proofs on, and Mock USDC were for finishing the testnet flow the same day. **Do not call this instance production-ready.** Steps to restore production defaults are in `PRODUCTION-RUNBOOK.md`.

## Findings

Ratings are internal severity for a future formal audit—not audit conclusions.

### High: centralized trust in authorized backend and owner

- A malicious or compromised backend can submit an arbitrary snapshot and still designate winners from that snapshot under proof mode.
- A malicious owner can set `challengePeriod` to 0 (no lower bound), replace the council with themselves, authorize themselves as backend, and call `setWinners` when proofs are off (proofs are on on current testnet).
- Recommendation: separate production backend from owner; use a multisig owner; keep `requireWinnerProofs=true`; add lower bounds or freeze window-changing owner functions; publish verifiable off-chain snapshot logs.

### Medium: `submitParticipantsRoot` can be overwritten before lock

- Status stays `Staked`; overwriting the root resets the challenge clock. Useful for corrections, but also lets the backend swap the root just before lock.
- Recommendation: product-wise allow only one submit, or require overwrites within a short window after first submit, or emit clearer “root replaced” ops alerts. Current tests lock this behavior in.

### Medium: prize fulfillment is largely honor-system

- `markPrizesDistributed` only changes status; it does not transfer. Off-chain fulfillment (e.g. social-platform prizes) cannot be verified by the contract.
- `distributeCryptoPrize` can pay published winners from the 100% stake, but it is not automatic—the organizer or owner must call it.
- Disputes and compensation depend on the council (currently 1-of-1) intervening within the window.
- Recommendation: if on-chain payout is promised, require payment from stake; if off-chain payout remains, say so clearly in product copy and keep adequate dispute bonds and council process.

### Medium: testnet Mock USDC is freely mintable

- `MockERC20.mint` has no access control. Use only for local/testnet demos. Official USDC (`0x036CbD53842c5426634e7929541eC2318f3dCF7e`) could not be minted this round; deployer balance was 0.
- Production must use official or audited stablecoins; never put this Mock on mainnet.

### Low: unbounded window and bond parameters

- `setChallengePeriod` / `setDisputeParams` accept 0. That is how the testnet windows were shortened. In production that is a switch that can disable user protections.
- `vrfFulfillmentTimeout` does have a ≥ 1 hour lower bound.

### Low: participant count vs `winnerCount` not checked at submit or lock

- If eligible addresses are fewer than `winnerCount`, VRF fees may already be spent but `setWinners` will fail. The backend should check before submitting the root; the contract could also reject at `lockSnapshot` (though the root has no count metadata).

### Low: pause asymmetry

- Pause blocks create, stake, draw request, set winners, refund, and mark prizes, but `fulfillRandomWords` and `raiseDispute` still work (covered by tests). That is usually correct; ops should know pause does not stop VRF callbacks.

### Info: constructor sets all admin roles to deployer

- guardian, treasury, and 1-of-1 council start as `msg.sender`. Fine for testnet; must change for production. The runbook and `scripts/apply-launch-defaults.js` are ready but not run (and should not run until real addresses are filled).

## Existing hardening (covered by tests; treat as prior fixes/guards)

From the current suite (`Audit.test.js`, `Security.test.js`, `Backend.test.js`, etc.)—not new audit conclusions from this pass:

- Before the dispute window closes, `refundStake` is blocked even after `markPrizesDistributed`
- Winner lists cannot be overwritten; non-snapshot addresses are rejected in proof mode; with `requireWinnerProofs` on, proof-less `setWinners` is forbidden
- `distributeCryptoPrize` decrements stake and rejects non-winners
- With bond 0, unrelated bystanders cannot dispute; with a configured bond they can
- Organizer can cancel and reclaim stake before draw; cannot cancel after a successful draw; stuck in `Drawing` requires waiting for `vrfFulfillmentTimeout`
- Fee-on-transfer tokens are rejected so 100% stake is actually received
- Pause/unpause: owner or guardian can pause; **only owner can unpause**
- Dispute bonds can be returned after compensation or confiscated on rejection; council can be 2-of-3; resolutions can be timelocked; partial slash with remaining stake refund is supported
- Backend bind messages check chainId and expiry; snapshots can persist and finalize in a new process
- Migrated to Chainlink VRF v2.5; testnet subscription pays with native ETH; contract has Sourcify exact-match verification

## Observations from this testnet flow

- `callbackGasLimit = 200000` was enough for this `fulfillRandomWords` on Base Sepolia (fulfillment tx `0x12713c181f5c1ef0d1a05d3ec4c4c3b6fa6a6ffc95f34b6b195df36842907066`). If callback logic grows later, raise the limit first so draws do not stick in `Drawing`.
- Demo lottery 0 fully reached `setWinnersWithProofs`. VRF fulfillment was fast (within about a minute). That does not extrapolate to mainnet latency or reliability.

## Explicitly not covered

- No formal verification, fuzzing, economic modeling, or professional pentest
- Chainlink VRF coordinator, official USDC, and RPC providers themselves were not assessed
- Production backend custody, key management, X API quotas, and compliance (not yet written) were not reviewed
- Frontend account abstraction remains a stub (`src/aa/extensionPoint.js`)
- The author of this file is not an independent auditor
