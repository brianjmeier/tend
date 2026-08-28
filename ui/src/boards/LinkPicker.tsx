/**
 * Linking a shape to a session, from the selection's island (Q24b).
 *
 * The control is the composer's picker in the Board's hand: a press
 * on the island opens a menu of every session on the snapshot — grouped
 * by context, each row the session's name and its state word — except the
 * conversation whose board this is (a board does not link to itself) and
 * anything archived (not on the snapshot to begin with). A choice is one
 * `link` op; the canvas sends it and the snapshot answers.
 *
 * Same menu classes, same keys: the arrows walk the rows, Enter chooses,
 * Escape closes, a click away closes. Past FILTER_FROM rows a filter field
 * leads, as in the model menu.
 */

import { Search } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"

import type { TendBoardContext } from "../client"
import { FloatingMenu } from "../FloatingMenu"
import { sessionStateWord } from "./glance"

/** Past this many rows the menu grows a filter field (the composer's rule). */
export const FILTER_FROM = 12

export type LinkChoice = {
  readonly id: string
  readonly label: string
  readonly word: string
}

export type LinkGroup = {
  readonly label: string
  readonly items: readonly LinkChoice[]
}

/** The rows the picker offers: every session but the owner, by context. */
export const linkChoices = (
  contexts: readonly TendBoardContext[],
  owner: string,
): LinkGroup[] =>
  contexts
    .map((context) => ({
      label: context.title,
      items: context.sessions
        .filter((session) => session.id !== owner)
        .map((session) => ({
          id: session.id,
          label: session.displayName.length > 0 ? session.displayName : session.id,
          word: sessionStateWord(session),
        })),
    }))
    .filter((group) => group.items.length > 0)

export function LinkPicker({
  label,
  contexts,
  owner,
  current,
  onChoose,
  onUnlink,
  className,
}: {
  /** What the press is called: "Link a session" or "Relink". */
  readonly label: string
  readonly contexts: readonly TendBoardContext[]
  /** The conversation whose board this is — never a row. */
  readonly owner: string
  /** The session the shape is linked to now, if any — the checked row. */
  readonly current?: string
  readonly onChoose: (sessionId: string) => void
  /** Offered as the menu's first row when the shape is linked. */
  readonly onUnlink?: () => void
  /** The trigger's classes — the island's word press. */
  readonly className: string
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [filter, setFilter] = useState("")
  const dismiss = (): void => {
    setOpen(false)
    setFilter("")
  }
  const close = (): void => {
    dismiss()
    trigger.current?.focus()
  }
  useEffect(() => {
    if (!open) return
    const away = (event: MouseEvent): void => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (trigger.current?.contains(target) === true) return
      if (target instanceof HTMLElement && target.closest(".chat-menu") !== null) return
      dismiss()
    }
    document.addEventListener("mousedown", away)
    return () => document.removeEventListener("mousedown", away)
  }, [open])
  /* Focus lands in the menu as it mounts: the filter when there is one,
     else the checked row, else the first — a ref callback, since
     FloatingMenu renders nothing until it has measured its anchor. */
  const mountMenu = useCallback((root: HTMLDivElement | null) => {
    menu.current = root
    if (root === null) return
    const field = root.querySelector<HTMLElement>("input")
    const chosen = root.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]')
    const first = root.querySelector<HTMLElement>('[role="menuitemradio"]')
    ;(field ?? chosen ?? first)?.focus()
  }, [])
  const step = (from: Element | null, delta: 1 | -1): void => {
    const rows = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitemradio"]') ?? [])]
    if (rows.length === 0) return
    const index = rows.findIndex((row) => row === from)
    const next = index === -1 ? (delta === 1 ? 0 : rows.length - 1) : (index + delta + rows.length) % rows.length
    rows[next]?.focus()
  }
  const groups = linkChoices(contexts, owner)
  const total = groups.reduce((count, group) => count + group.items.length, 0)
  const filterable = total > FILTER_FROM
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
    <>
      <button
        ref={trigger}
        type="button"
        className={className}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => (open ? dismiss() : setOpen(true))}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            event.preventDefault()
            close()
          }
        }}
      >
        {label}
      </button>
      {open && trigger.current !== null ? (
        <FloatingMenu anchor={trigger.current} className="workspace-tab-picker chat-menu" label={label}>
          <div
            ref={mountMenu}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                event.preventDefault()
                close()
                return
              }
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault()
                step(document.activeElement, event.key === "ArrowDown" ? 1 : -1)
              }
            }}
          >
            {filterable ? (
              <label className="chat-menu__filter">
                <Search size={13} strokeWidth={2} aria-hidden="true" />
                <input
                  type="text"
                  autoFocus
                  value={filter}
                  aria-label="Filter sessions"
                  placeholder="Filter"
                  onChange={(event) => setFilter(event.target.value)}
                />
              </label>
            ) : null}
            <div className="chat-menu__rows">
              {onUnlink === undefined ? null : (
                <div className="chat-menu__row">
                  <button
                    type="button"
                    role="menuitem"
                    className="workspace-tab-picker__item"
                    onClick={() => {
                      onUnlink()
                      close()
                    }}
                  >
                    <span className="workspace-tab-picker__title">Unlink</span>
                  </button>
                </div>
              )}
              {shown.map((group) => (
                <div key={group.label} className="chat-menu__group" role="group" aria-label={group.label}>
                  <div className="chat-menu__heading">{group.label}</div>
                  {group.items.map((item) => (
                    <div key={item.id} className="chat-menu__row">
                      <button
                        type="button"
                        role="menuitemradio"
                        aria-checked={item.id === current}
                        className="workspace-tab-picker__item"
                        onClick={() => {
                          onChoose(item.id)
                          close()
                        }}
                      >
                        <span className="workspace-tab-picker__title">{item.label}</span>
                        <span className="ml-auto pl-3 font-mono text-meta text-muted">{item.word}</span>
                        <span className="chat-menu__mark" aria-hidden="true">
                          {item.id === current ? "✓" : ""}
                        </span>
                      </button>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        </FloatingMenu>
      ) : null}
    </>
  )
}
