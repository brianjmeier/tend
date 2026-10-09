
import { useCallback, useRef, useState } from "react"

import type { BoardRecord, BoardTarget } from "../../../boards/src/board-geometry"
import type { TendBoardStation } from "../../../protocol/src/client"
import { sameHolder, type PlaceHolder } from "./board-places"
import { cx, FOCUS_RING, Icon } from "../../../kit/src/index"
import { sessionStateWord } from "./glance"
import { listedSessions } from "../../../protocol/src/listed-sessions"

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

export type BoardChoice = { readonly key: string; readonly label: string; readonly to: BoardTarget }

export type BoardGroup = { readonly id: string; readonly label: string; readonly items: readonly BoardChoice[] }

export type BoardsHere = {
  readonly holder: PlaceHolder
  readonly name: string
  readonly boards: Readonly<Record<string, BoardRecord>>
  readonly board: string | undefined
}

const keyOfHolder = (holder: PlaceHolder): string => ("session" in holder ? `session:${holder.session}` : `station:${holder.station}`)

const groupOf = (holder: PlaceHolder, label: string, boards: Readonly<Record<string, BoardRecord>>, leaving: string | undefined): BoardGroup => ({
  id: keyOfHolder(holder),
  label,
  items: Object.entries(boards)
    .filter(([id]) => id !== leaving)
    .map(([id, held]) => ({ key: `${keyOfHolder(holder)}/${id}`, label: held.name ?? id, to: { ...holder, board: id } as BoardTarget })),
})

export const boardChoices = (stations: readonly TendBoardStation[], here: BoardsHere): BoardGroup[] => {
  const own = groupOf(here.holder, here.name, here.boards, here.board)
  const others = stations.flatMap((station) => [
    ...listedSessions(station.sessions)
      .filter((session) => session.conversation?.boards !== undefined && !sameHolder({ session: session.id }, here.holder))
      .map((session) => groupOf({ session: session.id }, session.displayName.length > 0 ? session.displayName : session.id, session.conversation!.boards!, undefined)),
    ...(station.boards === undefined || sameHolder({ station: station.id }, here.holder) ? [] : [groupOf({ station: station.id }, station.title, station.boards, undefined)]),
  ])
  return [own, ...others].filter((group) => group.items.length > 0)
}

const sameTarget = (a: BoardTarget, b: BoardTarget | null): boolean =>
  b !== null && a.session === b.session && a.station === b.station && a.board === b.board

export function LinkPicker({
  stations,
  owner,
  current,
  boards,
  onChoose,
  onClose,
}: {
  readonly stations: readonly TendBoardStation[]
  readonly owner: string
  readonly current?: string
  readonly boards: {
    readonly here: BoardsHere
    readonly current: BoardTarget | null
    readonly onChoose: (to: BoardTarget) => void
  }
  readonly onChoose: (sessionId: string) => void
  readonly onClose: () => void
}) {
  const panel = useRef<HTMLDivElement | null>(null)
  const [filter, setFilter] = useState("")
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
  const boardGroups = boardChoices(stations, boards.here)
  const total = [...groups, ...boardGroups].reduce((count, group) => count + group.items.length, 0)
  const needle = filter.trim().toLowerCase()
  const boardsShown =
    needle === ""
      ? boardGroups
      : boardGroups
          .map((group) => ({
            ...group,
            items: group.items.filter((item) => item.label.toLowerCase().includes(needle) || group.label.toLowerCase().includes(needle)),
          }))
          .filter((group) => group.items.length > 0)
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
      aria-label="Link a session or a board"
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
            aria-label="Filter sessions and boards"
            placeholder="Filter"
            className="min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-ui text-ink outline-none placeholder:text-faint"
            onInput={(event) => setFilter((event.target as HTMLInputElement).value)}
          />
        </label>
      ) : null}
      <div className="max-h-[320px] overflow-y-auto">
        {shown.length === 0 && boardsShown.length === 0 ? <div className="px-[10px] py-2 text-ui text-muted">No sessions or boards</div> : null}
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
        {boardsShown.length === 0 ? null : (
          <div role="group" aria-label="Boards" data-link-boards="" className="mt-1 border-t border-line pt-1">
            <div className="flex items-center gap-[6px] px-[10px] pb-[2px] pt-2 text-[11px] font-semibold uppercase tracking-[.05em] text-muted">
              <Icon name="shapes" size={12} />
              Boards
            </div>
            {boardsShown.map((group) => (
              <div key={group.id} role="group" aria-label={group.label}>
                <div className="px-[10px] pb-[2px] pt-[6px] text-meta text-muted">{group.label}</div>
                {group.items.map((item) => {
                  const checked = sameTarget(item.to, boards.current)
                  return (
                    <button
                      key={item.key}
                      type="button"
                      role="menuitemradio"
                      aria-checked={checked}
                      className={cx(
                        "flex h-7 w-full cursor-pointer items-center gap-2 rounded-row border-0 bg-transparent px-[10px] text-left text-ui text-ink hover:bg-hover",
                        FOCUS_RING,
                      )}
                      onClick={() => boards.onChoose(item.to)}
                    >
                      <span className="text-faint" aria-hidden="true">
                        <Icon name="arrow_ur" size={12} />
                      </span>
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      <span className="w-3 text-accent-text" aria-hidden="true">
                        {checked ? <Icon name="check" size={12} /> : null}
                      </span>
                    </button>
                  )
                })}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
