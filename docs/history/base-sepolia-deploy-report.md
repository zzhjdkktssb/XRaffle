> **Historical.** This report is the 2026-11-29 deployment of the **deprecated** XLottery `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB`. It is not the current deployment. Current contracts are XLottery `0x46C04AfDCbae97645B56Cf71EC71aa7E8b20fAa1` and XLotteryLogic `0x5EDecD51462b075905E1438E345D51bbC64bab5F` (see the repository README). The demo below also used an older Merkle layout and shortened windows. Do not treat those settings as what the current code does.

# Base Sepolia XLottery deploy report

**Time**: 2026-11-29 (Asia/Shanghai, UTC+8)  
**Network**: Base Sepolia, chain ID `84532`  
**RPC**: `https://sepolia.base.org` (official public endpoint; Hardhat calls this round did not hit 403)  
**Result**: Deploy and VRF v2.5 configuration succeeded. Addresses and tx hashes below were rechecked on-chain (`eth_getCode` / contract read calls / receipt `status=success`). No parameters were invented.

## Contracts and accounts

| Item | Value |
|------|-------|
| XLottery | `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB` |
| Deployer (owner) | `0xb3124eea2a0dCcD4aeF624185Fea7F615b652435` |
| Bytecode | Present, 21078 bytes |
| Block explorer | https://sepolia.basescan.org/address/0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB |

On-chain reads checked: `owner()` is the deployer; `s_vrfCoordinator()`, `keyHash()`, and `subscriptionId()` match the table below; `nativePayment()` is `true`.

Default business parameters were not changed (council, bonds, challenge period/timelock, winner proofs, etc.). The constructor only wrote the official Coordinator, real subscription ID, and official 30 gwei Key Hash. `guardian` / `treasury` / 1-of-1 council are the current constructor defaults (deployer).

## Transaction hashes

All transactions were sent by the deployer; receipts succeeded. Timestamps were converted from block time (Unix UTC) to Asia/Shanghai.

| Step | Tx hash | Nonce | Block | Time (Asia/Shanghai) | Gas used |
|------|---------|-------|-------|----------------------|----------|
| Create VRF subscription | `0xbb94ccdf074f4a00126cff555ce4ff0d9fe480accc92425d1f9fb0b0e4f62af7` | 0 | 64884103 | 2026-11-29 04:44:49 CST | 109806 |
| Fund subscription with 0.05 ETH (native) | `0x90009467f29c0a03c8f762dd3c339afb312fb42952e4c0cfaf031d44842e6dcf` | 1 | 64884109 | 2026-11-29 04:44:50 CST | 56137 |
| Deploy XLottery | `0x05e4b2e26d2ca21deef582a272a022d9e6dddfd9643bab24be78fe84f10cb52b` | 2 | 64884194 | 2026-11-29 04:45:07 CST | 4969280 |
| Add Consumer | `0x7da119f044bafa1e39272f712f7aa86e7898ddeaaf8400f0bba1b31dc1a55af4` | 3 | 64884290 | 2026-11-29 04:45:26 CST | 95278 |
| `setNativePayment(true)` | `0x0a0a62c2227fe5ba88756c3e00b3e93875585d9893bc1ee9f6eb0ce80851532a` | 4 | 64884294 | 2026-11-29 04:45:27 CST | 28864 |

The deploy tx `contractAddress` matches the XLottery address above.

## Chainlink VRF v2.5

Source: https://docs.chain.link/vrf/v2-5/supported-networks  
Subscription management: https://vrf.chain.link/base-sepolia

| Item | Value |
|------|-------|
| Coordinator | `0x5C210eF41CD1a72de73bF76eC39637bB0d3d7BEE` |
| 30 gwei Key Hash | `0x9e1344a1247c8a1785d0a4681a27152bffdb43666ae5bf7d14d24a5efd44bf71` |
| Subscription ID | `1379759898207141505239779560247566549025885036972932604484898830950630761658` |
| Subscription owner | `0xb3124eea2a0dCcD4aeF624185Fea7F615b652435` |
| Subscription LINK balance | 0 |
| Subscription native balance | 0.05 ETH |
| Consumers | `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB` |
| `nativePayment` | `true` |
| Request count | 0 |

