import { useId, useRef, useState, type KeyboardEvent } from "react"

import { PROGRAMS_OWN_CHOICE, type Effort, type KeptModels, type LadderName, type ModelId, type ModelOffer, type Pickable, type Picked, type PickEntry, type ProgramName } from "../../../../packages/protocol/src/index"
import { cx, Icon } from "./icons"
import { ALWAYS_RETURNS_FOCUS, useOverlayFocus } from "./intake"
import { Press } from "./primitives"

export type RouteChoice = { readonly kind: "picked"; readonly picked: Picked } | { readonly kind: "ladder"; readonly ladder: LadderName } | { readonly kind: "garden" }

export type LaddersOffered = "none" | "garden" | "each"

export type Picks = { readonly kind: "reading" } | { readonly kind: "read"; readonly pickable: Pickable } | { readonly kind: "refused"; readonly why: string }

export type PickerOpens = { readonly kind: "route" } | { readonly kind: "effort"; readonly program: ProgramName; readonly model: ModelId; readonly effort: Effort | null }

export const OPENS_ON_ROUTE: PickerOpens = { kind: "route" }

export type RoutePickerProps = {
  readonly title: string
  readonly picks: Picks
  readonly chosen: RouteChoice | null
  readonly ladders: LaddersOffered
  readonly opens: PickerOpens
  readonly onChoose: (choice: RouteChoice) => void
  readonly onSettings: () => void
  readonly onClose: () => void
}

export const MODELS_OWN = "the model's own"

const FOLLOW_GARDEN = "Follow the garden's ladder"

const GARDENS_LADDER = "The garden's ladder"

type Draft = { readonly program: ProgramName | null; readonly model: ModelId | null }

type RowPress = { readonly kind: "program"; readonly program: ProgramName } | { readonly kind: "model"; readonly model: ModelOffer | null } | { readonly kind: "effort"; readonly effort: Effort | null } | { readonly kind: "choose"; readonly choice: RouteChoice }

type Row = { readonly key: string; readonly label: string; readonly sub: string | null; readonly chosen: boolean; readonly press: RowPress }

type Group = { readonly label: string; readonly note: Note | null; readonly rows: readonly Row[] }

type Note = { readonly words: string; readonly tone: "plain" | "failed" }

export const pickedWords = (picked: Picked, entries: readonly PickEntry[]): string => {
  const offer = entries.find((entry) => entry.name === picked.program)?.models?.listed?.models.find((one) => one.id === picked.model) ?? null
  const model = picked.model === null ? PROGRAMS_OWN_CHOICE : (offer?.name ?? picked.model)
  return [picked.program, model, ...(picked.effort === null ? [] : [picked.effort])].join(" · ")
}

export const failedLast = (models: KeptModels): boolean => models.failed !== null && (models.listed === null || models.failed.at >= models.listed.at)

const modelsOf = (entry: PickEntry): readonly ModelOffer[] => entry.models?.listed?.models ?? []

const countWords = (count: number): string => (count === 1 ? "1 model" : `${count} models`)

const programSub = (entry: PickEntry): string => {
  if (entry.models === null) return "not asked yet"
  if (failedLast(entry.models)) return "last ask failed"
  return countWords(modelsOf(entry).length)
}

const programNote = (entry: PickEntry): Note | null => {
  if (entry.models === null) return { words: `${entry.name} has not been asked for its models yet.`, tone: "plain" }
  const failed = entry.models.failed
  return failed !== null && failedLast(entry.models) ? { words: `${entry.name}'s last ask for its models failed: ${failed.why}`, tone: "failed" } : null
}

const pickedOf = (chosen: RouteChoice | null): Picked | null => (chosen !== null && chosen.kind === "picked" ? chosen.picked : null)

const startDraft = (picks: Picks, chosen: RouteChoice | null, opens: PickerOpens): Draft => {
  if (opens.kind === "effort") return { program: opens.program, model: opens.model }
  const on = picks.kind === "read" ? picks.pickable.entries.filter((entry) => entry.on) : []
  const was = pickedOf(chosen)
  if (was !== null && on.some((entry) => entry.name === was.program)) return { program: was.program, model: was.model }
  return { program: on[0]?.name ?? null, model: null }
}

