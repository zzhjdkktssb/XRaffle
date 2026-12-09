// Fails if a sentence from the pre-v3 UI is missing from frontend/src.
// Copy may be hidden in a popover, Learn more, or a collapsed panel, but the
// original wording has to stay in the source so the rendered tree can show it.
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../src", import.meta.url))
const sentences = [
  "This is not an official X product, is not approved by X, and has not had a third-party audit. Participants enter for free—no payment and no stake. The organizer locks 100% of the stated prize in the contract until it is paid to winners or refunded. Sign in with X is not connected; the page will not show any account as verified.",
  "The contract still uses the historical name XLottery. Current examples point at addresses already deployed on Base Sepolia and do not mean production launch. Likes, follows, and reposts are never performed by this page on your behalf.",
  "Each raffle maps to an X post. The organizer locks the full prize in the contract, and an authorized backend submits the participant snapshot after registration ends. Winner ranks are computed on chain from Chainlink VRF; anyone can submit the matching Merkle proofs. Raffles in “Created” status are not staked yet.",
  "The next raffle id on the contract is still 0. Connect a wallet to create the first one. Participants never pay here.",
  "Showing the latest 50 raffles. Older ones can be opened by id.",
  "You can create only, or approve and call createAndStake in one flow to lock the prize immediately. Unstaked raffles stay in “Created”.",
  "Connect the organizer wallet to sign. You can still fill the form now.",
  "Stake-token whitelist is enabled. Switch to an allowed token, or ask the owner to call setStakeTokenAllowed first.",
  "The post ID is stored on chain only and must be 1 to 19 digits. This page never requests X with it.",
  "Connect the organizer wallet first.",
  "Post ID must be 1 to 19 digits.",
  "Winner count must be an integer from 1 to 100.",
  "Could not read this token’s decimals() yet.",
  "Reading decimals() and symbol(). Creation is blocked until they load.",
  "This token is on the whitelist.",
  "Numbers come from the contract, not the X API.",
  ". This only opens the page; it will not like, follow, or repost for you.",
  "Post ID is not digits-only, so no X link is generated and it is not queried.",
  "“Mint test tokens” appears only on testnets when the token implements isMockToken(). Mainnet and ordinary ERC-20s never show this button.",
  "Ranks come from on-chain randomness and participant count. The page only shows addresses the contract already accepted.",
  "Anyone can submit proofs from the local roster and on-chain randomness. The roster must match the submitted Merkle root; this page does not change ranks.",
  "Entry is closed. It does not call api.x.com or api.twitter.com, and will not show as verified.",
  "Eligibility checks stay in this browser for local demo only. They are not a binding proof and cannot build an official snapshot.",
  "After you connect a wallet, these demo checks are stored locally.",
  "Randomness requested. Winner proofs cannot be submitted until it is fulfilled.",
  "Local roster root does not match the on-chain root; cannot submit.",
  "Paste the same addresses as the on-chain snapshot; winners are derived here. Manual selection is not allowed.",
  "A dispute is still open; claims will fail.",
  "No open dispute on chain.",
  "This wallet is not on the winner list. Other participants must use the proof-based path.",
  "Connect a council wallet to confirm, execute, compensate, or slash.",
  "Raffle id is not a number.",
  "Someone challenged this snapshot; locking stays paused until the council resolves it.",
  "Randomness has not timed out yet. After timeout the organizer or owner can cancel; until then only a council proposal can cancel.",
  "Neither the organizer nor the owner can cancel unilaterally around snapshot lock. The council can propose a cancel.",
  "The organizer cannot raise a dispute on their own raffle.",
  "Outside the dispute window, or a dispute was already raised.",
  "Disputes can only be raised after winners are set.",
  "This browser has no injected wallet. Install MetaMask or another EIP-1193 wallet, then refresh. You can still view raffles already on chain without connecting.",
  "Only the organizer can take this step.",
  "This wallet is not an authorized backend on the contract, so it cannot submit the snapshot or winners.",
  "This raffle’s current status does not allow that action.",
  "The challenge period has not ended yet, so the snapshot cannot be locked.",
  "There is no participants Merkle root yet.",
  "Draw time has not been reached yet.",
  "The snapshot is not locked yet.",
  "This deployment requires submitting winners with Merkle proofs.",
  "Chainlink randomness has not been written back yet.",
  "The winner list has already been written.",
  "The winner count does not match what was set at creation.",
  "A winner address is not in the submitted Merkle snapshot.",
  "The raffle has not reached the Drawn status yet.",
  "Wait until status is “Marked distributed” before refunding remaining stake.",
  "The dispute window is still open, so stake cannot be refunded yet.",
  "This raffle still has an open dispute.",
  "When the bond is zero, only the organizer, contract owner, council, or a listed winner can raise a dispute.",
  "The dispute window has already closed.",
  "This raffle already has an open dispute.",
  "This status cannot be cancelled. After draw, cancellation cannot be used to refund stake.",
  "The randomness request has not exceeded the on-chain wait limit yet, so it cannot be cancelled.",
  "The contract is paused; normal paths are disabled.",
  "This address is not on the winner list.",
  "Remaining stake is not enough to cover this amount.",
  "Stake token address is invalid.",
  "Prize value must be greater than zero.",
  "Please enter the campaign post ID.",
  "Draw time must be later than the current block time.",
  "You rejected this transaction in the wallet.",
  "This wallet does not have enough test ETH for gas.",
  "The transaction did not complete.",
  "decimals. Amounts are converted with parseUnits using this decimals().",
  " · this is the connected wallet",
  "Claimable for this wallet:",
  "Claim status:",
  "Approve the contract to pull",
  "Waiting for wallet and on-chain confirmation…",
  "Did not complete",
  "Transaction pending",
  "Transaction submitted",
  "Approve, create, and stake",
  "Create only, stake later",
  "Back to raffle list",
  "Could not read the contract",
  "Raffle list did not finish loading",
  "No raffles yet",
  "Raffle not found",
  "Stake at creation (approve, then createAndStake)",
  "Add current address to roster",
  "Save in this browser",
  "Submit VRF winner proofs",
  "Claim my share",
  "Cancel this raffle",
  "Refund unclaimed stake",
  "Mark prize distribution complete",
  "Sign in with X",
  " · unverified",
  " · Not staked yet",
  "Contract paused",
  "Not staked yet",
  // Added with the optional Grok parser. The local-parser sentences above stay as they were.
  "Your sentence is sent to our server for Grok to read. If that fails, this browser reads it.",
  "Read by Grok on our server. Check every field.",
  "Grok was unavailable. This browser read it.",
  "An estimate from Grok, not a live price and not a market quote. You confirm or change the value before anything is staked. The winner receives that staked stablecoin equivalent.",
  "Grok reads your sentence on our server; the API key stays there and never reaches this page. If it fails, fixed rules in this browser take over. Example estimates are not live prices or market quotes.",
  "Grok did not answer, so this browser parsed your sentence with fixed rules. Example estimates are not live prices or market quotes.",
  "Grok parser",
  // One-sentence stake flow. Older button sentences stay in the source.
  "Stake & create",
  "1/2 Approving the stake token",
  "2/2 Creating and staking",
  "Confirming the batch in your wallet",
  "Paste an x.com or twitter.com status link, or the post ID.",
  "Stake did not finish. Try again. An approval that already went through is skipped.",
  "One confirmation when your wallet can batch both calls. Otherwise it approves, then creates and stakes.",
  "Giveaway an iPhone 18 Pro, 3 winners, draw next Friday 8pm",
  // Shown on Chinese drafts. English hides this label and keeps the sentence below it.
  "示例估价"
]

function files(dir) {
  const out = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...files(path))
    else if (name.endsWith(".ts") || name.endsWith(".tsx")) out.push(path)
  }
  return out
}

const source = files(root).map((path) => readFileSync(path, "utf8")).join("\n")
const missing = sentences.filter((sentence) => !source.includes(sentence))
if (missing.length) {
  console.error("Missing original copy (" + missing.length + "):")
  for (const sentence of missing) console.error("\n- " + sentence)
  process.exit(1)
}
console.log("copy check ok:", sentences.length, "sentences still in frontend/src")
