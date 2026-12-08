<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/xraffle-lockup-dark.svg" />
    <img src="docs/brand/xraffle-lockup.svg" alt="XRaffle" width="360" />
  </picture>
</p>

# XRaffle (XLottery)

XRaffle is a giveaway / raffle tool built for X (formerly Twitter), also called XLottery. The flow is similar to Weibo raffles: the organizer posts, eligible users participate, and the draw happens at the scheduled time.

It is currently a **testnet prototype on Base Sepolia**. It aims to reduce cases where organizers collect engagement and then disappear. It is not a product of X or xAI.

## Why this exists

There are too many fake raffles on X. Organizers never deliver prizes, or they manipulate outcomes, while still attracting large volumes of retweets, likes, and follows that should never have happened. That engagement is empty: it wastes user attention and consumes platform resources.

XRaffle addresses this in two ways: organizers must stake **100%** of the declared prize value in stablecoin into the contract as a delivery bond; draws use on-chain, verifiable randomness so organizers cannot hand-pick winners. Real raffles can be verified; fake raffles become unprofitable.

## Demo (Base Sepolia testnet)

One completed giveaway, from locking the prize through the VRF draw and the winner's claim.

See how the UI evolved: [docs/design-history](docs/design-history/README.md).

![Create a giveaway: 10 mUSDC prize, 1 winner, prize staked at creation](docs/screenshots/01-create-campaign-form.png)

*Create a giveaway: 10 mUSDC prize, 1 winner, prize staked at creation*

