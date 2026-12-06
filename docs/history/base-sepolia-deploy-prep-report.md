> **Historical.** Written on 2026-11-27, before the contract moved to Chainlink VRF v2.5 and before either Base Sepolia deployment. It describes an older design. The current contracts are in the repository README. Do not follow this note as deploy instructions; use `../../DEPLOY.md`.

# Base Sepolia deploy prep report

**Date**: 2026-11-27 (Asia/Shanghai, UTC+8)  
**Scope**: Per your request, this pass did **not** deploy to Base Sepolia, and did not look up or use private keys, RPC keys, or funded accounts. Scripts are prepared so you can run a testnet deploy tomorrow with your own test wallet.

## Conclusion

- **No Base Sepolia testnet deploy was performed.**
- Deploy scripts and Hardhat config are shaped for Base Sepolia use: after filling `PRIVATE_KEY` and `SUBSCRIPTION_ID` in `.env`, you can run `npx hardhat run scripts/deploy.js --network baseSepolia`.
- **Key blocker**: current `XLottery.sol` uses Chainlink **VRF v2** (`VRFConsumerBaseV2`). Official docs only publish Base Sepolia **VRF v2.5** Coordinator and Key Hash. The `requestRandomWords` signatures and subscription ID types differ; pointing the existing contract at that Coordinator means `requestDraw` will not fulfill as expected. Migrate to `VRFConsumerBaseV2Plus` per the official migration guide before testnet.
- Local Hardhat test suite: **3 cases all passed**; local deploy script also succeeded (ephemeral network; addresses vanish when it shuts down).

## Official Base Sepolia VRF parameters

The contract currently imports `VRFConsumerBaseV2` / `VRFCoordinatorV2Interface` (VRF v2 API). At lookup time (2026-11-27):

- https://docs.chain.link/vrf/v2/subscription/supported-networks returned **404**, so there is **no** citable official VRF v2 Base Sepolia Coordinator or Key Hash, and this report does not invent those parameters.
- Official docs still maintain the VRF v2.5 network table: https://docs.chain.link/vrf/v2-5/supported-networks
- Official note that VRF v2 fulfillment stops on **2026-11-30**: same page banner, and https://docs.chain.link/vrf/v2-5/migration-from-v2

### Official VRF v2.5 parameters (for the migrated contract)

Source: https://docs.chain.link/vrf/v2-5/supported-networks (checked 2026-11-27)

| Item | Value |
|------|-------|
| VRF Coordinator | `0x5C210eF41CD1a72de73bF76eC39637bB0d3d7BEE` |
| 30 gwei Key Hash | `0x9e1344a1247c8a1785d0a4681a27152bffdb43666ae5bf7d14d24a5efd44bf71` |
| LINK Token | `0xE4aB69C077896252FAFBD49EFD26B5D171A32410` |
| Min / max confirmations | 0 / 200 (contract currently uses `requestConfirmations = 3`, within range) |
| Max gas limit | 2,500,000 |
| Subscription management | https://vrf.chain.link/base-sepolia |
| Create and fund steps | https://docs.chain.link/vrf/v2-5/subscription/create-manage |

An old `deploy.js` comment once had a Key Hash ending in `c0c0c0c0c0c0` labeled as an "example." That was not an official value; it was removed and replaced with the official 30 gwei Key Hash above. The Coordinator address already matched the official one and was kept.

