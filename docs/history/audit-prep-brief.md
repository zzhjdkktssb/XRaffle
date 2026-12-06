> **Historical — pre-fix design.** This brief was written for the deprecated Base Sepolia contract `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB` and an earlier winner-selection design (the backend chose winners; proofs could be turned off). The current deployment is XLottery `0x46C04AfDCbae97645B56Cf71EC71aa7E8b20fAa1` with library `0x5EDecD51462b075905E1438E345D51bbC64bab5F`. Current behavior is the Solidity in `contracts/` and the tests in `test/`. This file is not an audit report.

# XLottery formal audit prep brief

For a future **independent third-party audit firm**. This brief and the in-repo `internal-security-review.md` are **not** audit reports and must not be described as a third-party audit by Grok or this bot.

## One-line product summary

XLottery is an on-chain raffle escrow contract: the organizer stakes 100% of prize value in stablecoin, an authorized backend submits a participant Merkle snapshot, Chainlink VRF v2.5 provides the random seed, the backend sets winners, then prizes can be marked distributed, stake refunded, and disputes/compensation handled via a council process.

## Suggested audit scope

**Include:**

- `contracts/XLottery.sol` and its inheritance (`VRFConsumerBaseV2Plus` / `ConfirmedOwner`, OpenZeppelin `ReentrancyGuard`, `Pausable`, `SafeERC20`, `MerkleProof`)
- Constructor, all owner/guardian/backend/council entry points, state machine (Created → … → Cancelled)
- Stake and refund accounting, `distributeCryptoPrize`, dispute bonds, proposal timelock
- Merkle leaf format and `setWinnersWithProofs`
- VRF request / callback / timeout cancel
- Backend trust boundary: `backend/lotteryBackend.js`, `backend/bindings.js`, `backend/xClient.js` (blue-check filtering, binding signatures, off-chain winner selection)
- Deploy and permission parameters: deployed testnet instance vs planned production defaults (see `../../PRODUCTION-RUNBOOK.md`)
- Test suite as a behavior specification: `test/Audit.test.js`, `test/Security.test.js`, `test/Backend.test.js`, `test/XLottery.test.js`

**Usually exclude or scope separately:**

- Frontend visuals / UX (but wallet approval amounts and wrong network config are worth a glance)
- MockERC20 (test-only, and anyone can mint)
- Mainnet deploy keys and custody process (provide after deploy)
- Chainlink coordinator, stablecoin contracts, and the X platform itself

## Deployed code (Base Sepolia, non-production)

| Item | Value |
|------|-------|
| Chain | Base Sepolia (84532) |
| XLottery | `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB` |
| Deploy tx | `0x05e4b2e26d2ca21deef582a272a022d9e6dddfd9643bab24be78fe84f10cb52b` |
| Owner | `0xb3124eea2a0dCcD4aeF624185Fea7F615b652435` |
| Compiler | solc 0.8.20+commit.a1b79de6, optimizer on, 200 runs, evm paris |
| Sourcify | exact match: https://repo.sourcify.dev/84532/0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB |
| Blockscout | https://base-sepolia.blockscout.com/address/0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB?tab=contract |
| VRF Coordinator | `0x5C210eF41CD1a72de73bF76eC39637bB0d3d7BEE` |
| Constructor args | coordinator as above; subscription ID `1379759898207141505239779560247566549025885036972932604484898830950630761658`; 30 gwei key hash `0x9e1344a1247c8a1785d0a4681a27152bffdb43666ae5bf7d14d24a5efd44bf71` |

The testnet demo also deployed Mock USDC `0xBc1787A69f14D8D6E75A5eeE16F3Fc98a8b6F448` (freely mintable). Official USDC `0x036CbD53842c5426634e7929541eC2318f3dCF7e` was not used for that demo.

**Important:** That deprecated testnet instance was changed during the demo to a 30-second challenge period, 1-hour dispute window, and the deployer as authorized backend. That is not a production configuration, and it is not the current deployment. Auditors should also read the target defaults in `../../PRODUCTION-RUNBOOK.md` and `../../launch-defaults.example.json`.

## Known issues and trust assumptions (please review)

Details and internal ratings are in `internal-security-review.md`. Cover at least:

1. The authorized backend is the trusted party for snapshots and winner lists; `requireWinnerProofs` does not remove that trust.
2. Before lock, the Merkle root can be resubmitted and overwritten, resetting the challenge clock.
3. Owner can set challenge period / dispute window to 0; there is no on-chain floor.
4. `markPrizesDistributed` does not perform on-chain delivery; off-chain prizes cannot be verified.
5. Default (and current testnet) guardian, treasury, and council are the same deployer; council is 1-of-1.
6. No formal third-party audit. This internal review does not replace one.
7. Production must switch away from freely mintable stablecoin.
8. No live X API integration verification yet; binding and blue-check filtering are covered only in mock / unit tests.

## Materials the audit firm will still need from us

- A pinned commit / release tag of this repo, plus compile settings that match the deployed bytecode (Sourcify exact match already exists)
- This brief, the internal review, `../../PRODUCTION-RUNBOOK.md`, `../../DEPLOY.md`, `base-sepolia-deploy-report.md`
- An explicit threat model: malicious organizer, malicious backend, owner key compromise, bystander disputes, VRF delay, stablecoin anomalies
- Production permission design: multisig owner, council members, backend custody, who holds the X Bearer
- Any proxy/upgrade plans: current implementation has **no** proxy; contract logic is not upgradeable — only owner-controlled parameters can change
- Test instructions: `npx hardhat test`
- The old demo's local record was `data/base-sepolia-demo-flow.json` (no private keys, lottery ID 0). That directory is gitignored, so the file is not in the repository. The on-chain record is in `base-sepolia-deploy-report.md`.

## Explicit remaining external dependencies (audit cannot substitute)

- Real X API Bearer and the resulting production data pipeline
- User signatures (wallet binding, organizer stake/refund, disputes, etc.)
- The independent third-party audit itself and re-review after issue fixes
- Mainnet keys, mainnet VRF subscription, mainnet stablecoin, and the mainnet deploy decision
