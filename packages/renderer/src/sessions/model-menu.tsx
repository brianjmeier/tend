
import type { Ref } from "react"

import { cx, FOCUS_RING, Icon, LegacyModelSection } from "../../../kit/src/index"
import type { TendStationDefaultsChange } from "../../../protocol/src/client"
import { modelOfValue } from "../../../tend/src/agent-model"
import { shortModel } from "./names"
import type { ModelChoice } from "./use-chat"

export const modelKey = (choice: ModelChoice): string => choice.value

export const stationDefaultChange = (declared: string | undefined, choice: ModelChoice | null): TendStationDefaultsChange => {
  if (choice === null) return { agent: null }
  const model = modelOfValue(choice.value)
  if (declared === undefined) return { agent: { model } }
  return { agent: { program: declared, model } }
}

export const modelProviderLabel = (choice: ModelChoice, programLabel?: string): string => {
  if (!("provider" in choice)) return programLabel ?? choice.value
  const slash = choice.id.lastIndexOf("/")
  return slash < 0 ? choice.provider : `${choice.provider}/${choice.id.slice(0, slash)}`
}

const money = (amount: number): string => `$${String(amount)}`

export const modelCostLabel = (choice: ModelChoice): string | null =>
  choice.cost === undefined ? null : `${money(choice.cost.input)} in · ${money(choice.cost.output)} out / 1M`

const modelDetails = (choice: ModelChoice): string | null => {
  const facts = [
    choice.contextWindow === undefined ? null : `Context ${choice.contextWindow.toLocaleString("en-US")} tokens`,
    choice.maxTokens === undefined ? null : `Output up to ${choice.maxTokens.toLocaleString("en-US")} tokens`,
    choice.reasoning === true ? "Reasoning" : null,
    choice.images === true ? "Images" : null,
  ].filter((fact): fact is string => fact !== null)
  return facts.length === 0 ? null : facts.join(" · ")
}

export const modelMatches = (choice: ModelChoice, query: string): boolean => {
  const terms = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean)
  const route = "provider" in choice ? `${choice.provider}/${choice.id}` : choice.id
  const haystack = `${choice.name} ${choice.value} ${route}`.toLocaleLowerCase()
  return terms.every(term => haystack.includes(term))
}

export const isCurrentModel = (choice: ModelChoice, current: string | null): boolean =>
  choice.value === current || choice.id === current || (current !== null && !current.includes("/") && choice.name === current)

export function ModelRow({
  choice,
  current,
  defaultKey,
  onChoose,
  onDefault,
  programLabel,
  disabled,
  showProvider,
}: {
  readonly choice: ModelChoice
  readonly current: string | null
  readonly defaultKey: string | null
  readonly onChoose: (choice: ModelChoice) => void
  readonly onDefault: ((choice: ModelChoice | null) => void) | undefined
  readonly programLabel: string | undefined
  readonly disabled: boolean
  readonly showProvider: boolean
}) {
  const key = modelKey(choice)
  const chosen = isCurrentModel(choice, current)
  const isDefault = key === defaultKey
  const provider = modelProviderLabel(choice, programLabel)
  const cost = modelCostLabel(choice)
  const details = modelDetails(choice)
  const refused = choice.refusal !== undefined
  const inert = disabled || refused
  return (
    <div className="group flex items-center gap-1">
      <button type="button" role="menuitemradio" aria-checked={chosen} aria-disabled={inert || undefined}
        aria-label={`${shortModel(choice.name)}, ${provider}, ${choice.value}`}
        title={details === null ? choice.value : `${choice.value} · ${details}`}
        {...(details === null ? {} : { "aria-description": details })}
        className={cx("flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-row border-0 bg-transparent px-[10px] py-1 text-left text-ui text-ink hover:bg-hover phone:min-h-11", inert && "cursor-not-allowed opacity-60", FOCUS_RING)}
        onClick={() => { if (!inert) onChoose(choice) }}>
        <span className="w-3 text-accent">{chosen ? <Icon name="check" size={12} /> : null}</span>
        <span className="min-w-0 flex-1">
          <span className="block break-words">{shortModel(choice.name)}</span>
          {showProvider ? <span className="block break-all font-mono text-fact text-faint">{provider}</span> : null}
          {cost === null ? null : <span className="block font-mono text-fact text-faint">{cost}</span>}
          {choice.refusal === undefined ? null : <span className="block text-meta text-muted">{choice.refusal}</span>}
        </span>
      </button>
      {onDefault === undefined ? null : <button type="button" aria-pressed={isDefault} aria-disabled={(inert && !isDefault) || undefined}
        aria-label={isDefault ? `${choice.name} (${provider}) is the station's default` : `Make ${choice.name} (${provider}) the station's default`}
        className={cx("size-6 flex-none cursor-pointer rounded-chip border-0 bg-transparent text-[13px] hover:bg-hover phone:size-11", isDefault ? "text-accent" : "text-faint", FOCUS_RING)}
        onClick={() => { if (disabled) return; if (isDefault) onDefault(null); else if (!refused) onDefault(choice) }}>
        {isDefault ? "★" : "☆"}
      </button>}
    </div>
  )
}

