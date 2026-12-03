# XLottery full source packaging notes

Packaged around: 2026-11-29 23:42 (Asia/Shanghai)  
Source: working copy `/workspace/x-lottery/` (that directory itself is not a Git repo)  
This package was not committed, no GitHub repo was created, nothing was pushed, and contracts were not changed.

## Differences vs the 06:17 package

This package includes the official read-only X API client and local contract tests added since then, for example:
- `backend/xClient.js`, `backend/bindings.js` (OAuth 2.0 PKCE + `/2/users/me`)
- `test/XApiClient.test.js`
- `X-API-integration-notes.md`

## Included

Contracts, backend, frontend, tests, scripts, docs, `.gitignore`, all `*.env.example` / `backend.env.example`, `package-lock.json`.

## Excluded

- All real `.env` / `.env.local` (root and frontend)
- `node_modules/`, `frontend/node_modules/`, `frontend/dist/`
- Hardhat `cache/`, `artifacts/`
- `data/` snapshots and runtime data
- Logs

## Scan notes (for re-scan)

- No project `.env` was packaged.
- `frontend/src/wallet/localAccounts.js` contains Hardhat local-demo public test private keys (not deployer or user keys), for local demo only, gated by `VITE_ENABLE_LOCAL_ACCOUNTS`.
- Addresses / tx hashes in docs, `vrf-subscription-base-sepolia.json`, and frontend example config are public Base Sepolia information.
- After importing this package, run another secrets scan before initializing and pushing to a designated **Private** GitHub repo.
- This package is “source for what is implemented today,” not “a complete product ready for formal launch”: still missing real X Developer credentials and live API testing, a full frontend “Sign in with X” flow, an independent third-party audit, and mainnet deploy. Do not write the README as if the product is live or X-approved.
