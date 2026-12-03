# XRaffle

XRaffle (historically named XLottery in the contracts) is for giveaway campaigns announced on X. Participants enter for free—no payment, no stake. Organizers fund the prize and lock 100% of the declared prize value on-chain until it is paid to winners or returned.

This is not an official X product, is not approved by X, and has not had a third-party audit. The `launch-defaults.example.json` in this repo is only an example—do not apply it to the current Base Sepolia deployment with shortened windows.

## What is in this repo

- `frontend/`: the current Chinese UI (Vite, React, wagmi, viem). This is the frontend in use; do not overwrite it with older UI from a zip archive.
- `contracts/`: `XLottery.sol`, test token `MockERC20.sol`, local `MockVRFCoordinator.sol`, and `contracts/test/FeeOnTransferERC20.sol`.
- `backend/` and `backend-index.js`: Node backend. Default `X_CLIENT_MODE=mock`—does not call `api.x.com` or `api.twitter.com`.
- `test/`: Hardhat tests covering the contracts, backend, local demo, and X API client mocks.
- `scripts/`: deploy, local demo, testnet flow, and VRF helper scripts.
- Docs: `DEPLOY.md`, `PRODUCTION-RUNBOOK.md`, `X-API-integration-notes.md`, `internal-security-review.md`, `audit-prep-brief.md`, plus deploy reports and design notes. The internal review is not a third-party audit.

`contracts/XLottery.sol` matches the Sourcify exact match for the Base Sepolia deployment (and the same file in the archive), so it was not changed. `contracts/MockERC20.sol` keeps the deployed Mock USDC Sourcify source (constructor mints an initial supply to the deployer). The archive version lacks that mint and uses different parameter names, so it was not overwritten.

## What you can do now

With a wallet connected, the frontend can browse and create campaigns, approve and stake 100% of the prize, view status, assemble a demo participant list locally, have an authorized backend submit a Merkle snapshot and request Chainlink VRF, write winners back with proofs, then transfer, mark distributed, raise disputes, cancel, or refund remaining stake.

Eligibility checkboxes and “Sign in with X” exist only in this browser. The login button is disabled—it does not call X APIs and is not shown as verified. The page will not like, follow, or repost on your behalf.

In mock mode the backend can bind and snapshot from a prepared list. Bearer, OAuth, and private-key fields in `backend.env.example` and `backend/base-sepolia.env.example` are empty.

## What is not here

- No live Sign in with X, and no usable X API credentials
- No verified likes, follows, replies, or Premium status
- Not a production deployment, and not an X-approved product
- No third-party security audit. `internal-security-review.md` is an internal review only

## Deployed Base Sepolia contracts

| Item | Value |
| --- | --- |
| Chain | Base Sepolia, chain ID `84532` |
| RPC | `https://sepolia.base.org` |
| XLottery | `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB` |
| Mock USDC | `0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448` (6 decimals; mintable on testnet) |

Browsers hitting the official RPC send a User-Agent by default. Scripts that call it directly may get 403—add a browser User-Agent, or use another Base Sepolia RPC.

This deployment has `requireWinnerProofs` enabled, and the challenge and dispute windows were shortened. Treat on-chain reads as source of truth; do not treat these as production parameters. Fuller deploy notes are in `Base-Sepolia-deploy-report.md` and `DEPLOY.md`.

## Run the frontend

```bash
cd frontend
npm install
npm run dev
```

The dev server listens on `43127`. Without creating a `.env`, it still connects to the public testnet addresses above. To override addresses, copy `frontend/.env.example` to a machine-local `frontend/.env.local`. Do not commit `.env` or `.env.local`.

`VITE_ENABLE_LOCAL_ACCOUNTS` is `false` in the example config. Local Hardhat demo accounts from `frontend/src/wallet/localAccounts.js` are registered only when that flag is `true` and `VITE_CHAIN_ID=31337`. That file holds only the publicly documented local private keys.

## Run contract tests and the backend

From the repo root:

```bash
npm install
npm test
npm run backend
```

`PRIVATE_KEY` in the root `.env.example` is empty. Copy to `.env`, fill locally, and do not commit. Backend examples keep `X_CLIENT_MODE=mock`. For the testnet backend example see `backend/base-sepolia.env.example` and start with `npm run backend:base-sepolia`—still no live X access by default.

`npm run local:setup` writes `frontend/.env.local` with contract address variable `VITE_XLOTTERY_ADDRESS`, matching the current frontend. Those scripts only write local env files; they do not replace `frontend/src`.