export function ModelMenu({
  ref,
  rows,
  current,
  defaultKey,
  onChoose,
  onDefault,
  label,
  emptyMessage,
  note,
  programLabel,
  disabled = false,
  searching = false,
  unset,
}: {
  readonly ref?: Ref<HTMLDivElement>
  readonly rows: readonly ModelChoice[]
  readonly current: string | null
  readonly defaultKey: string | null
  readonly onChoose: (choice: ModelChoice) => void
  readonly onDefault?: (choice: ModelChoice | null) => void
  readonly label?: string
  readonly emptyMessage?: string
  readonly note?: string
  readonly programLabel?: string
  readonly disabled?: boolean
  readonly searching?: boolean
  readonly unset?: { readonly label: string; readonly onChoose: () => void }
}) {
  const currentRows = rows.filter(choice => choice.legacy !== true)
  const legacyRows = rows.filter(choice => choice.legacy === true)
  const renderRow = (choice: ModelChoice) => (
    <ModelRow key={modelKey(choice)} choice={choice} current={current} defaultKey={defaultKey} onChoose={onChoose} onDefault={onDefault} programLabel={programLabel} disabled={disabled} showProvider />
  )
  return (
    <div ref={ref} role="menu" aria-label={label ?? "Model"} className="max-h-[50vh] w-full max-w-[360px] overflow-y-auto rounded-menu bg-surface p-1 shadow-pop">
      {note === undefined ? null : <p role="status" className="m-0 px-[10px] py-1 text-meta text-muted">{note}</p>}
      {unset === undefined ? null : <UnsetRow label={unset.label} chosen={current === null} onChoose={unset.onChoose} />}
      {rows.length === 0 ? <div className="px-[10px] py-2 text-ui text-muted">{emptyMessage ?? "No models yet"}</div> : null}
      {currentRows.map(renderRow)}
      <LegacyModelSection count={legacyRows.length} searching={searching} initiallyExpanded={legacyRows.some(choice => choice.value === current || choice.id === current || choice.value === defaultKey)}>{legacyRows.map(renderRow)}</LegacyModelSection>
    </div>
  )
}

export function UnsetRow({ label, chosen, onChoose }: { readonly label: string; readonly chosen: boolean; readonly onChoose: () => void }) {
  return (
    <button type="button" role="menuitemradio" aria-checked={chosen}
      className={cx("flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-row border-0 bg-transparent px-[10px] py-1 text-left text-ui text-ink hover:bg-hover phone:min-h-11", FOCUS_RING)}
      onClick={onChoose}>
      <span className="w-3 text-accent">{chosen ? <Icon name="check" size={12} /> : null}</span>
      <span className="min-w-0 flex-1">{label}</span>
    </button>
  )
}

export function LevelSlider({
  ref,
  levels,
  level,
  onLevel,
  className,
  label,
}: {
  readonly ref?: Ref<HTMLDivElement>
  readonly levels: readonly string[]
  readonly level: string | null
  readonly onLevel: (level: string) => void
  readonly className?: string
  readonly label?: string
}) {
  return (
    <div ref={ref} role="dialog" aria-label={label ?? "Thinking level"} className={cx("w-[300px] rounded-menu bg-surface p-3 shadow-pop", className)}>
      <input
        key={level}
        type="range"
        min={0}
        max={Math.max(0, levels.length - 1)}
        step={1}
        defaultValue={Math.max(0, levels.indexOf(level ?? ""))}
        autoFocus
        aria-label="Thinking level"
        aria-valuetext={level ?? ""}
        className="block w-full accent-accent"
        onInput={(event) => {
          const next = levels[Number((event.target as HTMLInputElement).value)]
          if (next !== undefined && next !== level) onLevel(next)
        }}
      />
      <div className="mt-1 flex justify-between font-mono text-fact text-faint" aria-hidden="true">
        {levels.map((each) => (
          <span key={each} className={cx(each === level && "text-ink")}>
            {each}
          </span>
        ))}
      </div>
    </div>
  )
}