Main differences between VRF v2.5 and the current contract (https://docs.chain.link/vrf/v2-5/migration-from-v2):

- Base class becomes `VRFConsumerBaseV2Plus`
- Subscription ID changes from `uint64` to `uint256`
- `requestRandomWords` takes a `VRFV2PlusClient.RandomWordsRequest` struct and sets `extraArgs` (pay with LINK or native ETH)

## Script and config changes

1. Laid out as a standard Hardhat tree: `contracts/`, `scripts/`, `test/`. Root-level old `deploy.js` removed; deploy lives in `scripts/deploy.js`.
2. Added test helper `contracts/MockERC20.sol` (original `XLottery.test.js` already referenced it, but the source was missing so tests could not compile).
3. Added `package.json`, `.gitignore` (ignore `.env`, `node_modules`, `artifacts`, `cache`).
4. Updated `hardhat.config.js`: attach a deployer account only when `PRIVATE_KEY` is set; removed the previous insecure placeholder key; `baseSepolia` default RPC is official `https://sepolia.base.org` (chainId `84532`).
5. Rewrote `scripts/deploy.js`:
   - Writes the official v2.5 Coordinator / Key Hash / LINK above, with doc source notes and a version-incompatibility warning;
   - On local networks, auto-deploys `MockVRFCoordinator` and Mock USDC;
   - On testnet, exits if `SUBSCRIPTION_ID` is missing (and if Coordinator / Key Hash are missing when not Base Sepolia), instead of silently using subscription ID `1`.
6. Updated `.env.example` and `DEPLOY.md` (full testnet ops notes).

`XLottery.sol` business logic was not changed. Compile still shows one pre-existing warning: unused `randomWords` parameter in `fulfillRandomWords`.

## Local Hardhat test results

Ran `npx hardhat test` locally: **3 passing (595ms)**.

| Case | Result |
|------|--------|
| Should create a lottery | Passed |
| Should stake and activate | Passed (`createLottery` then `stakeForLottery`, status becomes Staked) |
| Should request VRF, receive callback, and set winners | Passed (includes submitParticipantsRoot, lockSnapshot, requestDraw, Mock VRF callback, setWinners) |

To make tests runnable, this pass added the missing `MockERC20` and installed Hardhat, OpenZeppelin, Chainlink, and related deps. Contract logic itself was not rewritten for the tests.

Also ran `npx hardhat run scripts/deploy.js --network hardhat`, which succeeded on a **Hardhat ephemeral local network**. The addresses and tx hashes below belong only to that local process and become invalid when the network exits — they are **not** a Base Sepolia deploy.

| Item | Value |
|------|-------|
| Network | Hardhat, chainId 31337 |
| Deployer account | `0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266` (Hardhat default account 0) |
| MockVRFCoordinator | `0x5FbDB2315678afecb367f032d93F642f64180aa3` |
| Mock USDC | `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` |
| XLottery | `0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0` |
| Local deploy tx hash | `0x00535abe68c4fc4fd9997f7936634e07902f3c961ab33c7cf4ecf5412476e9af` |

## Testnet deploy guide (for you to run tomorrow)

Fuller steps are also in repo `DEPLOY.md`.

### 1. Create a MetaMask test wallet

1. Install MetaMask: https://metamask.io/
2. Create an account used only for testnet; do not export a private key from an account that holds mainnet funds.
3. Add Base Sepolia from the official network info: https://docs.base.org/get-started/connect-to-base
   - RPC: `https://sepolia.base.org`
   - Chain ID: `84532`
   - Currency symbol: ETH
   - Explorer: https://sepolia.basescan.org
4. Export that test account private key into local `.env` as `PRIVATE_KEY` only. Do not share it or commit it to git.

### 2. Get test ETH, LINK, and USDC

Test ETH pays gas. Official faucet list: https://docs.base.org/get-started/get-funds

- Coinbase Developer Platform: https://portal.cdp.coinbase.com/onchain-tools/faucet
- Alchemy: https://www.alchemy.com/faucets/base-sepolia
- QuickNode: https://faucet.quicknode.com/base/sepolia
- thirdweb: https://thirdweb.com/base-sepolia-testnet
- Chainlink (test ETH and test LINK): https://faucets.chain.link/base-sepolia
- Test USDC (Circle, choose Base Sepolia): https://faucet.circle.com

Faucets usually rate-limit to once per 24 hours. If one is unavailable, try another from the list.

### 3. Create and fund a VRF subscription; add Consumer

Steps adapted from https://docs.chain.link/vrf/v2-5/subscription/create-manage :

1. Open https://vrf.chain.link/base-sepolia , connect wallet, click Create subscription.
2. In My Subscriptions open the new Subscription ID and put that ID into `.env` as `SUBSCRIPTION_ID`.
3. Get test LINK from https://faucets.chain.link/base-sepolia , then on the subscription page choose Actions → Fund subscription. v2.5 can also pay with native ETH; when migrating the contract, set `nativePayment` in `extraArgs`.
4. **Deploy the contract first, then add the Consumer**: after deploy, on the subscription detail page choose Add Consumer and enter the `XLottery` address.

### 4. Deploy commands

```bash
cp .env.example .env
# Edit .env and fill PRIVATE_KEY and SUBSCRIPTION_ID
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
3. To shorten test waits, you may call `setChallengePeriod` (default 24 hours).
4. Minimal flow (official fulfillment of `requestDraw` needs the contract migrated to VRF v2.5):
   - `createLottery`
   - `stakeForLottery` (100% stake, amount equals `prizeValue`)
   - `submitParticipantsRoot` (authorized backend only)
   - After challenge period, `lockSnapshot`
   - After `drawTime`, `requestDraw`
   - Wait for VRF callback, status becomes Drawn, then authorized backend calls `setWinners`
5. Cross-check with `getLottery` / `getWinners` or block-explorer events.

## Materials you need ready tomorrow

- A testnet-only wallet private key (local `.env` only; do not send it to me or commit it)
- Test ETH on Base Sepolia for that account (gas)
- Test LINK (to fund the VRF subscription; if you switch to native ETH payment after migration, prepare test ETH for the subscription balance instead)
- The `SUBSCRIPTION_ID` from creating a subscription at https://vrf.chain.link/base-sepolia
- Prefer finishing the contract migration to VRF v2.5 before deploying and running `requestDraw`
- A test stablecoin (e.g. Circle faucet Base Sepolia USDC) for the stake flow
- Optional: Basescan API Key for contract verification

This pass did not, and will not, ask you to provide a private key now.
