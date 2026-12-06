import { CopyButton } from "@/components/v3/AddressChip.tsx"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { appConfig } from "@/config.ts"
import { explainError } from "@/lib/errors.ts"
import { basescanTx, shortAddress } from "@/lib/format.ts"

export function TxNotice({
  hash,
  error,
  pending,
}: {
  hash?: `0x${string}`
  error?: unknown
  pending?: boolean
}) {
  if (!hash && !error && !pending) return null
  const explorer = hash ? basescanTx(hash, appConfig.chainId) : null
  return (
    <Alert variant={error ? "destructive" : "default"}>
      <AlertTitle>{error ? "Did not complete" : pending ? "Transaction pending" : "Transaction submitted"}</AlertTitle>
      <AlertDescription>
        {error ? explainError(error) : null}
        {hash ? (
          <span className="addr" style={{ marginTop: "0.35rem" }}>
            <span className="sr-only">{hash}</span>
            {explorer ? (
              <a className="link" href={explorer} target="_blank" rel="noreferrer">
                {shortAddress(hash)}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            ) : (
              <span className="addr-text" title={hash}>
                {shortAddress(hash)}
              </span>
            )}
            <CopyButton value={hash} label="Copy transaction hash" />
          </span>
        ) : null}
      </AlertDescription>
    </Alert>
  )
}
