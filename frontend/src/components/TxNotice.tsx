import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { appConfig } from "@/config.ts"
import { explainError } from "@/lib/errors.ts"
import { basescanTx } from "@/lib/format.ts"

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
          <span className="mt-1 block font-mono text-xs break-all">
            {explorer ? (
              <a className="underline underline-offset-4" href={explorer} target="_blank" rel="noreferrer">
                {hash}
              </a>
            ) : (
              hash
            )}
          </span>
        ) : null}
      </AlertDescription>
    </Alert>
  )
}