`.env` previously had an empty `SUBSCRIPTION_ID`, and the deployer nonce was 0 (no prior txs), so a new subscription was created rather than reusing an existing one. Payment is native ETH (`fundSubscriptionWithNative`); LINK was not bought or claimed.

## Deployer balance

| Item | Value |
|------|-------|
| Start | 0.15 ETH (nonce 0) |
| After | **0.09994069805011802 ETH** (wei: 99940698050118020, nonce 5) |
| Locked in subscription | 0.05 ETH |
| Gas total (approx) | 0.000059 ETH (Base Sepolia fees are very low) |

More than about 0.04 ETH gas headroom remains for later test txs (e.g. `setAuthorizedBackend`, create lottery). User wallet `0xAAF0D6717409045d94e47C7ca25Be9e58b951b1C` was not touched.

## Frontend

Updated `frontend/.env.local` (contract address, RPC, chain ID, and related flags only — **no private keys**):

- `VITE_CHAIN_ID=84532`
- `VITE_RPC_URL=https://sepolia.base.org`
- `VITE_LOTTERY_ADDRESS=0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB`
- `VITE_STAKE_TOKEN_ADDRESS=` (no test USDC deployed this round, so left empty; previous local Hardhat address removed)
- `VITE_ENABLE_LOCAL_ACCOUNTS=false`

Ran `npm run sync:abi` to sync current ABI into `frontend/src/abi/XLottery.json` and `MockERC20.json`. Root `.env` was not copied into frontend. `.env` permissions remain `0600`.

## Source verification (2026-11-29, Asia/Shanghai)

Verification **does not need a wallet signature or CAPTCHA**, and did not use the user wallet or any private key. Constructor args were cross-checked against deploy tx input, `scripts/deploy.js`, and on-chain reads — all three match:

- `_vrfCoordinator`: `0x5C210eF41CD1a72de73bF76eC39637bB0d3d7BEE`
- `_subscriptionId`: `1379759898207141505239779560247566549025885036972932604484898830950630761658`
- `_keyHash`: `0x9e1344a1247c8a1785d0a4681a27152bffdb43666ae5bf7d14d24a5efd44bf71`

Compile settings match deploy: solc `0.8.20+commit.a1b79de6`, optimizer enabled, runs 200, evmVersion `paris`.

### Sourcify: verified (exact match)

`@nomicfoundation/hardhat-verify@2.1.4` (compatible with Hardhat 2.30) still calls **Sourcify API v1**. Officially, v1 was shut down on 2026-07-07; the command failed with:

`Failed to send contract verification request. Endpoint URL: https://sourcify.dev/server/check-all-by-addresses?... Status code: 404 ... "API v1 is removed. Use API v2."`

Then switched to official **Sourcify API v2** (no API key), submitting the Standard JSON Input from Hardhat build-info plus the deploy tx hash. Result:

- Job ID: `40744de1-2d60-46a9-b838-ccdfe86b021f`
- Completed: 2026-11-28T20:52:18Z (**2026-11-29 04:52:18 CST, Asia/Shanghai**)
- `match` / `creationMatch` / `runtimeMatch`: all `exact_match`
- matchId: `60182097`

Online source pages rechecked (page title/description include XLottery, Verified, exact match, 0.8.20):

- https://repo.sourcify.dev/84532/0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB
- API: https://sourcify.dev/server/v2/contract/84532/0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB

### Blockscout: verified (fully verified)

After Sourcify exact match, source was also indexed by Base Sepolia Blockscout. API shows `is_verified=true`, `is_fully_verified=true` (via Verifier Alliance / eth-bytecode-db; `is_verified_via_sourcify=false`). Compile settings and constructor args match deploy. On-chain contract page:

