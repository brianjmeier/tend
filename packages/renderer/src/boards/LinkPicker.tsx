/**
 * Linking a box to a session, from the selection's island (h4 Link… /
 * Relink): a panel of every session on the snapshot, grouped by station,
 * each row the session's name and its state word — except the conversation
 * whose board this is (a board does not link to itself) and anything
 * archived (not on the snapshot to begin with). A choice is one `link` op;
 * the canvas sends it and the snapshot answers. Unlink is the island's own
 * verb now, never a row here.
 *
 * On the kit's utilities (a menu's rows, an eyebrow per station, the
 * palette's filter past FILTER_FROM rows); the arrows walk the rows, Enter
 * chooses, Escape closes, a click away closes (the canvas's dismiss).
 */

import { useCallback, useRef, useState } from "react"

import type { TendBoardStation } from "../../../protocol/src/client"
import { cx, FOCUS_RING, Icon } from "../../../kit/src/index"
import { sessionStateWord } from "./glance"
import { listedSessions } from "../../../protocol/src/listed-sessions"

/** Past this many rows the panel grows a filter field (the composer's rule). */
export const FILTER_FROM = 12

export type LinkChoice = {
  readonly id: string
  readonly label: string
  readonly word: string
}

export type LinkGroup = {
  readonly id: string
  readonly label: string
  readonly items: readonly LinkChoice[]
}

/** The rows the picker offers: every session but the owner, by station. */
export const linkChoices = (
  stations: readonly TendBoardStation[],
  owner: string,
): LinkGroup[] =>
  stations
    .map((station) => ({
      id: station.id,
      label: station.title,
      items: listedSessions(station.sessions)
        .filter((session) => session.id !== owner)
        .map((session) => ({
          id: session.id,
          label: session.displayName.length > 0 ? session.displayName : session.id,
          word: sessionStateWord(session),
        })),
    }))
    .filter((group) => group.items.length > 0)

export function LinkPicker({
  stations,
  owner,
  current,
  onChoose,
  onClose,
}: {
  readonly stations: readonly TendBoardStation[]
  /** The conversation whose board this is — never a row. */
  readonly owner: string
  /** The session the shape is linked to now, if any — the checked row. */
  readonly current?: string
  readonly onChoose: (sessionId: string) => void
  readonly onClose: () => void
}) {
  const panel = useRef<HTMLDivElement | null>(null)
  const [filter, setFilter] = useState("")
  /* Focus lands in the panel as it mounts: the filter when there is one,
     else the checked row, else the first. */
  const mount = useCallback((root: HTMLDivElement | null) => {
    panel.current = root
    if (root === null) return
    const field = root.querySelector<HTMLElement>("input")
    const chosen = root.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]')
    const first = root.querySelector<HTMLElement>('[role="menuitemradio"]')
    ;(field ?? chosen ?? first)?.focus()
  }, [])
  const step = (from: Element | null, delta: 1 | -1): void => {
    const rows = [...(panel.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])]
    if (rows.length === 0) return
    const index = rows.findIndex((row) => row === from)
    const next = index === -1 ? (delta === 1 ? 0 : rows.length - 1) : (index + delta + rows.length) % rows.length
    rows[next]?.focus()
  }
  const groups = linkChoices(stations, owner)
  const total = groups.reduce((count, group) => count + group.items.length, 0)
  const needle = filter.trim().toLowerCase()
  const shown =
    needle === ""
      ? groups
      : groups
          .map((group) => ({
            ...group,
            items: group.items.filter(
              (item) => item.label.toLowerCase().includes(needle) || group.label.toLowerCase().includes(needle),
            ),
          }))
          .filter((group) => group.items.length > 0)
  return (
    <div
      ref={mount}
      role="menu"
      aria-label="Link a session"
      data-link-picker=""
      className="w-[260px] rounded-menu bg-surface p-1 shadow-pop"
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
          onClose()
          return
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          event.preventDefault()
          step(document.activeElement, event.key === "ArrowDown" ? 1 : -1)
        }
      }}
    >
      {total > FILTER_FROM ? (
        <label className="mb-1 flex h-7 items-center gap-2 rounded-row border border-line px-2 text-ui text-ink">
          <span className="text-faint">
            <Icon name="search" size={13} />
          </span>
          <input
            type="text"
            value={filter}
            aria-label="Filter sessions"
            placeholder="Filter"
            className="min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-ui text-ink outline-none placeholder:text-faint"
            onInput={(event) => setFilter((event.target as HTMLInputElement).value)}
          />
        </label>
      ) : null}
      <div className="max-h-[320px] overflow-y-auto">
        {shown.length === 0 ? <div className="px-[10px] py-2 text-ui text-muted">No sessions</div> : null}
        {shown.map((group) => (
          <div key={group.id} role="group" aria-label={group.label}>
            <div className="px-[10px] pb-[2px] pt-2 text-[11px] font-semibold uppercase tracking-[.05em] text-muted">{group.label}</div>
            {group.items.map((item) => (
              <button
                key={item.id}
                type="button"
                role="menuitemradio"
                aria-checked={item.id === current}
                className={cx(
                  "flex h-7 w-full cursor-pointer items-center gap-2 rounded-row border-0 bg-transparent px-[10px] text-left text-ui text-ink hover:bg-hover",
                  FOCUS_RING,
                )}
                onClick={() => onChoose(item.id)}
              >
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                <span className="font-mono text-fact text-faint">{item.word}</span>
                <span className="w-3 text-accent-text" aria-hidden="true">
                  {item.id === current ? <Icon name="check" size={12} /> : null}
                </span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
