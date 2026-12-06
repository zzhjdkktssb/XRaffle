# XLottery deploy notes (Base Sepolia prep)

This repository is already configured for the Hardhat local network and Base Sepolia. These notes are for when you later deploy to testnet with your own test wallet. Private keys must not be written into this document.

## VRF version: migrated to v2.5

`XLottery.sol` now inherits `VRFConsumerBaseV2Plus` and requests randomness the official VRF v2.5 way: `s_vrfCoordinator.requestRandomWords(VRFV2PlusClient.RandomWordsRequest({...}))`. The subscription ID type is `uint256`. In `extraArgs`, `nativePayment` defaults to `false` (pay with LINK); after deploy, the owner can call `setNativePayment(true)` to pay with native ETH instead.

References:

- https://docs.chain.link/vrf/v2-5/supported-networks
- https://docs.chain.link/vrf/v2-5/migration-from-v2
- https://docs.chain.link/vrf/v2-5/subscription/create-manage

The Coordinator / Key Hash below are the official Base Sepolia VRF v2.5 parameters (re-checked 2026-11-28). Before going to testnet you still need to: create and fund a subscription, add the contract as a Consumer, and have test ETH (gas) plus test LINK (or native balance if nativePayment is enabled).

## Local compile and test

```bash
cd /path/to/x-lottery
npm install
npx hardhat compile
npx hardhat test
npx hardhat run scripts/deploy.js --network hardhat
```

The local deploy script automatically deploys an official-style VRF v2.5 `MockVRFCoordinator`, creates and funds a mock subscription, adds the Consumer, and deploys `Mock USDC`. No private key is required.

For a full local demo (no X API / testnet ETH), see `frontend/README.md`. Common commands: `npm run local:frontend`, then `npm run frontend:dev`; after staking you can run `npm run local:demo`. Do not copy the root `.env` into `frontend/`.


## Official Base Sepolia VRF v2.5 parameters

Source: https://docs.chain.link/vrf/v2-5/supported-networks (re-checked 2026-11-28)

| Item | Value |
|------|-------|
| VRF Coordinator | `0x5C210eF41CD1a72de73bF76eC39637bB0d3d7BEE` |
| 30 gwei Key Hash | `0x9e1344a1247c8a1785d0a4681a27152bffdb43666ae5bf7d14d24a5efd44bf71` |
| LINK Token | `0xE4aB69C077896252FAFBD49EFD26B5D171A32410` |
| Min / max confirmations | 0 / 200 (contract currently uses `requestConfirmations = 3`, within range) |

Subscription management: https://vrf.chain.link/base-sepolia  
Create and fund steps: https://docs.chain.link/vrf/v2-5/subscription/create-manage

## Testnet deploy steps (you supply the test account)

### 1. Create a MetaMask test wallet

