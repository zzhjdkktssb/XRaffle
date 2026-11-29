const REASONS: Array<[string, string]> = [
  ["Not organizer", "只有举办方可以执行这一步。"],
  ["Not authorized backend", "当前钱包不是合约里的已授权后端，不能提交快照或中奖名单。"],
  ["Invalid status", "这场活动的当前状态不允许这个操作。"],
  ["Challenge period not ended", "挑战期还没结束，暂时不能锁定快照。"],
  ["No root", "还没有参与者 Merkle 根。"],
  ["Too early", "还没到开奖时间。"],
  ["Not locked", "快照还没锁定。"],
  ["Proofs required", "当前部署要求使用带 Merkle 证明的方式提交中奖者。"],
  ["Not drawn yet", "Chainlink 随机数还没回写。"],
  ["Winners already set", "中奖名单已经写过了。"],
  ["Invalid winner count", "中奖人数和创建时填写的人数不一致。"],
  ["Winner not in snapshot", "有中奖地址不在已提交的 Merkle 快照里。"],
  ["Not drawn", "活动还没到已开奖状态。"],
  ["Not completed", "要等状态变成「已标记发放」之后才能退回剩余质押。"],
  ["Dispute window open", "争议窗口还开着，暂时不能退回质押。"],
  ["Dispute open", "这场活动还有未结束的争议。"],
  ["Not eligible to dispute", "保证金为 0 时，只有举办方、合约所有者、理事会或已列出的中奖者可以提出争议。"],
  ["Dispute window closed", "争议窗口已经关闭。"],
  ["Dispute already open", "这场活动已经有一条未结束的争议。"],
  ["Cannot cancel", "这个状态不能取消。已开奖之后不能用取消来退回质押。"],
  ["VRF timeout not reached", "随机数请求还没超过链上设定的等待上限，暂时不能取消。"],
  ["Paused", "合约已暂停，普通路径停用。"],
  ["Not a listed winner", "这个地址不在中奖名单里。"],
  ["Insufficient stake", "剩余质押不够支付这笔金额。"],
  ["Zero stake token", "质押代币地址无效。"],
  ["Invalid prize value", "奖金必须大于 0。"],
  ["Empty post id", "请填写活动帖 ID。"],
  ["Draw time must be in future", "开奖时间必须晚于当前区块时间。"],
  ["User rejected", "你在钱包里拒绝了这笔交易。"],
  ["insufficient funds", "钱包里的测试 ETH 不够支付 gas。"],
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
  if (!line) return "交易没有完成。"
  if (line.length > 220) return `${line.slice(0, 220)}…`
  return line
}
