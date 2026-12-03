# XLottery deploy notes (Base Sepolia prep)

This repo is configured for the Hardhat local network and Base Sepolia. Use these steps later with your own test wallet for a testnet deploy. Do not put private keys in this document.

## VRF version: migrated to v2.5

`XLottery.sol` now inherits `VRFConsumerBaseV2Plus` and requests randomness the official VRF v2.5 way: `s_vrfCoordinator.requestRandomWords(VRFV2PlusClient.RandomWordsRequest({...}))`. Subscription IDs are `uint256`. `extraArgs.nativePayment` defaults to `false` (pay with LINK); after deploy the owner can call `setNativePayment(true)` to pay with native ETH.

References:

- https://docs.chain.link/vrf/v2-5/supported-networks
- https://docs.chain.link/vrf/v2-5/migration-from-v2
- https://docs.chain.link/vrf/v2-5/subscription/create-manage

The Coordinator / Key Hash below are the official Base Sepolia VRF v2.5 parameters (re-checked 2026-11-28). Before testnet you still need to: create and fund a subscription, add the contract as a Consumer, and have test ETH (gas) plus test LINK (or native balance if nativePayment is on).

## Local compile and test

```bash
cd /path/to/x-lottery
npm install
npx hardhat compile
npx hardhat test
npx hardhat run scripts/deploy.js --network hardhat
```

The local deploy script deploys an official-style VRF v2.5 `MockVRFCoordinator`, creates and funds a mock subscription, adds the Consumer, and deploys Mock USDC—no private key required.

Full local demo (no X API / testnet ETH) is in `frontend/README.md`. Common commands: `npm run local:frontend`, then `npm run frontend:dev`; after staking, `npm run local:demo`. Do not copy the root `.env` into `frontend/`.


## Official Base Sepolia VRF v2.5 parameters

Source: https://docs.chain.link/vrf/v2-5/supported-networks (re-checked 2026-11-28)

| Item | Value |
|------|-------|
| VRF Coordinator | `0x5C210eF41CD1a72de73bF76eC39637bB0d3d7BEE` |
| 30 gwei Key Hash | `0x9e1344a1247c8a1785d0a4681a27152bffdb43666ae5bf7d14d24a5efd44bf71` |
| LINK Token | `0xE4aB69C077896252FAFBD49EFD26B5D171A32410` |
| Min / max confirmations | 0 / 200 (contract currently uses `requestConfirmations = 3`, within range) |

Subscription UI: https://vrf.chain.link/base-sepolia  
Create and fund steps: https://docs.chain.link/vrf/v2-5/subscription/create-manage

## Testnet deploy steps (you supply the test account)

### 1. Create a MetaMask test wallet

1. Install MetaMask: https://metamask.io/
2. Create a new wallet, or a new account used only for testnets. Do not export a private key from an account that holds mainnet funds.
3. Manually add Base Sepolia using the official network info (https://docs.base.org/get-started/connect-to-base):
   - Network name: Base Sepolia
   - RPC: `https://sepolia.base.org`
   - Chain ID: `84532`
   - Currency symbol: ETH
   - Explorer: https://sepolia.basescan.org
4. Export that test account’s private key and write it only to local `.env` as `PRIVATE_KEY`. Do not share it or commit it.

### 2. Claim Base Sepolia test ETH (and test LINK / USDC)

Test ETH pays gas. Official faucet list: https://docs.base.org/get-started/get-funds

Common entries (all listed on that page, or Chainlink’s official faucet):

- Coinbase Developer Platform: https://portal.cdp.coinbase.com/onchain-tools/faucet
- Alchemy: https://www.alchemy.com/faucets/base-sepolia
- QuickNode: https://faucet.quicknode.com/base/sepolia
- thirdweb: https://thirdweb.com/base-sepolia-testnet
- Chainlink (test ETH and test LINK): https://faucets.chain.link/base-sepolia
- Test USDC (Circle, select Base Sepolia): https://faucet.circle.com

Faucets usually limit claims to once per 24 hours. If one is down, try another from the list.

### 3. Create and fund a Chainlink VRF subscription

Steps from https://docs.chain.link/vrf/v2-5/subscription/create-manage :

1. Open https://vrf.chain.link/base-sepolia (or start at https://vrf.chain.link/ and select Base Sepolia), connect the wallet, click **Create subscription**.
2. After creation, open **My Subscriptions** and enter the new Subscription ID.
3. Claim test LINK from https://faucets.chain.link/base-sepolia, then on the subscription page choose **Actions → Fund subscription**, select LINK, enter an amount, and confirm. You can also pay with native ETH (v2.5 supports it). Default is LINK; to use native ETH, call `setNativePayment(true)` after deploy.
4. **Deploy the contract first, then add the Consumer**: after deploy, on the subscription detail page choose **Add Consumer**, enter the `XLottery` address, and confirm.

The deploy script refuses a testnet deploy when `SUBSCRIPTION_ID` is empty, so it will not silently use a wrong default subscription ID.

### 4. Configure env and deploy

```bash
cp .env.example .env
# Edit .env: fill PRIVATE_KEY and SUBSCRIPTION_ID
# VRF_COORDINATOR and KEY_HASH are prefilled with official Base Sepolia v2.5 values; usually leave them

npm install
npx hardhat run scripts/deploy.js --network baseSepolia
```

Record the contract address and deploy tx hash from the output; you can inspect them later at https://sepolia.basescan.org.

### 5. Post-deploy checks

1. Add the contract as a Consumer on the VRF subscription and confirm the subscription is funded.
2. From the deployer account call `setAuthorizedBackend(backendAddress, true)`.
3. To shorten waits for testing, call `setChallengePeriod` (default challenge period is 24 hours).
4. Minimal on-chain flow:
   - `createLottery(xPostId, prizeValue, stakeToken, drawTime, winnerCount)` (`drawTime` must be in the future; `stakeToken` can be test USDC)
   - Organizer `approve`s, then `stakeForLottery` (stake amount equals `prizeValue`, i.e. 100%)
   - Authorized backend calls `submitParticipantsRoot`
   - After the challenge period, call `lockSnapshot`
   - After `drawTime`, call `requestDraw`
   - After Chainlink calls `fulfillRandomWords`, status becomes `Drawn` (4)
   - Authorized backend calls `setWinners(lotteryId, winners)` with `winners.length` equal to `winnerCount`
5. Confirm with `getLottery` / `getWinners`, or inspect events on the block explorer.

## Common network info

| Network | Chain ID | Official RPC | Explorer |
|---------|----------|--------------|----------|
| Base Sepolia | 84532 | https://sepolia.base.org | https://sepolia.basescan.org |

## Minimal frontend prototype

Local UI notes are in `frontend/README.md`. From the repo root run `npm run local:node`, `npm run local:setup`, then `npm run frontend:dev`. Do not copy the root `.env` into frontend.

## Testnet status and launch prep (2026-11-29)

Base Sepolia contracts are deployed. Demo flow and current **non-production** windows are in `Base-Sepolia-deploy-report.md`. When the frontend points at testnet, do not copy the root `.env`. The backend defaults to mock X (`npm run backend:base-sepolia`); put a real Bearer in `backend/.env` later. Production defaults and owner actions are in `PRODUCTION-RUNBOOK.md`. Internal review (**not** a third-party audit) is in `internal-security-review.md` and `audit-prep-brief.md`.