- https://base-sepolia.blockscout.com/address/0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB?tab=contract

Blockscout recorded verification time: 2026-11-28T20:53:01Z (**2026-11-29 04:53:01 CST, Asia/Shanghai**).

### Basescan / Etherscan: verified

On 2026-11-29 (Asia/Shanghai), submitted and verified successfully via Etherscan API v2 (`chainid=84532`). After Hardhat reported success, rechecked with `getsourcecode`: `status=1`, contract name `XLottery`, compiler `v0.8.20+commit.a1b79de6`, optimizer on, 200 runs, EVM `paris`, non-empty source.

Contract source page: https://sepolia.basescan.org/address/0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB#code

API key is kept only in root `.env` (mode 0600), not in frontend or this report. Because the key appeared in chat, rotate it on Etherscan. Hardhat's built-in Sourcify plugin still returned 404 this round because API v1 is closed; that does not affect the earlier Sourcify exact match or this Basescan verification.

## Incomplete / notes

- Sourcify, Blockscout, and Basescan source verification all passed.
- Testnet authorized backend, Mock USDC, shortened windows, and the full draw flow for lottery 0 are in the "Testnet readiness addendum" below. These are **not** production settings.
- Still external and not replaceable by this pass: real X API Bearer; user-side signatures (bind wallet, organize/dispute from user wallet, etc.); independent third-party audit (internal review does not count); mainnet keys and mainnet deploy.

## Issues and handling

Deploy itself had no blockers. Official RPC worked; no User-Agent change needed. Constructor requires a subscription ID first, so subscription was created and funded before `npm run deploy:base-sepolia`. Contract defaults to `nativePayment = false`; after deploy, `setNativePayment(true)` succeeded.

Source verification: Hardhat's built-in Sourcify plugin still hits shut-down API v1; earlier exact match used official Sourcify API v2. Basescan verified successfully on 2026-11-29 via Etherscan API v2.


## Testnet readiness addendum (2026-11-29, Asia/Shanghai)

This section records demo configuration and the same-day on-chain walkthrough. **These settings are not production defaults, and the contract has not had an independent third-party audit.** Internal review: `internal-security-review.md`. Materials for an audit firm: `audit-prep-brief.md`. Launch parameters: `../../PRODUCTION-RUNBOOK.md`. Grok / this bot must not be described as a third-party auditor.

### Tokens and permissions

| Item | Value | Tx |
|------|-------|-----|
| Mock USDC (demo, anyone can mint, 6 decimals) | `0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448` | `0xd7d03860345f6f8e997ae4a62ace101e5faac02c642636db99db87aaa6df2adb` |
| Mint 1,000,000 mUSDC to deployer | | `0xd290407869e30ce7550f53ef98673a60c30a2d8883c9cf31de32431fdf7b8cad` |
| Mint 10,000 mUSDC to user address (convenience only; their private key was not used) | `0xAAF0D6717409045d94e47C7ca25Be9e58b951b1C` | `0xf1c4494fcfe8db6ab33796778fa6c690edf3f289977d1ab6c8424c0d9b9114d8` |
| Official USDC | `0x036CbD53842c5426634e7929541eC2318f3dCF7e` | Deployer balance 0, cannot mint, so unused |
| `setAuthorizedBackend(deployer, true)` | `0xb3124eea2a0dCcD4aeF624185Fea7F615b652435` | `0xcaeb80fac8092f3f2c1f5554dc57c2addacaad3c2d71ff6b9345d3f94399b41b` |

Frontend `frontend/.env.local` only added `VITE_STAKE_TOKEN_ADDRESS` (plus existing contract address / RPC / chain ID) — **no private keys**. Backend sample: `backend/base-sepolia.env.example`, run in mock X mode: `npm run backend:base-sepolia`. Put a real Bearer later into gitignored `backend/.env` and set `X_CLIENT_MODE=live`.

