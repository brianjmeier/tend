import { useEffect, useState } from "react"
import type { TendBoardStation, TendClientPort } from "../../../protocol/src/client"
import type { MenuItem } from "../../../kit/src/index"
import type { ContextMenuAction } from "../../../protocol/src/presentation"

/** Optimistic controls belong to the renderer; labels and actions belong to the author. */
export function usePresentationMenu(context: TendBoardStation, dispatch: TendClientPort["dispatchAction"], close: () => void, refuse: (error: unknown) => void): readonly MenuItem[] {
  const actions = context.presentation?.menu ?? []
  const [held, setHeld] = useState<Readonly<Record<string, boolean | string>>>({})
  useEffect(() => { setHeld({}) }, [context.id])
  useEffect(() => {
    setHeld((current) => {
      const next = Object.fromEntries(Object.entries(current).filter(([id, value]) => {
        const action = actions.find((action) => action.id === id)
        return action !== undefined && action.control?.value !== value
      }))
      return Object.keys(next).length === Object.keys(current).length ? current : next
    })
  }, [actions])
  const run = (action: ContextMenuAction, value?: boolean | string) => {
    if (value === undefined) close()
    else setHeld((current) => ({ ...current, [action.id]: value }))
    void dispatch(context.id, action.action, value === undefined ? action.input ?? {} : action.control!.input(value)).catch((error: unknown) => {
      setHeld((current) => {
        const { [action.id]: _removed, ...rest } = current
        return rest
      })
      refuse(error)
    })
  }
  return actions.map((action): MenuItem => {
    const value = held[action.id] ?? action.control?.value
    if (typeof value === "boolean") return { label: action.label, switch: { on: value, onToggle: () => run(action, !value) } }
    if (typeof value === "string") return { label: action.label, choice: { value, options: action.control?.options ?? [], onChoose: (next) => run(action, next) } }
    return { label: action.label, onSelect: () => run(action) }
  })
}
