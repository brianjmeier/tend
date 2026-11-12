import { useState } from "react"

import { cx, FOCUS_RING, LegacyModelSection } from "../../../kit/src/index"
import { isCurrentModel, modelKey, modelMatches, modelProviderLabel, ModelRow, UnsetRow } from "./model-menu"
import type { ModelChoice } from "./use-chat"

const lastKnown = new WeakMap<object, Map<string, readonly ModelChoice[]>>()

export const lastKnownModels = (owner: object): Map<string, readonly ModelChoice[]> => {
  const held = lastKnown.get(owner)
  if (held !== undefined) return held
  const made = new Map<string, readonly ModelChoice[]>()
  lastKnown.set(owner, made)
  return made
}

type Group = { readonly label: string; readonly rows: readonly ModelChoice[] }

const groupLabelOf = (choice: ModelChoice): string => ("provider" in choice ? modelProviderLabel(choice) : "")

const emptyWords = (listed: number, matched: number, query: string, refreshing: boolean, emptyMessage: string | undefined): string | null => {
  if (listed === 0 && refreshing) return "Reading the models…"
  if (listed === 0) return emptyMessage ?? "No models listed"
  if (matched === 0 && query.trim() !== "") return `No model matches “${query.trim()}”`
  return null
}

const groupsOf = (rows: readonly ModelChoice[]): readonly Group[] => {
  const groups = new Map<string, ModelChoice[]>()
  for (const row of rows) {
    const label = groupLabelOf(row)
    groups.set(label, [...(groups.get(label) ?? []), row])
  }
  return [...groups].map(([label, grouped]) => ({ label, rows: grouped }))
}

export function ModelPicker({
  rows,
  refreshing,
  current,
  defaultKey,
  onChoose,
  onDefault,
  label,
  emptyMessage,
  note,
  programLabel,
  unset,
}: {
  readonly rows: readonly ModelChoice[]
  readonly refreshing: boolean
  readonly current: string | null
  readonly defaultKey: string | null
  readonly onChoose: (choice: ModelChoice) => void
  readonly onDefault?: (choice: ModelChoice | null) => void
  readonly label: string
  readonly emptyMessage?: string
  readonly note?: string
  readonly programLabel?: string
  readonly unset?: { readonly label: string; readonly onChoose: () => void }
}) {
  const [query, setQuery] = useState("")
  const [showRefused, setShowRefused] = useState(false)
  const searching = query.trim() !== ""
  const held = (choice: ModelChoice) => isCurrentModel(choice, current) || modelKey(choice) === defaultKey
  const refusedCount = rows.filter(choice => choice.refusal !== undefined && !held(choice)).length
  const shown = rows.filter(choice => (showRefused || choice.refusal === undefined || held(choice)) && modelMatches(choice, query))
  const legacyRows = shown.filter(choice => choice.legacy === true)
  const groups = groupsOf(shown.filter(choice => choice.legacy !== true))
  const row = (choice: ModelChoice, showProvider: boolean) => (
    <ModelRow key={modelKey(choice)} choice={choice} current={current} defaultKey={defaultKey} onChoose={onChoose} onDefault={onDefault}
      programLabel={programLabel} disabled={false} showProvider={showProvider} />
  )
  const empty = emptyWords(rows.length, shown.length, query, refreshing, emptyMessage)
  return (
    <div className="flex max-h-[60vh] w-full max-w-[360px] flex-col rounded-menu bg-surface p-1 shadow-pop">
      {rows.length === 0 ? null : (
        <div className="flex items-center gap-2 p-1">
          <input type="search" aria-label="Search models" placeholder="Search models or routes" value={query} autoFocus
            onChange={event => setQuery(event.target.value)}
            className={cx("h-8 min-w-0 flex-1 rounded-row border border-line-strong bg-paper px-2 text-ui text-ink outline-none placeholder:text-faint phone:h-11", FOCUS_RING)} />
          {refusedCount === 0 ? null : (
            <button type="button" aria-pressed={showRefused} onClick={() => setShowRefused(on => !on)}
              className={cx("h-8 flex-none cursor-pointer whitespace-nowrap rounded-row border-0 px-2 text-meta hover:bg-hover phone:h-11", showRefused ? "bg-selected text-ink" : "bg-transparent text-muted", FOCUS_RING)}>
              Show {refusedCount} refused
            </button>
          )}
        </div>
      )}
      {refreshing && !empty ? <p role="status" className="m-0 px-[10px] py-1 text-meta text-faint">Refreshing the list…</p> : null}
      <div role="menu" aria-label={label} className="min-h-0 overflow-y-auto">
        {note === undefined ? null : <p className="m-0 px-[10px] py-1 text-meta text-muted">{note}</p>}
        {unset === undefined ? null : <UnsetRow label={unset.label} chosen={current === null} onChoose={unset.onChoose} />}
        {empty === null ? null : <div className="px-[10px] py-2 text-ui text-muted">{empty}</div>}
        {groups.map(group => group.label === "" ? group.rows.map(choice => row(choice, false)) : (
          <div key={group.label} role="group" aria-label={group.label}>
            <div aria-hidden="true" className="px-[10px] pb-1 pt-2 font-mono text-fact text-faint">{group.label}</div>
            {group.rows.map(choice => row(choice, false))}
          </div>
        ))}
        <LegacyModelSection count={legacyRows.length} searching={searching} initiallyExpanded={legacyRows.some(held)}>
          {legacyRows.map(choice => row(choice, true))}
        </LegacyModelSection>
      </div>
    </div>
  )
}
