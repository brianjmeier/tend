import { useId } from "react"

import { Kbd } from "../kit/primitives"
import { OverlaySettings } from "../overlay/overlay-settings"
import type { OverlaySwitch } from "../overlay/switch"
import { KEY_GROUPS, KEY_ROWS } from "../shell/keys"
import { Eyebrow, GROUP, GROUPS, SettingsCard } from "./group"
import { LABEL, ROW } from "./row"

function KeyGroup({ group }: { readonly group: (typeof KEY_GROUPS)[number] }) {
  const id = useId()
  const rows = KEY_ROWS.filter((shortcut) => shortcut.group === group)
  return (
    <section aria-labelledby={id} data-key-group={group} className={GROUP}>
      <Eyebrow level="h3" voice="sub" id={id} name={group} note={`${rows.length} shortcuts`} press={null} />
      <SettingsCard>
        {rows.map((shortcut) => (
          <div key={shortcut.keys.printed} className={ROW} data-key-row={shortcut.keys.printed}>
            <span className={LABEL}>{shortcut.words}</span>
            <span className="inline-flex flex-none gap-1">
              {shortcut.keys.printed.split(" · ").map((part) => (
                <Kbd key={part}>{part}</Kbd>
              ))}
            </span>
          </div>
        ))}
      </SettingsCard>
    </section>
  )
}

export function KeyboardSection({ overlay }: { readonly overlay: OverlaySwitch | null }) {
  return (
    <div className={GROUPS}>
      {overlay === null ? null : <OverlaySettings overlay={overlay} />}
      {KEY_GROUPS.map((group) => (
        <KeyGroup key={group} group={group} />
      ))}
    </div>
  )
}
