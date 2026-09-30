import { useEffect, useState } from "react"
import type { TendBoardStation, TendClientPort } from "../../../protocol/src/client"
import type { MenuItem } from "../../../kit/src/index"
import { isMenuOpening, type ContextMenuAction, type ContextMenuEntry } from "../../../protocol/src/presentation"

/** Runs of entries sharing one author's group key, in the author's order. */
export const groupsOf = <T>(entries: readonly ContextMenuEntry[], itemOf: (entry: ContextMenuEntry) => T): T[][] => {
  const groups: T[][] = []
  entries.forEach((entry, index) => {
    if (index === 0 || entry.group !== entries[index - 1]!.group) groups.push([])
    groups[groups.length - 1]!.push(itemOf(entry))
  })
  return groups
}

/** Optimistic controls belong to the renderer; labels and actions belong to the author.
 *  An entry that `opens` is handed to the station's own view by its opaque key. */
export function usePresentationMenu(
  station: TendBoardStation,
  dispatch: TendClientPort["dispatchAction"],
  close: () => void,
  refuse: (error: unknown) => void,
  open: (key: string) => void,
): readonly (readonly MenuItem[])[] {
  const entries = station.presentation?.menu ?? []
  const [held, setHeld] = useState<Readonly<Record<string, boolean | string>>>({})
  useEffect(() => { setHeld({}) }, [station.id])
  useEffect(() => {
    setHeld((current) => {
      const next = Object.fromEntries(Object.entries(current).filter(([id, value]) => {
        const entry = entries.find((entry) => entry.id === id)
        return entry !== undefined && !isMenuOpening(entry) && entry.control?.value !== value
      }))
      return Object.keys(next).length === Object.keys(current).length ? current : next
    })
  }, [entries])
  const run = (action: ContextMenuAction, value?: boolean | string) => {
    if (value === undefined) close()
    else setHeld((current) => ({ ...current, [action.id]: value }))
    void dispatch(station.id, action.action, value === undefined ? action.input ?? {} : action.control!.input(value)).catch((error: unknown) => {
      setHeld((current) => {
        const { [action.id]: _removed, ...rest } = current
        return rest
      })
      refuse(error)
    })
  }
  const liveItemOf = (entry: ContextMenuEntry): MenuItem => {
    if (isMenuOpening(entry)) return { label: entry.label, onSelect: () => { close(); open(entry.opens) } }
    const value = held[entry.id] ?? entry.control?.value
    if (typeof value === "boolean") return { label: entry.label, switch: { on: value, onToggle: () => run(entry, !value) } }
    if (typeof value === "string") return { label: entry.label, choice: { value, options: entry.control?.options ?? [], onChoose: (next) => run(entry, next) } }
    return { label: entry.label, onSelect: () => run(entry) }
  }
  const itemOf = (entry: ContextMenuEntry): MenuItem =>
    entry.disabled === undefined ? liveItemOf(entry) : { ...liveItemOf(entry), disabled: true, title: entry.disabled.reason }
  return groupsOf(entries, itemOf)
}
