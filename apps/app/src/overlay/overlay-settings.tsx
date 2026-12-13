import { useEffect, useState, useSyncExternalStore } from "react"

import { pressedKeys, type Keys } from "../../../../packages/protocol/src/overlay"
import { Kbd, Press } from "../kit/primitives"
import { Switch } from "../kit/switch"
import { FieldRow } from "../descriptions/parts/fields"
import { SettingsCard } from "../settings/group"
import { keysPrinted, keysSaid, type OverlaySwitch } from "./switch"

const TITLE = "Home's Tendy over your other windows"

const KEYS_TITLE = "The keys that open and put away Home's Tendy from any app"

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
  const refusal = useSyncExternalStore(overlay.watch, overlay.refused)
  const choose = (choice: Parameters<OverlaySwitch["choose"]>[0]): void => void overlay.choose(choice)
  useNextKeys(listening, (keys) => {
    setListening(false)
    if (keys !== null) choose({ ...chosen, keys })
  })
  return (
    <section aria-label={TITLE} data-overlay-settings="" className="flex min-w-0 flex-col gap-2">
      <h3 className="m-0 text-row-title font-semibold text-ink">On the Mac</h3>
      <SettingsCard>
        <FieldRow name={TITLE}>
          <Switch label={TITLE} on={chosen.on} onFlip={(on) => choose({ ...chosen, on })} />
        </FieldRow>
        <FieldRow name={KEYS_TITLE}>
          <span className="inline-flex gap-1" aria-label={keysSaid(chosen.keys)}>
            {keysPrinted(chosen.keys).map((part) => (
              <span key={part} data-testid="overlay-key">
                <Kbd>{part}</Kbd>
              </span>
            ))}
          </span>
          {listening ? (
            <>
              <span className="text-ui text-ink" role="status">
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
        </FieldRow>
      </SettingsCard>
      <p className="m-0 text-meta text-muted">If nothing happens when you press them, another app may hold them: change them here.</p>
      {refusal === null ? null : (
        <p role="alert" className="m-0 text-meta text-red">
          {refusal}
        </p>
      )}
    </section>
  )
}
