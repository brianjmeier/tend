import { useState } from "react"
import type { CommandCenterItem, CommandCenterMode, IconName } from "../../../kit/src/index"
import { CommandPalette } from "./CommandPalette"

/** The same palette renderer, with matching and actions supplied by its owner. */
export function StationCommandCenter({ initial, onClose, onError }: {
  readonly initial: CommandCenterMode
  readonly onClose: () => void
  readonly onError: (error: unknown) => void
}) {
  const [mode, setMode] = useState(initial)
  const [query, setQuery] = useState(initial.query ?? "")
  let sections: readonly { readonly label: string; readonly rows: readonly (CommandCenterItem & { readonly icon: IconName; readonly label: string; readonly sub?: string })[] }[]
  try {
    sections = mode.search(query).map((section) => ({
      label: section.label,
      rows: section.rows.map((item) => ({
        ...item,
        icon: item.icon ?? "search" as const,
        label: item.title,
        sub: item.subtitle,
      })),
    }))
  } catch {
    sections = [{ label: "Search unavailable", rows: [{
      id: "search-unavailable", icon: "search" as const, title: "Search unavailable", label: "Search unavailable",
      disabled: true, onSelect: () => undefined,
    }] }]
  }
  const select = (item: CommandCenterItem) => {
    try {
      const next = item.onSelect()
      if (next === undefined) onClose()
      else {
        setMode(next)
        setQuery(next.query ?? "")
      }
    } catch (error) {
      onError(error)
    }
  }
  return <CommandPalette title={mode.title} placeholder={mode.placeholder} query={query}
    sections={sections} onQuery={setQuery} onRun={select} onClose={onClose} />
}
