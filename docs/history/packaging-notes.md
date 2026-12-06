> **Historical.** Packaging checklist from 2026-11-29, when this tree was not yet the GitHub repo. It is not an operating guide. Current contracts and commands are in the repository README.

# XLottery full source packaging notes

Packaged around: 2026-11-29 23:42 (Asia/Shanghai)  
Source: working copy `/workspace/x-lottery/` (that directory itself was not a Git repo)  
This package was not committed, no GitHub repo was created, nothing was pushed, and contracts were not changed.

## Differences from the 06:17 package

This package includes the official read-only X API client and local contract tests added after that build, for example:
- `backend/xClient.js`, `backend/bindings.js` (OAuth 2.0 PKCE + `/2/users/me`)
- `test/XApiClient.test.js`
- `../../X-API-integration-notes.md`

## Included

Contracts, backend, frontend, tests, scripts, docs, `.gitignore`, each `*.env.example` / `backend.env.example`, and `package-lock.json`.

## Excluded

- All real `.env` / `.env.local` files (root and frontend)
- `node_modules/`, `frontend/node_modules/`, `frontend/dist/`
- Hardhat `cache/`, `artifacts/`
- `data/` snapshots and runtime data
- Logs

## Scan notes (for a re-scan)

- No project `.env` was packaged.
- `frontend/src/wallet/localAccounts.js` contains Hardhat local-demo public test keys (not deployer or user keys), for local demo only, gated by `VITE_ENABLE_LOCAL_ACCOUNTS`.
- Contract addresses and tx hashes in docs and frontend example config are public Base Sepolia information. `vrf-subscription-base-sepolia.json` is local generated output and is gitignored; do not package it. The subscription id, owner, and balances are not stored in this repo.
- After importing this package, run another secret scan before initializing and pushing to a designated **Private** GitHub repo.
- This package is “product source as currently implemented,” not “a complete product ready for production”: it still lacks real X Developer credentials and live API tests, a full frontend “Sign in with X” flow, an independent third-party audit, and a mainnet deploy. Do not write the README as if it were live or approved by X.
