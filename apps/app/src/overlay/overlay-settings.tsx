import { useEffect, useState, useSyncExternalStore } from "react"

import { pressedKeys, type Keys } from "../../../../packages/protocol/src/overlay"
import { Kbd, Press } from "../kit/primitives"
import { Switch } from "../kit/switch"
import { keysPrinted, keysSaid, type OverlaySwitch } from "./switch"

const TITLE = "Home's Tendy over your other windows"

const useNextKeys = (listening: boolean, heard: (keys: Keys | null) => void): void => {
  useEffect(() => {
    if (!listening) return
    const down = (event: KeyboardEvent): void => {
      event.preventDefault()
      event.stopPropagation()
      if (event.code === "Escape") return heard(null)
      const keys = pressedKeys(event)
      if (keys !== null) heard(keys)
    }
    window.addEventListener("keydown", down, true)
    return () => window.removeEventListener("keydown", down, true)
  }, [listening, heard])
}

export function OverlaySettings({ overlay }: { readonly overlay: OverlaySwitch }) {
  const chosen = useSyncExternalStore(overlay.watch, overlay.chosen)
  const [listening, setListening] = useState(false)
  const [refusal, setRefusal] = useState<string | null>(null)
  const choose = (choice: Parameters<OverlaySwitch["choose"]>[0]): void => {
    setRefusal(null)
    void overlay.choose(choice).then(setRefusal)
  }
  useNextKeys(listening, (keys) => {
    setListening(false)
    if (keys !== null) choose({ ...chosen, keys })
  })
  return (
    <section aria-label={TITLE} data-overlay-settings="" className="flex flex-col gap-1 px-[10px] pb-3">
      <h3 className="m-0 pb-1 pt-[6px] text-eyebrow uppercase text-faint">On the Mac</h3>
      <div className="flex min-h-7 items-center gap-3 text-ui text-ink">
        <Switch label={TITLE} on={chosen.on} onFlip={(on) => choose({ ...chosen, on })} />
        <span aria-hidden="true">{TITLE}</span>
      </div>
      <div className="flex min-h-7 flex-wrap items-center gap-3 text-ui">
        <span className="inline-flex gap-1" aria-label={keysSaid(chosen.keys)}>
          {keysPrinted(chosen.keys).map((part) => (
            <span key={part} data-testid="overlay-key">
              <Kbd>{part}</Kbd>
            </span>
          ))}
        </span>
        <span className="text-muted">opens and puts away Home's Tendy from any app</span>
        {listening ? (
          <>
            <span className="text-ink" role="status">
              Press the new keys
            </span>
            <Press kind="quiet" icon="x" onClick={() => setListening(false)}>
              Keep these
            </Press>
          </>
        ) : (
          <Press kind="quiet" icon="keyboard" onClick={() => setListening(true)}>
            Change the keys
          </Press>
        )}
      </div>
      <p className="m-0 text-meta text-muted">If nothing happens when you press them, another app may hold them: change them here.</p>
      {refusal === null ? null : (
        <p role="alert" className="m-0 text-meta text-red">
          {refusal}
        </p>
      )}
    </section>
  )
}