1. Install MetaMask: https://metamask.io/
2. Create a new wallet, or a new account used only for testnet. Do not export a private key from an account that holds mainnet funds.
3. Manually add Base Sepolia using the official network info (https://docs.base.org/get-started/connect-to-base):
   - Network name: Base Sepolia
   - RPC: `https://sepolia.base.org`
   - Chain ID: `84532`
   - Currency symbol: ETH
   - Explorer: https://sepolia.basescan.org
4. Export that test account's private key and write it only into local `.env` as `PRIVATE_KEY`. Do not share it or commit it to the repo.

### 2. Get Base Sepolia test ETH (and test LINK / USDC)

Test ETH pays gas. Official faucet list: https://docs.base.org/get-started/get-funds

Common entry points (all listed on that official page, or the official Chainlink faucet):

- Coinbase Developer Platform: https://portal.cdp.coinbase.com/onchain-tools/faucet
- Alchemy: https://www.alchemy.com/faucets/base-sepolia
- QuickNode: https://faucet.quicknode.com/base/sepolia
- thirdweb: https://thirdweb.com/base-sepolia-testnet
- Chainlink (test ETH and test LINK): https://faucets.chain.link/base-sepolia
- Test USDC (Circle, choose Base Sepolia): https://faucet.circle.com

Faucets usually rate-limit to once per 24 hours. If one is unavailable, try another from the list.

### 3. Create and fund a Chainlink VRF subscription

Steps adapted from https://docs.chain.link/vrf/v2-5/subscription/create-manage :

1. Open https://vrf.chain.link/base-sepolia (or go to https://vrf.chain.link/ and select Base Sepolia), connect your wallet, and click **Create subscription**.
2. After creation, return to **My Subscriptions** and open the new Subscription ID.
3. Get test LINK from https://faucets.chain.link/base-sepolia, then on the subscription page choose **Actions → Fund subscription**, select LINK, enter an amount, and confirm. You can also pay with native ETH balance (supported in v2.5). Default is LINK; to use native ETH, call `setNativePayment(true)` after deploy.
4. **Deploy the contract first, then add the Consumer**: after deploy, on the subscription detail page choose **Add Consumer**, enter the `XLottery` contract address, and confirm.

The deploy script refuses a testnet deploy when `SUBSCRIPTION_ID` is empty, so it will not silently use a wrong default subscription ID.

### 4. Configure env and deploy

```bash
cp .env.example .env
# Edit .env: fill in PRIVATE_KEY and SUBSCRIPTION_ID
# VRF_COORDINATOR and KEY_HASH are prefilled with official Base Sepolia v2.5 values; usually leave them

npm install
npx hardhat run scripts/deploy.js --network baseSepolia
```

Record the contract address and deploy transaction hash from the output; you can inspect them later at https://sepolia.basescan.org.

### 5. Post-deploy verification steps

1. Add the contract as a Consumer on the VRF subscription and confirm the subscription is funded.
2. From the deployer account call `setAuthorizedBackend(backendAddress, true)`.
3. To shorten wait times for testing, you may call `setChallengePeriod` (default challenge period is 24 hours).
4. Minimal on-chain flow:
   - `createLottery` or atomic `createAndStake`. `xPostId` must be 1 to 19 digits, `stakeToken` must be allowlisted, and `winnerCount` must be 1 to 100. You can also `approve` then `stakeForLottery`.
   - After registration ends (`drawTime`), the authorized backend calls `submitParticipantsRoot(lotteryId, root, participantCount, rosterURI, rosterHash)`. Leaves are `keccak256(keccak256(abi.encode(index, account)))`.
   - During the challenge period anyone can `challengeRoot`. After the challenge period ends with no unresolved challenge, anyone can `lockSnapshot`.
   - `requestDraw` is permissionless once the snapshot is locked and draw time has been reached.
   - After the Chainlink callback, status becomes `Drawn` (4). Winning indices are determined on-chain from `lotteryRandomWord` and `participantCount`. Anyone can `setWinnersWithProofs`; proofs must match those indices.
   - Winners call `claim(lotteryId)` themselves for a fixed share. Rank 1 also receives the remainder. The organizer cannot designate transfer amounts.
5. Check state with `getLottery` / `getWinners`, or inspect the matching events in a block explorer.

## Common network info

| Network | Chain ID | Official RPC | Explorer |
|---------|----------|--------------|----------|
| Base Sepolia | 84532 | https://sepolia.base.org | https://sepolia.basescan.org |

## Minimal frontend prototype

Local UI notes are in `frontend/README.md`. From the repo root run `npm run local:node`, `npm run local:setup`, then `npm run frontend:dev`. Do not copy the root `.env` into frontend.

## Testnet status

The current Base Sepolia deployment is recorded in the README:

- XLottery `0x46C04AfDCbae97645B56Cf71EC71aa7E8b20fAa1`
- XLotteryLogic `0x5EDecD51462b075905E1438E345D51bbC64bab5F`
- Mock USDC `0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448`

An earlier contract, `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB`, is deprecated. Its deploy report and shortened demo windows are historical and live under `docs/history/`. The internal review of that older design is not in this repository. Do not treat it as a description of the current contracts.

`npm run backend:base-sepolia` talks to the current XLottery and stays on mock X data until `backend/.env` has a real Bearer and `X_CLIENT_MODE=live`. If `X_CLIENT_MODE` is omitted, the process stops. Production defaults and owner actions are in `PRODUCTION-RUNBOOK.md`. When the frontend points at testnet, do not copy the root `.env`. The page's default address is the current XLottery above. This repository has not had an independent third-party audit.