### Testnet-only windows (vs deploy-time defaults)

| Parameter | Deploy-time default | After demo | Tx |
|-----------|---------------------|------------|-----|
| `challengePeriod` | 86400 (24h) | **30 seconds** | `0x25f863ff7499cad8e511a3db324c67f3cfb0d2418276754731c3bd76349aa1ed` |
| `disputeWindow` | 604800 (7d) | **3600 (1 hour)** | `0x4b1e16411c8669e3e070bf076c19c19920b799c1f7ba1db341bde536f9587498` |
| `disputeBondAmount` / `resolutionDelay` | 0 / 0 | Still 0 | Same `setDisputeParams` as above |
| `requireWinnerProofs` | false | **true** | `0xb238b01d4b2b909b49aa54f986352b4ac190f3af12218b738459eca0ae7719fd` |

Unchanged: `vrfFulfillmentTimeout` (7 days), council 1-of-1, guardian, treasury, `callbackGasLimit` (200000), `nativePayment` (true).

### Demo lottery ID 0 (simulated blue check; no live X API)

Post ID: `demo-post-base-sepolia-no-x-api`. Eligible addresses: deployer plus two newly generated demo addresses (addresses only; private keys not saved): `0xb3124eea2a0dCcD4aeF624185Fea7F615b652435`, `0x47E2F1b3F665bd8C6fDE65d9ac02169852fD1D0e`, `0xf0b671938EED70085A6bF3FF9f345d7B97859893`. Merkle root: `0x185d77bb88880a92c3e19460f75e2ed097e55e3025f33af3ee9096a6195268a2`. Prize / stake: 100 mUSDC.

| Step | Time (Asia/Shanghai) | Tx |
|------|----------------------|-----|
| createLottery | ~05:51 CST | `0xa9a4396913e7f1042932b5c1cd5ed8c1f54054860b6e2e2ff5714d57a8a5438c` |
| approve | | `0x6de2f30381c278347b2783c94afb71b3b5b8cc6e82dd9537acaaca23f81e74c5` |
| stakeForLottery | | `0x233925a6509da83d6dac4d0b08eb4e9b6f9a2d688fa8d5d3bd2dfa80ff5746ad` |
| submitParticipantsRoot | Snapshot 2026-11-29 05:51:59 CST | `0x2249a29cd5ccec2a74a9f5cf465e994df1a9b4429265ce5439a6b8d4e03fb3b2` |
| lockSnapshot | Challenge period ended 05:52:29 CST | `0x0576cd5648465582ba39252435a0223a49a2595d65f5b6fdb271b2803f03a82c` |
| requestDraw | drawTime 05:53:56 CST | `0xb7b461a7348f2b5e8cc7b96592c6d90e9276a8ebb41e5a72efb6a8c895992987` |
| VRF fulfillRandomWords | 05:54:00 CST, block 64904857 | `0x12713c181f5c1ef0d1a05d3ec4c4c3b6fa6a6ffc95f34b6b195df36842907066` |
| setWinnersWithProofs | 05:54:45 CST, block 64905083 | `0x1d1efe4e4c5f043754e736fecb17ceb03303fada7d1b712c3b828403efa7e8aa` |

- VRF request ID: `91189987387272621009418589187373502251862783108459918756356756065833678726681`
- On-chain random word: `112987341044695665979605896798618235712497919433886665065284002766477319357384`
- Winner (1, with Merkle proof): `0xb3124eea2a0dCcD4aeF624185Fea7F615b652435`
- Flow reached **Drawn + winners set**. Not yet `markPrizesDistributed` / `refundStake`. Testnet dispute window runs until about **2026-11-29 06:54:00 CST (Asia/Shanghai)** (1 hour from VRF fulfillment).
- Deployer balance about **0.099921152288010756 ETH** (nonce 19). User wallet was not used to sign.

A local runtime copy was also written to `data/base-sepolia-demo-flow.json` (no private keys). That directory is gitignored, so the file is not in the repository.
