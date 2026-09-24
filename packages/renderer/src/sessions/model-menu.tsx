/**
 * The model menu and the thinking slider (h3 composer; h5 context ⋯
 * 'Default model' reuses both): rows = recents first, the provider as a
 * mono suffix, ★ per row sets the context's default; the slider stands over
 * its level words. Presentational; the callers own what a choice does.
 */

import type { Ref } from "react"

import { cx, FOCUS_RING, Icon } from "../../../kit/src/index"
import { shortModel } from "./names"
import type { ModelChoice } from "./use-chat"

export const modelKey = (choice: ModelChoice): string => choice.value

export function ModelMenu({
  ref,
  rows,
  current,
  defaultKey,
  onChoose,
  onDefault,
  label,
}: {
  readonly ref?: Ref<HTMLDivElement>
  readonly rows: readonly ModelChoice[]
  /** The model the conversation is on (none on a context page). */
  readonly current: string | null
  /** The context's default, as `provider/id`. */
  readonly defaultKey: string | null
  readonly onChoose: (choice: ModelChoice) => void
  /** null clears the context's default. */
  readonly onDefault: (choice: ModelChoice | null) => void
  /** The menu's name: the program's own label for its model setting, as
   *  given ("Model (next turn)" where a change applies from the next turn
   *  on — A21); "Model" without. */
  readonly label?: string
}) {
  return (
    <div ref={ref} role="menu" aria-label={label ?? "Model"} className="max-h-[50vh] w-[320px] overflow-y-auto rounded-menu bg-surface p-1 shadow-pop">
      {rows.length === 0 ? <div className="px-[10px] py-2 text-ui text-muted">No models yet</div> : null}
      {rows.map((choice) => {
        const key = modelKey(choice)
        const chosen = choice.name === current || choice.id === current
        const isDefault = key === defaultKey
        return (
          <div key={key} className="group flex items-center gap-1">
            <button
              type="button"
              role="menuitemradio"
              aria-checked={chosen}
              className={cx("flex h-7 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-row border-0 bg-transparent px-[10px] text-left text-ui text-ink hover:bg-hover", FOCUS_RING)}
              onClick={() => onChoose(choice)}
            >
              <span className="w-3 text-accent">{chosen ? <Icon name="check" size={12} /> : null}</span>
              <span className="truncate">{shortModel(choice.name)}</span>
              <span className="ml-auto font-mono text-fact text-faint">{choice.provider}</span>
            </button>
            <button
              type="button"
              aria-pressed={isDefault}
              aria-label={isDefault ? `${choice.name} is the context's default` : `Make ${choice.name} the context's default`}
              className={cx(
                "size-6 flex-none cursor-pointer rounded-chip border-0 bg-transparent text-[13px] hover:bg-hover",
                isDefault ? "text-accent" : "text-faint opacity-0 group-hover:opacity-100 focus-visible:opacity-100",
                FOCUS_RING,
              )}
              onClick={() => onDefault(isDefault ? null : choice)}
            >
              {isDefault ? "★" : "☆"}
            </button>
          </div>
        )
      })}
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
