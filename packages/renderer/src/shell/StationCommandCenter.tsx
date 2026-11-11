import { useState } from "react"
import type { CommandCenterItem, CommandCenterMode, IconName } from "../../../kit/src/index"
import { CommandPalette } from "./CommandPalette"

export type PageCommandEntry = CommandCenterItem & { readonly icon: IconName; readonly label: string; readonly sub?: string; readonly item: CommandCenterItem }

type PageCommandSection = { readonly label: string; readonly rows: readonly PageCommandEntry[] }

const UNAVAILABLE: readonly PageCommandSection[] = (() => {
  const item: CommandCenterItem = { id: "search-unavailable", icon: "search", title: "Search unavailable", disabled: true, onSelect: () => undefined }
  return [{ label: "Search unavailable", rows: [{ ...item, icon: "search", label: "Search unavailable", item }] }]
})()

export const pageCommandSections = (mode: CommandCenterMode, query: string): readonly PageCommandSection[] => {
  try {
    return mode.search(query).map((section) => ({
      label: section.label,
      rows: section.rows.map((item) => ({
        ...item,
        icon: item.icon ?? "search",
        label: item.title,
        ...(item.subtitle === undefined ? {} : { sub: item.subtitle }),
        item,
      })),
    }))
  } catch {
    return UNAVAILABLE
  }
}

export function StationCommandCenter({ initial, onClose, onError }: {
  readonly initial: CommandCenterMode
  readonly onClose: () => void
  readonly onError: (error: unknown) => void
}) {
  const [mode, setMode] = useState(initial)
  const [query, setQuery] = useState(initial.query ?? "")
  const sections = pageCommandSections(mode, query)
  const select = (entry: PageCommandEntry) => {
    try {
      const next = entry.item.onSelect()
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
    sections={sections} onQuery={setQuery} onRun={select} onClose={onClose} onBack={null} />
}
