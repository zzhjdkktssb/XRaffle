# XLottery production runbook (production defaults)

This runbook covers what the owner must do **later** to restore or set production defaults on the testnet contract (or a future mainnet contract) after demo configuration.

**The current Base Sepolia deployment is not production configuration and must not go live in this state.** For the demo, the challenge period was set to 30 seconds, the dispute window to 1 hour, and the deployer was authorized as backend. That was only so the flow could finish the same day.

The internal code review in this repo is **not** an independent third-party audit and does not replace a report from a professional audit firm. Mainnet keys and a formal launch are out of scope for this work.

## Deployed testnet (reference only)

| Item | Value |
|------|-------|
| Network | Base Sepolia, chain ID 84532 |
| XLottery | `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB` |
| Current owner / demo backend | `0xb3124eea2a0dCcD4aeF624185Fea7F615b652435` |
| Demo stake token (anyone-mintable Mock USDC) | `0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448` |
| Official Base Sepolia USDC (not used in this demo; deployer balance 0) | `0x036CbD53842c5426634e7929541eC2318f3dCF7e` |
| Frontend | `frontend/.env.local` (no private keys) |
| Backend example | `backend/base-sepolia.env.example`; run `npm run backend:base-sepolia` (default `X_CLIENT_MODE=mock`) |

## Recommended production defaults

Do not run the script until real addresses and bond amounts are filled in.

| Parameter | Constructor / deploy default | Current testnet (after demo) | Recommended production |
|-----------|------------------------------|------------------------------|------------------------|
| `challengePeriod` | 24 hours | 30 seconds | **24 hours** (or longer) |
| `disputeWindow` | 7 days | 1 hour | **7 days** (or longer) |
| `disputeBondAmount` | 0 | 0 | Non-zero stake-token amount set by product (discourage frivolous disputes) |
| `resolutionDelay` | 0 | 0 | Recommend at least a **24 hour** timelock |
| `requireWinnerProofs` | false | **true** (enabled for demo) | **Keep true** |
| `vrfFulfillmentTimeout` | 7 days | 7 days | Keep ≥ 1 hour; recommend 7 days |
| `nativePayment` | false → set true after deploy | true | Choose based on subscription funding; current subscription uses native ETH |
| `authorizedBackends` | empty, then deployer | deployer | Dedicated backend address; revoke the test deployer if unused |
| `guardian` / `treasury` | deployer | deployer | Separate ops / treasury addresses |
| `council` / `councilThreshold` | deployer 1-of-1 | deployer 1-of-1 | Multi-member council with a sensible threshold (e.g. 2-of-3) |

`setChallengePeriod` and `setDisputeParams` have **no on-chain lower bounds**. If the owner key is compromised, windows can be set back to 0. After launch, move ownership to a multisig and avoid changing windows further when possible.

## Option A: fill config then run the script (recommended)

1. Copy `launch-defaults.example.json` to `launch-defaults.json` (do not commit files with real ops addresses, and never commit secrets).
2. Fill real `authorizedBackend`, `guardian`, `treasury`, `council`, `councilThreshold`, `disputeBondAmount`, `resolutionDelaySeconds`. Zero addresses are rejected by the script.
3. The script requires challenge and dispute windows of at least 24 hours, and sets `requireWinnerProofs` from the config (example value is `true`).
4. Run only after confirmation:

```bash
APPLY_LAUNCH_DEFAULTS=YES LAUNCH_DEFAULTS_PATH=./launch-defaults.json \
  npx hardhat run scripts/apply-launch-defaults.js --network baseSepolia
```

Do not run without a filled config or confirmation. Do **not** apply production windows to the current testnet demo immediately—that would break the short-window demo in progress.

## Option B: owner calls one by one

From the owner account (block explorer or a connected Hardhat console):

1. `setChallengePeriod(86400)`
2. `setDisputeParams(604800, <bondAmount>, <resolutionDelay>)`
3. `setRequireWinnerProofs(true)`
4. `setAuthorizedBackend(<productionBackend>, true)`, and if needed `setAuthorizedBackend(<testnetDeployer>, false)`
5. `setGuardian(<guardian>)`, `setTreasury(<treasury>)`
6. `setCouncil([<member1>, <member2>, ...], <threshold>)`
7. To move ConfirmedOwner to a multisig: follow Chainlink `ConfirmedOwner` two-step transfer (`transferOwnership` / `acceptOwnership`); rehearse on testnet first.

## Backend and X API

- There is no real X API Bearer yet. The testnet backend defaults to `X_CLIENT_MODE=mock`.
- To go live later: put `X_BEARER_TOKEN` in `backend/.env` (gitignored), set `X_CLIENT_MODE=live`, never commit that file, and never put Bearer or private keys in `frontend/.env.local`.
- Wallet bind messages must include `BIND_CHAIN_ID=84532` (or the matching mainnet chainId) to prevent cross-chain replay. Users must sign the bind message before the backend maps an X user to a wallet.
- Snapshots and draws depend on a **trusted authorized backend**: it submits the Merkle root and, after the VRF callback, calls `setWinnersWithProofs`.

## Stake token

- Demo Mock USDC is mintable by anyone and must not be used in production.
- Production should use official USDC on the target network (or an audited stablecoin), and must not be fee-on-transfer (the contract rejects under-received transfers).
- Official Base Sepolia USDC: `0x036CbD53842c5426634e7929541eC2318f3dCF7e`. Deployer balance was 0 this round with no mint rights, so it was not used for the demo.

## Still required externally before launch

- Obtain a real X API Bearer and rehearse bind + snapshot with real Blue interactions.
- User-signed actions: wallet bind, organizer stake / mark prizes / refund, participant disputes, etc.
- Commission an **independent third-party audit firm** for a formal audit (the internal review in this repo does not count).
- Prepare mainnet keys, a mainnet VRF subscription, and a mainnet stablecoin before considering a mainnet deploy.
