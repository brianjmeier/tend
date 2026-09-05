import { useEffect, useState, type ComponentProps } from "react"
import { pairingScanner } from "../../../../packages/renderer/src/platform/pairing-scanner"
import { PairingScreen } from "../../../../packages/renderer/src/shell/PairingScreen"

const DRAFT_KEY = "tend.pairing-draft"
const restoreDraft = (): string => {
  try {
    return window.sessionStorage.getItem(DRAFT_KEY) ?? ""
  } catch { return "" }
}

/** The camera borrows the form's appearance and draft; Cancel returns to this exact origin. */
export function MobilePairingScreen(props: Omit<ComponentProps<typeof PairingScreen>, "onScan" | "initialCode">) {
  const [initialCode] = useState(restoreDraft)
  useEffect(() => {
    try { window.sessionStorage.removeItem(DRAFT_KEY) } catch { /* Storage can be unavailable. */ }
  }, [])
  const [opening, setOpening] = useState(false)
  const [scanRefusal, setScanRefusal] = useState<string | null>(null)
  const camera = pairingScanner()
  const scan = camera === undefined ? undefined : async (code: string) => {
    if (opening || props.pending) return
    setOpening(true)
    setScanRefusal(null)
    try {
      try { window.sessionStorage.setItem(DRAFT_KEY, code) } catch { /* Native context still carries the draft if browser storage is unavailable. */ }
      await camera(code)
    } catch {
      try { window.sessionStorage.removeItem(DRAFT_KEY) } catch { /* Storage can be unavailable. */ }
      setScanRefusal("The camera could not open. Try again or type the code.")
    } finally {
      setOpening(false)
    }
  }
  return <PairingScreen {...props} onPair={code => { setScanRefusal(null); props.onPair(code) }} initialCode={initialCode} pending={props.pending || opening} pendingLabel={opening ? "Opening camera…" : "Connecting…"} refusal={scanRefusal ?? props.refusal} onScan={scan} />
}
