import { useState } from "react"
import { IconCheck, IconCopy, IconExt } from "@/components/v3/icons.tsx"
import { useToast } from "@/components/v3/Toast.tsx"
import { shortAddress } from "@/lib/format.ts"

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false)
  const toast = useToast()
  return (
    <button
      type="button"
      className="copy"
      aria-label={label}
      data-copied={copied ? "true" : "false"}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
        } catch {
          // Clipboard can be denied; the button still reports the attempt.
        }
        setCopied(true)
        toast("Copied")
        window.setTimeout(() => setCopied(false), 1400)
      }}
    >
      <IconCopy />
      <IconCheck />
    </button>
  )
}

export function AddressChip({
  value,
  label,
  full = false,
}: {
  value: string
  label: string
  full?: boolean
}) {
  const short = shortAddress(value)
  return (
    <span className="addr" data-full={full ? "" : undefined}>
      {full ? (
        <>
          <span className="addr-text full" title={value}>
            {value}
          </span>
          <span className="addr-text short" title={value}>
            {short}
          </span>
        </>
      ) : (
        <span className="addr-text" title={value}>
          {short}
        </span>
      )}
      <CopyButton value={value} label={label} />
    </span>
  )
}

export function ExtLink({ href, children }: { href: string; children: string }) {
  return (
    <a className="link" href={href} target="_blank" rel="noreferrer">
      {children}
      <IconExt />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  )
}