const sameChoice = (one: RouteChoice | null, other: RouteChoice): boolean => JSON.stringify(one) === JSON.stringify(other)

const groupsOf = (pickable: Pickable, draft: Draft, chosen: RouteChoice | null, ladders: LaddersOffered): readonly Group[] => {
  const on = pickable.entries.filter((entry) => entry.on)
  const was = pickedOf(chosen)
  const entry = on.find((one) => one.name === draft.program) ?? null
  const model = entry === null ? null : (modelsOf(entry).find((offer) => offer.id === draft.model) ?? null)
  const programs: Group = {
    label: "Programs",
    note: on.length === 0 ? { words: "No program is on for this machine.", tone: "plain" } : null,
    rows: on.map((one) => ({ key: `program-${one.name}`, label: one.name, sub: programSub(one), chosen: was !== null && was.program === one.name, press: { kind: "program", program: one.name } })),
  }
  const modelRows = (shown: PickEntry): readonly Row[] => [
    { key: "model-own", label: PROGRAMS_OWN_CHOICE, sub: null, chosen: was !== null && was.program === shown.name && was.model === null, press: { kind: "model", model: null } },
    ...modelsOf(shown).map((offer): Row => ({ key: `model-${offer.id}`, label: offer.name, sub: null, chosen: was !== null && was.program === shown.name && was.model === offer.id, press: { kind: "model", model: offer } })),
  ]
  const models: readonly Group[] = entry === null ? [] : [{ label: `Models of ${entry.name}`, note: programNote(entry), rows: modelRows(entry) }]
  const efforts: readonly Group[] =
    model === null || model.efforts.length === 0
      ? []
      : [
          {
            label: `Effort of ${model.name}`,
            note: null,
            rows: [null, ...model.efforts].map((effort): Row => ({
              key: `effort-${effort ?? "own"}`,
              label: effort ?? MODELS_OWN,
              sub: null,
              chosen: was !== null && was.program === draft.program && was.model === model.id && was.effort === effort,
              press: { kind: "effort", effort },
            })),
          },
        ]
  const choose = (key: string, label: string, choice: RouteChoice): Row => ({ key, label, sub: null, chosen: sameChoice(chosen, choice), press: { kind: "choose", choice } })
  const ladderRows: readonly Row[] =
    ladders === "each"
      ? [choose("garden", FOLLOW_GARDEN, { kind: "garden" }), ...pickable.ladders.map((ladder) => choose(`ladder-${ladder}`, ladder, { kind: "ladder", ladder }))]
      : ladders === "garden" && pickable.ladders.length > 0
        ? [choose("garden", GARDENS_LADDER, { kind: "garden" })]
        : []
  const laddersGroup: readonly Group[] = ladderRows.length === 0 ? [] : [{ label: "Ladders", note: null, rows: ladderRows }]
  return [...laddersGroup, programs, ...models, ...efforts]
}

function NoteLine({ note }: { readonly note: Note }) {
  return <p className={cx("m-0 px-3 py-1 text-meta", note.tone === "failed" ? "text-red" : "text-muted")}>{note.words}</p>
}

export function RoutePicker(props: RoutePickerProps) {
  return (
    <div
      className="fixed inset-0 z-[var(--z-dialog)] grid place-items-center bg-scrim"
      onClick={(event) => {
        event.stopPropagation()
        if (event.target === event.currentTarget) props.onClose()
      }}
    >
      <Picker {...props} />
    </div>
  )
}

const startCursor = (opens: PickerOpens): string | null => (opens.kind === "effort" ? `effort-${opens.effort ?? "own"}` : null)

