> **Historical — pre-fix design.** This review describes the deprecated contract `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB` and an earlier Merkle and winner design (address-only leaves, a backend-chosen winner list, and a switch to turn proofs off). Those are not the rules in the current contracts. Current deployment: XLottery `0x46C04AfDCbae97645B56Cf71EC71aa7E8b20fAa1`, XLotteryLogic `0x5EDecD51462b075905E1438E345D51bbC64bab5F`. Read `contracts/` and `test/` for current behavior. This file is not a third-party audit.

# XLottery internal security review

**Nature: internal code and configuration review — not an independent third-party audit, and not an audit report.**  
Do not present this file, Grok, or this bot's conclusions as "passed a third-party audit" or a "Grok audit." Before launch, hire an independent audit firm. The old prep note is `audit-prep-brief.md` in this folder.

- Review date: 2026-11-29 (Asia/Shanghai, UTC+8)
- Scope: current code in `/workspace/x-lottery` (`contracts/XLottery.sol`, backend, frontend config, tests) and the deployed Base Sepolia instance
- Deployed contract: `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB` (chain ID 84532)
- Compile: solc `0.8.20+commit.a1b79de6`, optimizer 200 runs, evm `paris` (matches Sourcify exact match)

## Trust model (read first)

The contract places a large share of trust for "who is eligible" and "the final winner set" on the **authorized backend**:

1. Only an authorized backend can `submitParticipantsRoot`. Leaves are `keccak256(abi.encodePacked(address))`; the chain does not verify that those addresses are blue-check accounts or bound to a specific X user.
2. VRF only writes the random seed into `lotteryRandomWord`; it does not select people on-chain.
3. The authorized backend then calls `setWinners` or `setWinnersWithProofs`. Even with `requireWinnerProofs` on, the backend can still pick any subset of snapshot addresses that satisfies the count; proofs only guarantee "the winner address is in the submitted Merkle root," not that the selection algorithm or X data is honest.
4. Before `lockSnapshot`, the backend can **repeatedly overwrite** `participantsRoot` and reset `snapshotTime`, extending or restarting the challenge period. This is the current implementation, not hidden behavior; it is covered by tests in `test/Audit.test.js`.

The X data path (blue-check filtering, wallet binding, Merkle generation) is entirely off-chain. Without a real X API Bearer, any snapshot can only be mock / pre-bound roster data and must not be treated as live X results.

Owner power is broad: challenge period, dispute params, council, backend authorization, VRF params, pause/unpause, cancel lottery. Guardian can pause but not unpause — a reasonable separation of duties — but currently guardian, treasury, and council are all the deployer.

## Current testnet configuration (after demo, non-production)

| Parameter | Deploy-time default | After demo (2026-11-29) |
|-----------|---------------------|-------------------------|
| `challengePeriod` | 24 hours | **30 seconds** |
| `disputeWindow` | 7 days | **1 hour** |
| `disputeBondAmount` | 0 | 0 |
| `resolutionDelay` | 0 | 0 |
| `requireWinnerProofs` | false | **true** |
| `authorizedBackends` | none | deployer `0xb3124eea2a0dCcD4aeF624185Fea7F615b652435` |
| `guardian` / `treasury` / 1-of-1 council | deployer | deployer |
| `nativePayment` | false; set true after deploy | true |
| Stake token | Per-campaign via `createLottery` | Demo uses Mock USDC `0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448` (**anyone can mint**) |

Short windows, proofs enabled, and Mock USDC were chosen so the testnet flow could finish in one day. **Do not call this instance production-ready.** Later production-default steps are in `../../PRODUCTION-RUNBOOK.md`. They were written for a future launch, not as a description of the current deployment.

## Findings

Ratings are internal severity for a future formal audit, not audit conclusions.

### High: centralized trust in authorized backend and owner

- A malicious or compromised backend can submit an arbitrary snapshot and, even in proof mode, still designate winners from that snapshot.
- A malicious owner can set `challengePeriod` to 0 (no floor on the function), replace the council with themselves, authorize themselves as backend, and call `setWinners` when proofs are off (proofs are on for the current testnet).
- Recommendations: separate production backend from owner; use a multisig owner; keep `requireWinnerProofs=true`; add floors or freeze windows on owner window-changing functions; keep a public, verifiable off-chain log of snapshots.

### Medium: `submitParticipantsRoot` can be overwritten before lock

