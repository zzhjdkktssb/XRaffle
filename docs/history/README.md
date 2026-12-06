# Historical notes

These files are kept so the story of the project is still in the repo. They are **not** instructions for the current code.

The current Base Sepolia deployment is:

| Contract | Address |
| --- | --- |
| XLottery | `0x46C04AfDCbae97645B56Cf71EC71aa7E8b20fAa1` |
| XLotteryLogic | `0x5EDecD51462b075905E1438E345D51bbC64bab5F` |
| Mock USDC (anyone can mint) | `0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448` |

An earlier XLottery, `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB`, is deprecated.

| File | What it is |
| --- | --- |
| `base-sepolia-deploy-prep-report.md` | 2026-11-27 notes from before VRF v2.5. No testnet deploy happened in that pass. |
| `base-sepolia-deploy-report.md` | Record of the deprecated contract: its deploy transactions, shortened demo windows, and lottery 0. |
| `vrf-subscription-base-sepolia.json` | The VRF subscription created for that deprecated deploy. |
| `deprecated-deployment-constructor-args.js` | Constructor arguments for that deprecated deploy only. |
| `internal-security-review.md` | Internal review of the pre-fix design. Not a third-party audit, and not a description of the current contracts. |
| `audit-prep-brief.md` | Prep notes for a future audit firm, written against that same older design. |
| `feature-list-and-architecture.md` | Early product design (v0.5). Several ideas were not built as written. |
| `grokbot-handoff.md` | Handoff from the skeleton stage. |
| `packaging-notes.md` | Checklist from when the tree was packed up, before this GitHub repo. |
| `removed-one-off-scripts.md` | One-off scripts that targeted the deprecated contract and were removed. |

Screenshots of the current demo stay in `docs/screenshots/`. Day-to-day docs stay at the repo root: `README.md`, `DEPLOY.md`, `PRODUCTION-RUNBOOK.md`, and `X-API-integration-notes.md`.