function Picker({ title, picks, chosen, ladders, opens, onChoose, onSettings, onClose }: RoutePickerProps) {
  const [draft, setDraft] = useState<Draft>(() => startDraft(picks, chosen, opens))
  const [cursor, setCursor] = useState<string | null>(() => startCursor(opens))
  const root = useRef<HTMLDivElement | null>(null)
  const trap = useOverlayFocus(root, '[role="listbox"]', ALWAYS_RETURNS_FOCUS)
  const ids = useId()
  const program = picks.kind === "read" && draft.program === null ? startDraft(picks, chosen, opens) : draft
  const groups = picks.kind === "read" ? groupsOf(picks.pickable, program, chosen, ladders) : []
  const rows = groups.flatMap((group) => group.rows)
  const at = Math.max(0, rows.findIndex((row) => row.key === cursor))
  const under = rows[at] ?? null
  const optionId = (row: Row): string => `${ids}-${row.key}`
  const press = (row: Row): void => {
    setCursor(row.key)
    const act = row.press
    if (act.kind === "choose") return onChoose(act.choice)
    if (act.kind === "program") return setDraft({ program: act.program, model: null })
    if (program.program === null) return
    if (act.kind === "effort") return onChoose({ kind: "picked", picked: { program: program.program, model: program.model, effort: act.effort } })
    if (act.model === null || act.model.efforts.length === 0) return onChoose({ kind: "picked", picked: { program: program.program, model: act.model?.id ?? null, effort: null } })
    setDraft({ program: program.program, model: act.model.id })
    setCursor("effort-own")
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      return onClose()
    }
    if (event.key === "Tab") {
      event.stopPropagation()
      return trap(event)
    }
    const moves: Readonly<Record<string, number>> = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }
    const to = moves[event.key]
    if (to !== undefined && rows.length > 0) {
      event.preventDefault()
      event.stopPropagation()
      return setCursor(rows[(to + rows.length) % rows.length]!.key)
    }
    if ((event.key === "Enter" || event.key === " ") && under !== null) {
      event.preventDefault()
      event.stopPropagation()
      press(under)
    }
  }
  return (
    <div ref={root} role="dialog" aria-modal="true" aria-label={title} className="flex max-h-[min(520px,calc(100dvh-140px))] w-[340px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-palette bg-surface shadow-pop" onKeyDown={onKeyDown} data-route-picker="">
      <div className="flex h-9 flex-none items-center gap-2 border-b border-line pl-3 pr-1 text-meta font-semibold text-muted">
        <span className="flex-1 truncate">{title}</span>
        <button type="button" aria-label="Close" title="Close" className="inline-flex size-7 cursor-pointer items-center justify-center rounded-press border-0 bg-transparent text-muted hover:bg-hover" onClick={onClose}>
          <Icon name="x" size={14} />
        </button>
      </div>
      <div role="listbox" tabIndex={0} aria-label={title} aria-activedescendant={under === null ? undefined : optionId(under)} className="min-h-0 flex-1 overflow-y-auto p-[6px] outline-none">
        {picks.kind === "reading" ? <p className="m-0 px-3 py-2 text-meta text-muted">Reading what may be picked…</p> : null}
        {picks.kind === "refused" ? (
          <p role="alert" className="m-0 px-3 py-2 text-meta text-red">
            {picks.why}
          </p>
        ) : null}
        {groups.map((group) => (
          <div key={group.label} role="group" aria-label={group.label}>
            <div aria-hidden="true" className="px-3 pb-1 pt-[6px] text-eyebrow uppercase text-faint">
              {group.label}
            </div>
            {group.note === null ? null : <NoteLine note={group.note} />}
            {group.rows.map((row) => (
              <div
                key={row.key}
                role="option"
                id={optionId(row)}
                aria-selected={row === under}
                data-chosen={row.chosen ? "" : undefined}
                className={cx("flex h-8 cursor-pointer items-center gap-2 rounded-tab px-3", row === under ? "bg-selected" : "bg-transparent hover:bg-hover")}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => press(row)}
              >
                <span className="min-w-0 flex-1 truncate text-ui text-ink">
                  {row.label}
                  {row.sub === null ? null : <span className="text-meta text-faint">{` · ${row.sub}`}</span>}
                </span>
                {row.chosen ? (
                  <span className="text-ink">
                    <Icon name="check" size={13} />
                  </span>
                ) : null}
                {row.press.kind === "program" || (row.press.kind === "model" && row.press.model !== null && row.press.model.efforts.length > 0) ? (
                  <span className="text-faint">
                    <Icon name="chevron_r" size={12} />
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        ))}
        {picks.kind === "read" && picks.pickable.entries.every((entry) => !entry.on) ? (
          <div className="px-3 py-2">
            <Press kind="quiet" icon="settings" onClick={onSettings}>
              Open the garden's settings
            </Press>
          </div>
        ) : null}
      </div>
    </div>
  )
}
