import { Kbd } from "../kit/primitives"
import { OverlaySettings } from "../overlay/overlay-settings"
import type { OverlaySwitch } from "../overlay/switch"
import { KEY_GROUPS, KEY_ROWS } from "../shell/keys"
import { SettingsCard } from "./group"
import { LABEL, ROW } from "./row"

export function KeyboardSection({ overlay }: { readonly overlay: OverlaySwitch | null }) {
  return (
    <div className="flex flex-col gap-4">
      {overlay === null ? null : <OverlaySettings overlay={overlay} />}
      {KEY_GROUPS.map((group) => {
        const rows = KEY_ROWS.filter((shortcut) => shortcut.group === group)
        return (
          <section key={group} aria-label={group} data-key-group={group} className="flex min-w-0 flex-col gap-2">
            <h3 className="m-0 flex items-baseline gap-2 text-row-title font-semibold text-ink">
              {group}
              <span className="tabular-nums text-meta font-normal text-muted">{rows.length}</span>
            </h3>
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
      })}
    </div>
  )
}
