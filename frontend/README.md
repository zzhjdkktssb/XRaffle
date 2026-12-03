# XRaffle frontend

English UI built with Vite, React, wagmi, and viem against a deployed XLottery contract.

## Run

```bash
npm install
npm run dev
```

Defaults to Base Sepolia (chain ID 84532):

- XLottery `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB`
- Mock USDC `0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448`

Works without creating a `.env`. To override public addresses, copy `.env.example` to `.env.local` and do not commit it. Keep `VITE_ENABLE_LOCAL_ACCOUNTS` as `false` in samples. Hardhat demo private keys live only in `src/wallet/localAccounts.js` and are wired only when chain ID is 31337 and that flag is `true`.

## Implemented

Connect wallet, browse and create raffles, approve and stake 100%, raffle detail and status, local demo eligibility, snapshots, request randomness, winners with Merkle proofs, transfers from stake, mark paid, disputes, cancel, and refund remaining stake. Loading, empty list, and read failures have dedicated messages.

## Not implemented

No live Sign in with X, and no calls to `api.x.com` or `api.twitter.com`. “Sign in with X” is disabled; eligibility checkboxes are never shown as verified. No automatic likes, follows, or reposts. This is not an official or endorsed X product, not a production launch config, and not third-party audited.
