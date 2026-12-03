# Base Sepolia deploy preparation report

**Date**: 2026-11-27 (Asia/Shanghai, UTC+8)  
**Scope**: Per your request, this round did not deploy to Base Sepolia and did not look up or use private keys, RPC keys, or funded accounts. Scripts are ready for you to run tomorrow with your own test wallet.

## Conclusion

- **No Base Sepolia testnet deploy was performed.**
- Deploy scripts and Hardhat config are shaped for Base Sepolia: after filling `PRIVATE_KEY` and `SUBSCRIPTION_ID` in `.env`, you can run `npx hardhat run scripts/deploy.js --network baseSepolia`.
- **Main blocker**: current `XLottery.sol` uses Chainlink **VRF v2** (`VRFConsumerBaseV2`). Official docs only publish Base Sepolia **VRF v2.5** Coordinator and Key Hash. The `requestRandomWords` signatures and subscription ID types differ; pointing the existing contract at that Coordinator means `requestDraw` will not fulfill as expected. Migrate to `VRFConsumerBaseV2Plus` per the official migration guide before testnet.
- Local Hardhat test suite: **all 3 cases passed**; local deploy script also succeeded (ephemeral network—addresses go away when the process exits).

## Official Base Sepolia VRF parameters

The contract currently imports `VRFConsumerBaseV2` / `VRFCoordinatorV2Interface` (VRF v2 API). At lookup time (2026-11-27):

- https://docs.chain.link/vrf/v2/subscription/supported-networks returned **404**, so there is **no** citable official VRF v2 Base Sepolia Coordinator or Key Hash; this report does not invent those values.
- What Chainlink still maintains is the VRF v2.5 network table: https://docs.chain.link/vrf/v2-5/supported-networks
- Official note that VRF v2 fulfillment stops on **2026-11-30**: same page banner, and https://docs.chain.link/vrf/v2-5/migration-from-v2

### Official VRF v2.5 parameters (for the migrated contract)

Source: https://docs.chain.link/vrf/v2-5/supported-networks (looked up 2026-11-27)

| Item | Value |
|------|-------|
| VRF Coordinator | `0x5C210eF41CD1a72de73bF76eC39637bB0d3d7BEE` |
| 30 gwei Key Hash | `0x9e1344a1247c8a1785d0a4681a27152bffdb43666ae5bf7d14d24a5efd44bf71` |
| LINK Token | `0xE4aB69C077896252FAFBD49EFD26B5D171A32410` |
| Min / max confirmations | 0 / 200 (contract currently uses `requestConfirmations = 3`, within range) |
| Max gas limit | 2,500,000 |
| Subscription UI | https://vrf.chain.link/base-sepolia |
| Create and fund steps | https://docs.chain.link/vrf/v2-5/subscription/create-manage |

An older `deploy.js` comment had a Key Hash ending in `c0c0c0c0c0c0` labeled as an “example.” That was not official; it was removed and replaced with the official 30 gwei Key Hash above. The Coordinator address already matched official docs and was kept.

