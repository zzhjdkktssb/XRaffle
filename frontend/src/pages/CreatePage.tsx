import { useEffect, useRef, useState } from "react"
import { ManualCreate } from "@/pages/create/ManualCreate.tsx"
import { SentenceCreate } from "@/pages/create/SentenceCreate.tsx"
import type { ManualSeed } from "@/lib/createFields.ts"

export function CreatePage() {
  const [mode, setMode] = useState<"sentence" | "manual">(() =>
    new URLSearchParams(window.location.search).get("manual") === "1" ? "manual" : "sentence",
  )
  const [seed, setSeed] = useState<ManualSeed | null>(null)
  const [manualKey, setManualKey] = useState(0)
  const first = useRef(true)

  useEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    const id = mode === "manual" ? "h-manual" : "h-prompt"
    document.getElementById(id)?.focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }, [mode])

  if (mode === "manual") {
    return <ManualCreate key={manualKey} seed={seed} onSentence={() => setMode("sentence")} />
  }

  return (
    <SentenceCreate
      onManual={(next) => {
        setSeed(next)
        setManualKey((key) => key + 1)
        setMode("manual")
      }}
    />
  )
}
