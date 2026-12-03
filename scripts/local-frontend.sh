#!/usr/bin/env bash
# Start a local Hardhat node if needed, then deploy contracts and write frontend/.env.local.
set -euo pipefail
cd "$(dirname "$0")/.."

RPC_URL="${LOCAL_RPC_URL:-http://127.0.0.1:8545}"

rpc_ready() {
  curl -sS -m 2 -X POST "$RPC_URL" \
    -H "Content-Type: application/json" \
    --data '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' \
    | grep -q "0x7a69"
}

if ! rpc_ready; then
  echo "Starting Hardhat node on 127.0.0.1:8545 ..."
  npx hardhat node --hostname 127.0.0.1 --port 8545 > /tmp/x-lottery-hardhat-node.log 2>&1 &
  echo $! > /tmp/x-lottery-hardhat-node.pid
  for i in $(seq 1 40); do
    if rpc_ready; then
      break
    fi
    sleep 0.25
  done
  if ! rpc_ready; then
    echo "Hardhat node did not become ready. See /tmp/x-lottery-hardhat-node.log"
    exit 1
  fi
  echo "Hardhat node is up (pid $(cat /tmp/x-lottery-hardhat-node.pid))."
else
  echo "Using existing Hardhat node at $RPC_URL"
fi

npx hardhat run scripts/setup-frontend.js --network localhost
echo
echo "Start the UI with: npm run frontend:dev"
echo "Open http://127.0.0.1:43127 and connect a local Hardhat demo account"
echo "After you create and stake a lottery, run: npm run local:demo"
echo "Or use the in-page \"One-click mock snapshot and draw\" control. Do not copy the root .env into frontend/."