Main differences between VRF v2.5 and the current contract (https://docs.chain.link/vrf/v2-5/migration-from-v2):

- Base class becomes `VRFConsumerBaseV2Plus`
- Subscription ID changes from `uint64` to `uint256`
- `requestRandomWords` takes a `VRFV2PlusClient.RandomWordsRequest` struct with `extraArgs` (pay with LINK or native ETH)

## Script and config changes

1. Standardized Hardhat layout: `contracts/`, `scripts/`, `test/`. Root-level old `deploy.js` removed; deploy is `scripts/deploy.js`.
2. Added test dependency `contracts/MockERC20.sol` (referenced by `XLottery.test.js` but previously missing, so tests could not compile).
3. Added `package.json`, `.gitignore` (ignore `.env`, `node_modules`, `artifacts`, `cache`).
4. Updated `hardhat.config.js`: attach a deploy account only when `PRIVATE_KEY` is set; removed the previous unsafe placeholder key; `baseSepolia` default RPC is official `https://sepolia.base.org` (chainId `84532`).
5. Rewrote `scripts/deploy.js`:
   - Writes the official v2.5 Coordinator / Key Hash / LINK above, with doc sources and a version-incompatibility warning;
   - On local networks, auto-deploys `MockVRFCoordinator` and Mock USDC;
   - On testnet, exits if `SUBSCRIPTION_ID` is missing (and if Coordinator / Key Hash are missing when not on Base Sepolia)—no longer silently uses subscription ID `1`.
6. Updated `.env.example` and `DEPLOY.md` (full testnet runbook).

`XLottery.sol` business logic was not changed. Compile still shows one existing warning: unused `randomWords` parameter on `fulfillRandomWords`.

## Local Hardhat test results

Ran `npx hardhat test` locally: **3 passing (595ms)**.

| Case | Result |
|------|--------|
| Should create a lottery | Passed |
| Should stake and activate | Passed (`createLottery` then `stakeForLottery`, status → Staked) |
| Should request VRF, receive callback, and set winners | Passed (includes submitParticipantsRoot, lockSnapshot, requestDraw, Mock VRF callback, setWinners) |

To make tests run, this round added the missing `MockERC20` and installed Hardhat, OpenZeppelin, Chainlink, etc. Contract logic itself was not rewritten for tests.

Also ran `npx hardhat run scripts/deploy.js --network hardhat` successfully on a **temporary Hardhat local network**. The addresses and tx hashes below belong only to that local process and vanish when the network exits—they are **not** a Base Sepolia deploy.

| Item | Value |
|------|-------|
| Network | Hardhat, chainId 31337 |
| Deploy account | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` (Hardhat default account 0) |
| MockVRFCoordinator | `0x5FbDB2315678afecb367f032d93F642f64180aa3` |
| Mock USDC | `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` |
| XLottery | `0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0` |
| Local deploy tx hash | `0x00535abe68c4fc4fd9997f7936634e07902f3c961ab33c7cf4ecf5412476e9af` |

## Testnet deploy guide (for you tomorrow)

Fuller steps are also in `DEPLOY.md`.

### 1. Create a MetaMask test wallet

1. Install MetaMask: https://metamask.io/
2. Create an account used only for testnets; do not export a private key from an account that holds mainnet funds.
3. Add Base Sepolia from the official network info: https://docs.base.org/get-started/connect-to-base
   - RPC: `https://sepolia.base.org`
   - Chain ID: `84532`
   - Currency symbol: ETH
   - Explorer: https://sepolia.basescan.org
4. Export that test account’s private key into local `.env` as `PRIVATE_KEY` only. Do not share it or commit it.

### 2. Claim test ETH, LINK, USDC

Test ETH pays gas. Official faucet list: https://docs.base.org/get-started/get-funds

- Coinbase Developer Platform: https://portal.cdp.coinbase.com/onchain-tools/faucet
- Alchemy: https://www.alchemy.com/faucets/base-sepolia
- QuickNode: https://faucet.quicknode.com/base/sepolia
- thirdweb: https://thirdweb.com/base-sepolia-testnet
- Chainlink (test ETH and test LINK): https://faucets.chain.link/base-sepolia
- Test USDC (Circle, select Base Sepolia): https://faucet.circle.com

Faucets usually limit claims to once per 24 hours. If one is down, try another from the list.

### 3. Create and fund a VRF subscription, add Consumer

Steps from https://docs.chain.link/vrf/v2-5/subscription/create-manage :

1. Open https://vrf.chain.link/base-sepolia , connect the wallet, click Create subscription.
2. In My Subscriptions, open the new Subscription ID and write it to `.env` as `SUBSCRIPTION_ID`.
3. Claim test LINK from https://faucets.chain.link/base-sepolia , then on the subscription page choose Actions → Fund subscription. v2.5 can also pay with native ETH; set `nativePayment` in `extraArgs` when migrating the contract.
4. **Deploy the contract first, then add the Consumer**: after deploy, on the subscription detail page choose Add Consumer and enter the `XLottery` address.

### 4. Deploy commands

```bash
cp .env.example .env
# Edit .env with PRIVATE_KEY and SUBSCRIPTION_ID
# VRF_COORDINATOR and KEY_HASH are prefilled with official v2.5 values

npm install
npx hardhat compile
npx hardhat test
npx hardhat run scripts/deploy.js --network baseSepolia
```

Record the contract address and tx hash from the output; inspect at https://sepolia.basescan.org.

### 5. Post-deploy checks

1. Confirm the subscription is funded and the contract is added as a Consumer.
2. From the deployer account call `setAuthorizedBackend(backendAddress, true)`.
3. To shorten waits for testing, call `setChallengePeriod` (default 24 hours).
4. Minimal flow (official fulfillment of `requestDraw` needs the contract migrated to VRF v2.5):
   - `createLottery`
   - `stakeForLottery` (100% stake equal to `prizeValue`)
   - `submitParticipantsRoot` (authorized backend only)
   - After challenge period, `lockSnapshot`
   - After `drawTime`, `requestDraw`
   - Wait for VRF callback, status → Drawn, then authorized backend calls `setWinners`
5. Confirm with `getLottery` / `getWinners` or block-explorer events.

## What you need ready tomorrow

- A testnet-only wallet private key (local `.env` only—do not send it to me or commit it)
- Test ETH on Base Sepolia for that account (gas)
- Test LINK (to fund the VRF subscription; if you switch to native ETH after migration, prepare test ETH for the subscription balance instead)
- The `SUBSCRIPTION_ID` from https://vrf.chain.link/base-sepolia after creating a subscription
- Prefer finishing the VRF v2.5 contract migration before deploy and running `requestDraw`
- A test stablecoin (Circle faucet Base Sepolia USDC works) for the stake flow
- Optional: Basescan API key for contract verification

This round did not and will not ask you for a private key now.