![Raffle #1 is Staked: the full 10 mUSDC prize is locked in the contract](docs/screenshots/02-prize-locked-staked.png)

*Raffle #1 is "Staked": the full 10 mUSDC prize is locked in the contract*

![Participant roster of 3 test wallets; local Merkle root shown, on-chain count 3](docs/screenshots/03-participant-roster-merkle-root.png)

*Participant roster of 3 test wallets; local Merkle root shown, on-chain count 3*

![Draw requested, Awaiting randomness from Chainlink VRF](docs/screenshots/04-draw-requested-waiting-vrf.png)

*Draw requested, "Awaiting randomness" from Chainlink VRF*

![Random word returned, prize distributed, locked amount back to 0](docs/screenshots/05-winner-announced-prize-claimed.png)

*Random word returned, prize distributed, locked amount back to 0*

![Winner address selected by the on-chain random word](docs/screenshots/06-winner-address-and-claim-section.png)

*Winner address selected by the on-chain random word*

This was a real end-to-end run of Raffle #1 on Base Sepolia (contract `0x46C04AfDCbae97645B56Cf71EC71aa7E8b20fAa1`) using test wallets and Mock USDC; the winner's claim transaction is https://sepolia.basescan.org/tx/0x542f644a34f6a08be3ba1aef84994fdf50f3b7e9693ff94c370eafccbcf1a8d2 ; the post ID shown is a placeholder.

## What the project does

Participants do not pay and do not stake. The organizer is the one who must lock funds first.

The organizer posts a raffle on X, then creates a campaign here and locks the **full** declared prize amount into the contract. Funds sit in the contract, not in the organizer's wallet. Winners claim their own share from the contract; the organizer cannot change amounts or designate recipients. Any unclaimed remainder can be recovered by the organizer only after the **dispute window and claim period have both ended**, and only if there are no unresolved disputes.

Winners are not named by the organizer. After registration closes, an authorized backend builds a Merkle tree from the participant list and writes only the root on-chain. During the challenge period, others can post a bond and challenge that list; while a challenge is unresolved, the draw stays blocked. Draw randomness comes from Chainlink VRF v2.5. Winning ranks are computed on-chain from that single random word against positions in the list. Anyone can submit matching proofs; proofs that do not match cannot be written into the winner set.

Eligible participants should be real X Premium (blue check) accounts. The backend looks at the paid subscription type returned by the official API **after the user logs in themselves** (Basic, Premium, PremiumPlus); it does not treat a profile badge alone as eligibility. One wallet keeps at most one entry. Follow and other optional conditions can be checked off-chain per campaign rules. Official X API reads and login are implemented in the backend and tested with mock data; **they have not been run against live APIs with real X developer credentials**. The web "Sign in with X" control is currently off. Browser-side eligibility checkboxes stay on that device only and are not treated as verified.

Anyone who believes the roster or payout is wrong can post a bond and open a dispute within the window. Disputes are handled by the on-chain council; outcomes can include dismissal, compensation from the stake, forfeiture, or return of remaining funds. What is locked in the contract is the organizer's money. The testnet council is still the deploy-time default, not a decentralized governance setup.

## Testnet contracts

Currently deployed on **Base Sepolia** (chain ID `84532`). Source is verified on Basescan.

- XLottery contract: `0x46C04AfDCbae97645B56Cf71EC71aa7E8b20fAa1`  
  https://sepolia.basescan.org/address/0x46C04AfDCbae97645B56Cf71EC71aa7E8b20fAa1#code
- XLotteryLogic library: `0x5EDecD51462b075905E1438E345D51bbC64bab5F`  
  Draw, claim, dispute, and challenge accounting live in this library and are called by XLottery.
- Testnet stake token is Mock USDC: `0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448`  
  Symbol `mUSDC`, 6 decimals, name "Mock USDC (Base Sepolia demo)". Anyone can mint. It is not mainnet USDC and must not be treated as real money.

An earlier contract `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB` is **deprecated**. The frontend default (`frontend/config.ts` and `frontend/.env.example`), backend examples, and scripts all point at the current deployment above.

Default timings in the contract source: challenge period 24 hours (minimum 1 hour), dispute window 7 days (minimum 72 hours), claim period 7 days (minimum 1 day). If values were changed on-chain, on-chain reads win. See `DEPLOY.md` for finer deploy and VRF steps.

## Quick start

From the repo root:

```bash
npm install
npx hardhat test
```

`npm test` and `npx hardhat test` run the same suite.

The frontend is Vite + React; the dev server listens on port `43127`:

```bash
cd frontend
npm install
npm run dev
```

You can also run `npm run frontend:dev` from the root. The page opens without creating env files and uses the current deployment above (`0x46C04AfDCbae97645B56Cf71EC71aa7E8b20fAa1`, stake token `0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448`). Copy `frontend/.env.example` to a machine-local `frontend/.env.local` only to override those public addresses, and keep `VITE_ENABLE_LOCAL_ACCOUNTS=false` on testnet.

Backend:

```bash
npm run backend
```

Local `.env` needs `BACKEND_PRIVATE_KEY` and `LOTTERY_ADDRESS` (current contract), and you must set `X_CLIENT_MODE` explicitly. If unset, the backend will neither fall back to mock data nor call X. Use `X_CLIENT_MODE=mock` for local testing. Variable names are in `backend.env.example`; keep secrets on your machine only and do not commit them.

`npm run backend:base-sepolia` reads `backend/base-sepolia.env.example` and then `backend/.env`. The sample address is the current contract. Keep `X_CLIENT_MODE=mock` until you have a real Bearer token. To reuse the deploy key from the root `.env` on this testnet only, set `ALLOW_DEPLOYER_KEY_AS_BACKEND=YES`. Otherwise put `BACKEND_PRIVATE_KEY` in `backend/.env`. That reuse is refused when `NODE_ENV=production`.

To walk through everything locally without X credentials or testnet ETH: from the root run `npm run local:frontend` (starts a local node and writes `frontend/.env.local`), then `npm run frontend:dev`. After staking you can run `npm run local:demo`.

### Optional: Grok parser for one-sentence creation

The create page parses the sentence with local rules in the browser by default. To let Grok read it instead, run the small server endpoint in `frontend/` (`npm run api`, or the Vercel-style function in `frontend/api/`) with `XAI_API_KEY` set **on the server only** (never a `VITE_` variable), then set `VITE_PARSER_API_URL=/api/parse-raffle` for the frontend build. Any failure falls back to the local rules. The key must stay server-side; see [docs/grok-parser.md](docs/grok-parser.md) for deploy options, limits and privacy notes.

## Project status and disclaimer

- This is a testnet prototype for trial and review. It has not had a third-party security audit. An old internal note about an earlier design is not in this repository. It was not a description of the current contracts and it was not an audit.
- It is not deployed to mainnet and must not be treated as a production system or a real-money raffle.
- X and xAI have not approved or endorsed this project.
- Official X API (reading engagement, OAuth login, filtering by subscription type) is implemented and tested with mock responses. It has not been exercised against live `api.x.com` with real developer credentials.
- Testnet locks use mintable Mock USDC.
- The page does not like, follow, or retweet on the user's behalf.

## What's in the repo

- `contracts/`: `XLottery.sol`, `XLotteryLogic.sol`, plus test helpers `MockERC20.sol` and `MockVRFCoordinator.sol`.
- `backend/`, `backend-index.js`: roster, wallet binding, and X API client.
- `frontend/`: English UI (browse, create, stake, campaign detail).
- `test/`: Hardhat tests covering contracts, backend, and mocked X API client behavior.
- `scripts/`: deploy, local demo, and testnet helper scripts. Shared Base Sepolia addresses live in `scripts/lib/baseSepolia.js`.
- Longer notes live in `DEPLOY.md` and `X-API-integration-notes.md`. Those docs are not audit reports.
- Older deploy reports and the early design are in `docs/history/`. Screenshots stay in `docs/screenshots/`. The internal review and the VRF subscription record are not in this repository.

## About the author

The author has no programming background. The code in this repository was written by the AI assistant Grok. The author described requirements and ideas to Grok via voice and chat; Grok wrote the code, tests, and deployment. Product rules and every requirement were designed by the author and confirmed item by item.

This is a project built by someone with zero coding background, working together with AI.

Author on X: [@DwD99999](https://x.com/DwD99999)
