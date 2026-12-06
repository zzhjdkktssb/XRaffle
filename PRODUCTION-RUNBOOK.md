# XLottery production runbook (production defaults)

This runbook describes what the owner must do **later** to restore/set production defaults on a testnet contract (or a future mainnet contract) that was left in a "demo configuration."

**The current Base Sepolia deployment is not a production configuration and must not go live in this state.** For the demo, the challenge period was shortened to 30 seconds, the dispute window to 1 hour, and the deployer was set as the authorized backend. Those changes exist only so the flow can be walked through in a single day.

This repository's internal code review is **not** an independent third-party audit and does not replace a report from a professional audit firm. Mainnet keys and a formal launch are out of scope for this pass.

## Deployed testnet (reference only)

| Item | Value |
|------|-------|
| Network | Base Sepolia, chain ID 84532 |
| XLottery | `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB` |
| Current owner / demo backend | `0xb3124eea2a0dCcD4aeF624185Fea7F615b652435` |
| Demo stake token (anyone-can-mint Mock USDC) | `0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448` |
| Official Base Sepolia USDC (not used in this demo; deployer balance 0) | `0x036CbD53842c5426634e7929541eC2318f3dCF7e` |
| Frontend | `frontend/.env.local` (no private keys) |
| Backend sample | `backend/base-sepolia.env.example`; run `npm run backend:base-sepolia` (default `X_CLIENT_MODE=mock`) |

## Recommended production defaults

Do not run the script until real addresses and bond amounts are filled in.

| Parameter | Constructor / deploy-time default | Current testnet (after demo) | Recommended production value |
|-----------|-----------------------------------|------------------------------|------------------------------|
| `challengePeriod` | 24 hours | 30 seconds | **24 hours** (or longer) |
| `disputeWindow` | 7 days | 1 hour | **7 days** (or longer) |
| `disputeBondAmount` | 1 (smallest unit) | 0 (old deploy) | Non-zero; example `1000000` smallest units; snapshotted per campaign at creation, later global changes do not affect in-flight campaigns |
| `claimPeriod` | 7 days | Field absent on old deploy | **7 days**. Unclaimed stake waits until both dispute window and claim period end |
| `resolutionDelay` | 0 | 0 | Suggest at least a **24 hours** timelock |
| Winner proofs | Always required | Could be disabled on old deploy | **No off switch**. Proofs must match VRF-derived indices |
| `callbackGasLimit` | 200000 | No bounds on old deploy | 100000 to 2500000 |
| `vrfFulfillmentTimeout` | 7 days | 7 days | 1 hour to 30 days; suggest 7 days |
| `nativePayment` | false | Later set to true on old deploy | Choose based on subscription funding |
| `authorizedBackends` | empty | deployer | A backend address distinct from owner, guardian, and treasury |
| `guardian` / `treasury` | Not set separately | deployer | Distinct from each other and from owner and backend |
| `council` / `councilThreshold` | deployer 1-of-1 | deployer 1-of-1 | At least 2-of-3. The script rejects lower configs |
| `allowedStakeTokens` | Allowlist on by default | Old deploy had no allowlist | Allow only the stablecoins you intend to use |

When a campaign is created, challenge period, dispute window, dispute bond, claim period, and timelock are written into that campaign; later global parameter changes do not apply retroactively. After a snapshot is submitted, neither the organizer nor the owner can unilaterally cancel; cancellation requires randomness timeout or a council resolution. Winners call `claim`. The owner should move to a multisig. Code cannot substitute for a multisig deployment.

## Option A: Fill config, then run the script (recommended)

1. Copy `launch-defaults.example.json` to `launch-defaults.json` (do not commit a file that contains real ops addresses; never commit secrets).
2. Fill in real `authorizedBackend`, `guardian`, `treasury`, `council`, `councilThreshold`, `disputeBondAmount`, and `resolutionDelaySeconds`. Zero addresses are rejected by the script.
3. The script requires challenge period at least 24 hours, dispute window at least 72 hours, claim period at least 24 hours, bond at least 1, council at least 2-of-3, and four distinct addresses for owner, backend, guardian, and treasury. Winner proofs cannot be disabled.
4. Run only after confirmation:

```bash
APPLY_LAUNCH_DEFAULTS=YES LAUNCH_DEFAULTS_PATH=./launch-defaults.json \
  npx hardhat run scripts/apply-launch-defaults.js --network baseSepolia
```

Do not run without filled config and confirmation. Do **not** immediately apply production windows to the current testnet demo, or short-window demos in progress will break.

## Option B: Owner calls one by one

From the owner account (block explorer or a connected Hardhat console) call:

1. `setChallengePeriod(86400)`
2. `setDisputeParams(604800, <nonZeroBond>, <resolutionDelay>)`
3. `setClaimPeriod(604800)`, `setCallbackGasLimit(200000)`, `setVrfFulfillmentTimeout(604800)`
4. `setStakeTokenAllowed(<stablecoin>, true)`
5. `setAuthorizedBackend(<productionBackend>, true)`, and if needed `setAuthorizedBackend(<testnetDeployer>, false)`
6. `setGuardian(<guardian>)`, `setTreasury(<treasury>)` — three addresses distinct from owner and backend
7. `setCouncil([<member1>, <member2>, <member3>], 2)`
8. To move ConfirmedOwner to a multisig: follow Chainlink `ConfirmedOwner` two-step transfer (`transferOwnership` / `acceptOwnership`), and practice on testnet first.

## Backend and X API

- If `X_CLIENT_MODE` is unset, the backend fails immediately and will not silently fall back to mock. Explicit `X_CLIENT_MODE=mock` is also rejected when `NODE_ENV=production`.
- For live data, put `X_BEARER_TOKEN` and the OAuth client id into gitignored `backend/.env`, and set `X_CLIENT_MODE=live`. Do not commit that file, and do not put Bearer tokens or private keys in frontend env files. This repository does not call live `api.x.com`.
- Login `state` and PKCE `code_verifier` stay server-side only. Binding nonces are issued by the server and expire. Do not trust a caller-supplied `authenticatedUser`.
- The backend refuses to submit when a snapshot is incomplete, reply search exceeds 7 days, or Premium status is past TTL. The authorized backend submits only the Merkle root. Winner proofs can be submitted by anyone, but ranks must equal the on-chain indices derived from the random word.

## Stake tokens

- Demo Mock USDC can be minted by anyone and must not be used in production.
- Production should use the network's official USDC (or an audited stablecoin), call `setStakeTokenAllowed` first, and confirm it is not a fee-on-transfer token (the contract rejects under-delivery).
- Official Base Sepolia USDC: `0x036CbD53842c5426634e7929541eC2318f3dCF7e`. This round the deployer balance was 0 and there was no mint authority, so it was not used for the demo.

## Items that must still be completed externally before launch

- Obtain real X API Bearer and OAuth credentials, and rehearse binding plus snapshot with real engagement. Those credentials are not in the code.
- Move owner to a multisig; council at least 2-of-3; keep treasury, guardian, and backend addresses separate. Ops must deploy those addresses; they must not be hard-coded in the repo.
- Commission an **independent third-party audit firm** for a formal audit. This repository's internal review and these fixes are not that audit.
- Prepare mainnet keys, a mainnet VRF subscription, and mainnet stablecoin before considering a mainnet deploy. Do not send mainnet transactions with this code as-is.
