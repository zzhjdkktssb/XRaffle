const REASONS: Array<[string, string]> = [
  ["Not organizer", "Only the organizer can take this step."],
  ["Not authorized backend", "This wallet is not an authorized backend on the contract, so it cannot submit the snapshot or winners."],
  ["Invalid status", "This raffle’s current status does not allow that action."],
  ["Challenge period not ended", "The challenge period has not ended yet, so the snapshot cannot be locked."],
  ["No root", "There is no participants Merkle root yet."],
  ["Too early", "Draw time has not been reached yet."],
  ["Not locked", "The snapshot is not locked yet."],
  ["Proofs required", "This deployment requires submitting winners with Merkle proofs."],
  ["Not drawn yet", "Chainlink randomness has not been written back yet."],
  ["Winners already set", "The winner list has already been written."],
  ["Invalid winner count", "The winner count does not match what was set at creation."],
  ["Winner not in snapshot", "A winner address is not in the submitted Merkle snapshot."],
  ["Not drawn", "The raffle has not reached the Drawn status yet."],
  ["Not completed", "Wait until status is “Marked distributed” before refunding remaining stake."],
  ["Dispute window open", "The dispute window is still open, so stake cannot be refunded yet."],
  ["Dispute open", "This raffle still has an open dispute."],
  ["Not eligible to dispute", "When the bond is zero, only the organizer, contract owner, council, or a listed winner can raise a dispute."],
  ["Dispute window closed", "The dispute window has already closed."],
  ["Dispute already open", "This raffle already has an open dispute."],
  ["Cannot cancel", "This status cannot be cancelled. After draw, cancellation cannot be used to refund stake."],
  ["VRF timeout not reached", "The randomness request has not exceeded the on-chain wait limit yet, so it cannot be cancelled."],
  ["Paused", "The contract is paused; normal paths are disabled."],
  ["Not a listed winner", "This address is not on the winner list."],
  ["Insufficient stake", "Remaining stake is not enough to cover this amount."],
  ["Zero stake token", "Stake token address is invalid."],
  ["Invalid prize value", "Prize value must be greater than zero."],
  ["Empty post id", "Please enter the campaign post ID."],
  ["Draw time must be in future", "Draw time must be later than the current block time."],
  ["User rejected", "You rejected this transaction in the wallet."],
  ["insufficient funds", "This wallet does not have enough test ETH for gas."],
]

export function explainError(error: unknown) {
  const text = error instanceof Error ? `${error.message}\n${"shortMessage" in error ? String(error.shortMessage) : ""}` : String(error)
  for (const [needle, message] of REASONS) {
    if (text.includes(needle)) return message
  }
  const line = text
    .split("\n")
    .map((item) => item.trim())
    .find((item) => item && !item.startsWith("Request Arguments") && !item.startsWith("Contract Call") && !item.startsWith("Docs:") && !item.startsWith("Version:"))
  if (!line) return "The transaction did not complete."
  if (line.length > 220) return `${line.slice(0, 220)}…`
  return line
}
