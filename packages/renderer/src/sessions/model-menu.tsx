/**
 * The model menu and the thinking slider (h3 composer; h5 station ⋯
 * 'Default model' reuses both): rows = recents first, the upstream route and
 * input/output rates under each name, ★ per row sets the station's default; the slider stands over
 * its level words. Presentational; the callers own what a choice does.
 */

import type { Ref } from "react"

import { cx, FOCUS_RING, Icon, LegacyModelSection } from "../../../kit/src/index"
import type { TendStationDefaultsChange } from "../../../protocol/src/client"
import { modelOfValue } from "../../../tend/src/agent-model"
import { shortModel } from "./names"
import type { ModelChoice } from "./use-chat"

export const modelKey = (choice: ModelChoice): string => choice.value

/** What the ★ writes: the station's one stored agent override — this model
 *  on the station's declared agent — or, for null, no override at all. */
export const stationDefaultChange = (declared: string | undefined, choice: ModelChoice | null): TendStationDefaultsChange => {
  if (choice === null) return { agent: null }
  const model = modelOfValue(choice.value)
  if (declared === undefined) return { agent: { model } }
  return { agent: { program: declared, model } }
}

/** Keep upstream routes for same-name models; a bare alias wears its program's name. */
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
}: {
  readonly ref?: Ref<HTMLDivElement>
  readonly rows: readonly ModelChoice[]
  /** The model the conversation is on (none on a station page). */
  readonly current: string | null
  /** The station's default, as `provider/id`. */
  readonly defaultKey: string | null
  readonly onChoose: (choice: ModelChoice) => void
  /** null clears the station's default. Omit when these rows cannot set it. */
  readonly onDefault?: (choice: ModelChoice | null) => void
  /** The menu's name: the program's own label for its model setting, as
   *  given ("Model (next turn)" where a change applies from the next turn
   *  on — A21); "Model" without. */
  readonly label?: string
  readonly emptyMessage?: string
  readonly note?: string
  /** Printed beneath a bare program-specific model ID. */
  readonly programLabel?: string
  /** An authored catalog may be old enough that the program would refuse
   *  these routes; keep them visible for inspection without offering a pick. */
  readonly disabled?: boolean
  readonly searching?: boolean
}) {
  const currentRows = rows.filter(choice => choice.legacy !== true)
  const legacyRows = rows.filter(choice => choice.legacy === true)
  const renderRow = (choice: ModelChoice) => {
    const key = modelKey(choice)
    const chosen = choice.value === current || choice.id === current || (current !== null && !current.includes("/") && choice.name === current)
    const isDefault = key === defaultKey
    const provider = modelProviderLabel(choice, programLabel)
    const cost = modelCostLabel(choice)
    const details = modelDetails(choice)
    return (
      <div key={key} className="group flex items-center gap-1">
        <button type="button" role="menuitemradio" aria-checked={chosen} aria-disabled={disabled || undefined}
          aria-label={`${shortModel(choice.name)}, ${provider}, ${choice.value}`}
          title={details === null ? choice.value : `${choice.value} · ${details}`}
          {...(details === null ? {} : { "aria-description": details })}
          className={cx("flex min-h-10 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-row border-0 bg-transparent px-[10px] py-1 text-left text-ui text-ink hover:bg-hover phone:min-h-11", disabled && "cursor-not-allowed opacity-60", FOCUS_RING)}
          onClick={() => { if (!disabled) onChoose(choice) }}>
          <span className="w-3 text-accent">{chosen ? <Icon name="check" size={12} /> : null}</span>
          <span className="min-w-0 flex-1">
            <span className="block break-words">{shortModel(choice.name)}</span>
            <span className="block break-all font-mono text-fact text-faint">{provider}</span>
            {cost === null ? null : <span className="block font-mono text-fact text-faint">{cost}</span>}
          </span>
        </button>
        {onDefault === undefined ? null : <button type="button" aria-pressed={isDefault} aria-disabled={disabled || undefined}
          aria-label={isDefault ? `${choice.name} (${provider}) is the station's default` : `Make ${choice.name} (${provider}) the station's default`}
          className={cx("size-6 flex-none cursor-pointer rounded-chip border-0 bg-transparent text-[13px] hover:bg-hover phone:size-11", isDefault ? "text-accent" : "text-faint", FOCUS_RING)}
          onClick={() => { if (!disabled) onDefault(isDefault ? null : choice) }}>
          {isDefault ? "★" : "☆"}
        </button>}
      </div>
    )
  }
  return (
    <div ref={ref} role="menu" aria-label={label ?? "Model"} className="max-h-[50vh] w-full max-w-[360px] overflow-y-auto rounded-menu bg-surface p-1 shadow-pop">
      {note === undefined ? null : <p role="status" className="m-0 px-[10px] py-1 text-meta text-muted">{note}</p>}
      {rows.length === 0 ? <div className="px-[10px] py-2 text-ui text-muted">{emptyMessage ?? "No models yet"}</div> : null}
      {currentRows.map(renderRow)}
      <LegacyModelSection count={legacyRows.length} searching={searching} initiallyExpanded={legacyRows.some(choice => choice.value === current || choice.id === current || choice.value === defaultKey)}>{legacyRows.map(renderRow)}</LegacyModelSection>
    </div>
  )
}

/** The thinking level, as the drawing's slider over its words. */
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
  /** The popover's name: the program's own label for its effort setting,
   *  as given ("Reasoning (next turn)" — A21); "Thinking level" without. */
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
