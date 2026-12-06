# Removed one-off scripts

These scripts targeted the deprecated XLottery `0xE7C14bBd5499eC670597E6D09Fc1028661ae73FB` or a single debugging moment. The ones that still contained code also refused to run, because that code used the pre-fix Merkle layout or the pre-fix "refund the whole stake" behavior. They were removed so a new reader would not run them by mistake.

| Removed file | Why it is gone |
| --- | --- |
| `scripts/testnet-flow-base-sepolia.js` | Refused to run. It built the old address-only Merkle tree, used a non-numeric post id, and shortened the challenge period to 30 seconds on the deprecated contract. |
| `scripts/finalize-demo-winners.js` | Refused to run. It finished lottery 0 on the deprecated contract with that old Merkle tree. |
| `scripts/finish-testnet-prize-refund.js` | Refused to run. It marked prizes distributed and then refunded the full stake, which the current contracts do not do. Unclaimed stake is refundable only after the dispute window and the claim period, and only for the remainder. |
| `scripts/block-times-refund.js` | Printed the Asia/Shanghai time of two specific blocks from that old refund attempt. |
| `scripts/read-lottery0-state.js` | Read lottery 0 on the deprecated contract through a storage getter the current contract does not expose. Replaced by `scripts/read-lottery-state.js`, which reads the current deployment through `getLottery`. |
| `scripts/constructor-args-base-sepolia.js` | Moved to `deprecated-deployment-constructor-args.js` in this folder. Those arguments belong to the deprecated deploy only. |

`keccak256` and `merkletreejs` were only used by the old Merkle scripts. The project now builds trees in `backend/merkle.js` with the same double-hash layout as the contracts.
