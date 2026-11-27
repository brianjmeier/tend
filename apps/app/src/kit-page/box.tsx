import { cx } from "../kit/icons"
import { ITEM, POPUP } from "../kit/menu"
import type { Place } from "../descriptions/place"
import { Heading, Word, type Listed } from "../descriptions/parts/menu/listed"
import { Sentence } from "../descriptions/parts/press/press"
import { closesOnDim, closesOnEscape, SURFACE, type Covering } from "../descriptions/parts/overlay/covering"

function BoxCover({ name, role, surface, onClose, children }: Covering) {
  return (
    <div data-dimmed="box" className="relative flex min-h-[220px] min-w-0 overflow-hidden rounded-card bg-scrim-strong p-4" onClick={closesOnDim(onClose)} onKeyDown={closesOnEscape(onClose, () => {})}>
      <div role={role} aria-modal="false" aria-label={name} tabIndex={-1} className={cx(SURFACE, surface)}>
        {children}
      </div>
    </div>
  )
}

function BoxMenu({ name, rows, close }: Listed) {
  return (
    <div
      role="menu"
      aria-label={name}
      className={cx(POPUP, "w-max min-w-[200px] max-w-full self-start bg-surface")}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return
        event.stopPropagation()
        close.act()
      }}
    >
      <Heading name={name} />
      {rows.map((row, index) => (
        <Sentence key={index} told={row.press}>
          {(described) => (
            <button type="button" role="menuitem" aria-describedby={described} className={cx(ITEM, "text-ink hover:bg-hover focus-visible:bg-hover")} onClick={row.press.act}>
              <Word row={row} />
            </button>
          )}
        </Sentence>
      ))}
    </div>
  )
}

export const IN_THE_BOX: Place = { Cover: BoxCover, Menu: BoxMenu, toast: { at: "box", placed: "self-start" } }
