import { useState, type ComponentProps } from "react"
import { pairingScanner } from "../../../../packages/renderer/src/platform/pairing-scanner"
import { PairingScreen } from "../../../../packages/renderer/src/shell/PairingScreen"
import { nativePairingScanner } from "./native-pairing"

export function MobilePairingScreen(props: Omit<ComponentProps<typeof PairingScreen>, "onScan" | "initialCode" | "scanOnly">) {
  const [opening, setOpening] = useState(false)
  const [scanRefusal, setScanRefusal] = useState<string | null>(null)
  const camera = pairingScanner() ?? nativePairingScanner()
  const scan = camera === undefined ? undefined : async () => {
    if (opening || props.pending) return
    setOpening(true)
    setScanRefusal(null)
    try {
      await camera()
    } catch {
      setScanRefusal("The camera could not open. Try scanning again.")
    } finally {
      setOpening(false)
    }
  }
  return <PairingScreen {...props} scanOnly={camera !== undefined} pending={props.pending || opening} pendingLabel={opening ? "Opening camera…" : "Connecting…"} refusal={scanRefusal ?? props.refusal} onScan={scan} />
}
