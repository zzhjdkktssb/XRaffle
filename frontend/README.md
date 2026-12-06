# XRaffle frontend

English UI built with Vite, React, wagmi, and viem to read and write the deployed XLottery contract.

## Run

```bash
npm install
npm run dev
```

Defaults to Base Sepolia (chain ID 84532) and the current XLottery deployment `0x46C04AfDCbae97645B56Cf71EC71aa7E8b20fAa1`. The default stake token is Mock USDC `0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448` (`mUSDC`, 6 decimals). The earlier lottery `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB` is deprecated and is not the default.

You can run without creating a `.env`. To change public addresses, copy `.env.example` to `.env.local` and do not commit it. Keep `VITE_ENABLE_LOCAL_ACCOUNTS` as `false` in the example. Hardhat demo private keys live only in `src/wallet/localAccounts.js`, and they are wired only when chain ID is 31337 and that flag is `true`.

## Implemented

Connect a wallet, browse and create raffles, approve and stake 100%, raffle detail and status, local demo eligibility, snapshots, request randomness, winner list with Merkle proofs, transfers from stake, mark distributed, disputes, cancel, and refund remaining stake. Loading, empty list, and failed reads each have their own messaging.

## Not implemented

No live Sign in with X, and no calls to `api.x.com` or `api.twitter.com`. “Sign in with X” is disabled; eligibility checkboxes are never shown as verified. There is no automatic like, follow, or repost. This is not an official or approved X product, not a production launch config, and has no third-party audit.
