import { Kbd } from "../kit/primitives"
import { KEY_GROUPS, SHORTCUTS } from "../shell/keys"

export function KeyboardSection() {
  return (
    <div className="flex flex-col gap-3">
      {KEY_GROUPS.map((group) => {
        const rows = SHORTCUTS.filter((shortcut) => shortcut.group === group)
        return (
          <section key={group} aria-label={group} data-key-group={group}>
            <h3 className="m-0 flex items-baseline gap-2 px-[10px] pb-1 pt-[6px] text-eyebrow uppercase text-faint">
              {group}
              <span className="tabular-nums">{rows.length}</span>
            </h3>
            <div className="grid grid-cols-2 gap-x-6 pb-1">
              {rows.map((shortcut) => (
                <div key={shortcut.keys.printed} className="flex min-h-7 items-center gap-3 px-[10px] py-[3px] text-ui text-ink" data-key-row={shortcut.keys.printed}>
                  <span className="inline-flex w-[100px] flex-none gap-1">
                    {shortcut.keys.printed.split(" · ").map((part) => (
                      <Kbd key={part}>{part}</Kbd>
                    ))}
                  </span>
                  <span className="text-muted">{shortcut.words}</span>
                </div>
              ))}
            </div>
          </section>
        )
      })}
    </div>
  )
}