- Status stays `Staked`; overwriting the root resets the challenge clock. Designed for corrections, but it also lets the backend swap the root just before lock.
- Recommendations: product-wise allow only one submission, or require overwrites within a short window after the first submit, or emit clearer "root replaced" ops alerts. Current tests lock this behavior in.

### Medium: prize delivery is largely an honor system

- `markPrizesDistributed` only changes state; it does not transfer. Off-chain delivery (e.g. social-platform prizes) cannot be verified by the contract.
- `distributeCryptoPrize` can pay declared winners from the 100% stake, but it is not automatic; the organizer or owner must call it.
- Disputes and compensation depend on the council (currently 1-of-1) intervening within the window.
- Recommendations: if on-chain delivery is promised, force payment from the stake; if off-chain delivery remains, say so clearly in product copy and keep adequate dispute bonds and council process.

### Medium: testnet Mock USDC is freely mintable

- `MockERC20.mint` has no access control. Use it only for local/testnet demos. Official USDC (`0x036CbD53842c5426634e7929541eC2318f3dCF7e`) could not be minted this round; deployer balance was 0.
- Production must switch to official or audited stablecoin; never put this Mock on mainnet.

### Low: window and bond parameters have no floors

- `setChallengePeriod` / `setDisputeParams` accept 0. That is exactly how testnet windows were shortened. In production this is a switch that can turn off user protections.
- `vrfFulfillmentTimeout` does have a ≥ 1 hour floor.

### Low: participant count vs `winnerCount` is not checked at submit or lock

- If eligible addresses are fewer than `winnerCount`, VRF fees may already be spent but `setWinners` will fail. The backend should check before submitting the root; the contract could also reject at `lockSnapshot` (though the root has no count metadata).

### Low: pause asymmetry

- Pause blocks create, stake, draw request, set winners, refund, and mark-distributed, but `fulfillRandomWords` and `raiseDispute` still work (covered by tests). That is usually correct, but ops must know pause does not stop VRF callbacks.

### Info: constructor sets all roles to the deployer

- guardian, treasury, and 1-of-1 council start as `msg.sender`. Fine for testnet; must change for production. The runbook and `scripts/apply-launch-defaults.js` are ready but have not been run (and must not be run until real addresses are filled in).

## Existing hardening (covered by tests; treat as prior fixes/guards)

These come from the current test suite (`Audit.test.js`, `Security.test.js`, `Backend.test.js`, etc.), not new audit conclusions from this pass:

- Before the dispute window closes, `refundStake` is blocked even after `markPrizesDistributed`
- Winner lists cannot be overwritten; non-snapshot addresses are rejected in proof mode; with `requireWinnerProofs` on, proof-less `setWinners` is forbidden
- `distributeCryptoPrize` deducts stake and rejects non-winners
- With bond 0, unrelated bystanders cannot dispute; with a configured bond they can
- Before draw, organizer can cancel and reclaim stake; after a successful draw they cannot; stuck in `Drawing` requires waiting for `vrfFulfillmentTimeout`
- Fee-on-transfer tokens are rejected so 100% stake is actually received
- Pause/unpause: owner or guardian can pause; **only owner can unpause**
- Dispute bonds can be refunded after compensation and forfeited on dismissal; council can be 2-of-3; resolutions can use a timelock; partial forfeiture with return of remaining stake is supported
- Backend binding messages check chainId and expiry; snapshots can be persisted and finalized in a new process
- Migrated to Chainlink VRF v2.5; testnet subscription pays with native ETH; contract verified on Sourcify with exact match

## Observations from this testnet flow

- `callbackGasLimit = 200000` was enough for this `fulfillRandomWords` callback on Base Sepolia (fulfillment tx `0x12713c181f5c1ef0d1a05d3ec4c4c3b6fa6a6ffc95f34b6b195df36842907066`). If callback logic grows later, raise the limit first so draws do not stick in `Drawing`.
- Demo lottery 0 fully reached `setWinnersWithProofs`. VRF fulfillment was fast (about 1 minute). That must not be extrapolated to mainnet latency or reliability.

## Explicitly out of scope

- No formal verification, fuzzing, economic modeling, or professional penetration testing
- Chainlink VRF coordinator, official USDC, and RPC providers themselves were not assessed
- Production backend hosting, key management, X API quotas, and compliance that are not yet written were not reviewed
- Frontend account abstraction was described then as a stub (`src/aa/extensionPoint.js`). That file is not in the current tree.
- The author of this file is not an independent auditor
