import { useState, type ComponentProps } from "react"
import { pairingScanner } from "../../../../packages/renderer/src/platform/pairing-scanner"
import { PairingScreen } from "../../../../packages/renderer/src/shell/PairingScreen"

/** Camera access stays on the bundled launcher; the served page only asks to return. */
export function MobilePairingScreen(props: Omit<ComponentProps<typeof PairingScreen>, "onScan">) {
  const [opening, setOpening] = useState(false)
  const [scanRefusal, setScanRefusal] = useState<string | null>(null)
  const camera = pairingScanner()
  const scan = camera === undefined ? undefined : async () => {
    if (opening || props.pending) return
    setOpening(true)
    setScanRefusal(null)
    try {
      await camera()
    } catch {
      setScanRefusal("The camera could not open. Try again or type the code.")
    } finally {
      setOpening(false)
    }
  }
  return <PairingScreen {...props} pending={props.pending || opening} refusal={scanRefusal ?? props.refusal} onScan={scan} />
}
