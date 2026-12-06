import { LookSection } from "../../../../../../packages/kit/src/parts/looksection/looksection"
import { Press } from "../../../kit/primitives"
import type { OverlaySwitch } from "../../../overlay/switch"
import type { Appearances } from "../../../settings/appearance"
import { SettingsCard } from "../../../settings/group"
import { KeyboardSection } from "../../../settings/keyboard-section"
import { usePresses } from "../../presses"
import { drawn } from "../drawing"
import { AppearanceSection } from "../settings/appearance-section"
import { InSettings } from "../settings/opened"
import { SettingsSection } from "../settingspage/settingspage"

const KIT_OPENED = { kind: "open", subject: { kind: "kit" } } as const

export function Look({ appearance, overlay, onKit }: { readonly appearance: Appearances; readonly overlay: OverlaySwitch | null; readonly onKit: (() => void) | null }) {
  return (
    <>
      <SettingsCard>
        <AppearanceSection appearance={appearance} />
      </SettingsCard>
      <KeyboardSection overlay={overlay} />
      {onKit === null ? null : (
        <p className="m-0">
          <Press kind="quiet" icon="shapes" onClick={onKit}>
            Every part of the kit
          </Press>
        </p>
      )}
    </>
  )
}

function LookOpened() {
  const presses = usePresses()
  return (
    <InSettings>
      {({ port }) => (
        <SettingsSection kind="look">
          <Look appearance={port.appearance} overlay={port.overlay} onKit={() => void presses.send(KIT_OPENED)} />
        </SettingsSection>
      )}
    </InSettings>
  )
}

export const DrawnLookSection = drawn(LookSection, () => <LookOpened />)
