import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react"

import type { Refused, Waits } from "../../../../packages/client/src/index"
import { valueAt, type ItemField, type Json, type McpProxyToolListed } from "../../../../packages/protocol/src/index"
import { chosenIn, executableOffersOf, fieldNotesOf, fieldsApplyingOf, filledPathOf, itemWith, pinsWith, programKindPicksOf, toolPicksOf, trimmedOf, type MachineRead, type ToolsRead } from "../../../../packages/view/src/item-fields"
import type { ProgramsRead } from "../../../../packages/view/src/set-up"
import { thrownWords } from "../../../../packages/world/src/index"
import { LongTextField } from "../kit/long-text"
import { FIELD } from "../kit/field"
import { cx, Icon } from "../kit/icons"
import { PressMenu } from "../kit/menu"
import { UNDERLINE_FOCUS_RING, FOCUS_RING, Press, TYPED } from "../kit/primitives"
import type { Notice } from "../kit/refusal"
import { Switch } from "../kit/switch"
import { kindItems, pickedField, pickItems, PickNotes, type FieldPlace } from "./kind-fields"
import { ProgramMark } from "../kit/program-mark"
import type { Place } from "./declared"
import { Note } from "./note"
import { outcomeOf } from "../outcome"

type Parsed = { readonly kind: "parsed"; readonly value: Json } | { readonly kind: "broken"; readonly why: string }

export const parsed = (text: string): Parsed => {
  try {
    return { kind: "parsed", value: JSON.parse(text) as Json }
  } catch (error) {
    return { kind: "broken", why: `This is not JSON, so nothing was sent: ${thrownWords(error)}` }
  }
}

export type ItemOffers = FieldPlace & {
  readonly programsOn: (machine: string) => Promise<ProgramsRead>
  readonly toolsOf: (server: string) => Promise<ToolsRead>
}

export const fieldPlaceOf = (place: Place): FieldPlace => ({ machines: place.machines, roles: place.roles, timeZone: place.viewer.timeZone, folders: place.folders, hosts: place.hosts })

export const toolsRead = (answer: readonly McpProxyToolListed[] | Refused | Waits): ToolsRead => {
  const outcome = outcomeOf(answer)
  return outcome.kind === "answer" ? { kind: "read", tools: outcome.answer } : { kind: "refused", why: outcome.why }
}

const NO_SERVERS: ToolsRead = { kind: "refused", why: "An MCP server's tools are offered in the settings of the machine it is kept on." }

export const offersOf = (place: Place): ItemOffers => ({
  ...fieldPlaceOf(place),
  programsOn: place.programsOn,
  toolsOf: async (server) => (place.mcpProxy.kind === "here" ? toolsRead(await place.mcpProxy.calls.tools(server)) : NO_SERVERS),
})

const textIn = (value: Json | undefined): string => (typeof value === "string" ? value : "")

const spot = (path: readonly string[]): string => path.join(".")

export const useReadings = <T,>(keys: readonly string[], read: (key: string) => Promise<T>): ReadonlyMap<string, T> => {
  const [held, setHeld] = useState<ReadonlyMap<string, T>>(new Map())
  const reading = useRef(read)
  reading.current = read
  const asked = [...new Set(keys)].filter((key) => key !== "").join("\n")
  useEffect(() => {
    let live = true
    const each = asked === "" ? [] : asked.split("\n")
    each.forEach((key) => {
      void reading.current(key).then((answer) => {
        if (live) setHeld((was) => new Map(was).set(key, answer))
      })
    })
    return () => {
      live = false
    }
  }, [asked])
  return held
}

const machinesAsked = (fields: readonly ItemField[], item: Json): readonly string[] =>
  fields.flatMap((field) => (field.control.kind === "programKind" || field.control.kind === "executable" ? [textIn(valueAt(item, field.control.machine))] : []))

const serversAsked = (fields: readonly ItemField[], item: Json): readonly string[] => fields.flatMap((field) => (field.control.kind === "mcpTools" ? [textIn(valueAt(item, field.control.server))] : []))

type Drawn = { readonly field: ItemField; readonly item: Json; readonly offers: ItemOffers; readonly programs: ReadonlyMap<string, ProgramsRead>; readonly tools: ReadonlyMap<string, ToolsRead>; readonly text: string | null; readonly onText: (text: string) => void; readonly onChoose: (value: Json) => void }

const machineOf = (drawn: Drawn, path: readonly string[]): MachineRead => {
  const machine = textIn(valueAt(drawn.item, path))
  const named = drawn.offers.machines.find((one) => one.value === machine)?.label ?? machine
  return { machine, named, read: machine === "" ? null : (drawn.programs.get(machine) ?? { kind: "reading" }) }
}

function ExecutableField({ drawn, on, kind }: { readonly drawn: Drawn; readonly on: MachineRead; readonly kind: Json }) {
  const value = textIn(valueAt(drawn.item, drawn.field.path))
  const offered = executableOffersOf(on, kind, value)
  const fill = filledPathOf(on, kind, value)
  const asked = `${on.machine}\n${textIn(kind)}`
  const last = useRef({ asked, filled: false })
  useEffect(() => {
    if (last.current.asked !== asked) last.current = { asked, filled: false }
    if (fill === null || last.current.filled) return
    last.current = { asked, filled: true }
    drawn.onChoose(fill)
  })
  return (
    <>
      <input type="text" {...TYPED} aria-label={drawn.field.label} className={cx(FIELD, "flex-1 font-mono text-meta")} value={value} onChange={(event) => drawn.onChoose(event.currentTarget.value)} />
      {offered.offers.map((path) => (
        <Press key={path} kind="quiet" icon="program" onClick={() => drawn.onChoose(path)}>
          {`Use ${path}`}
        </Press>
      ))}
      <PickNotes notes={offered.notes} />
    </>
  )
}

function ToolsField({ drawn, server }: { readonly drawn: Drawn; readonly server: string }) {
  const [filter, setFilter] = useState("")
  const value = valueAt(drawn.item, drawn.field.path) ?? []
  const read: ToolsRead = server === "" ? { kind: "unsaved" } : (drawn.tools.get(server) ?? { kind: "reading" })
  const picks = toolPicksOf(server, read, value, filter)
  const flip = (name: string, on: boolean): void => drawn.onChoose(pinsWith(value, name, on))
  return (
    <div className="flex basis-full flex-col">
      {picks.filters ? (
        <span className={cx("flex h-8 items-center gap-2 border-b border-line px-1 text-muted", UNDERLINE_FOCUS_RING)}>
          <Icon name="search" size={14} />
          <input
            type="search"
            aria-label={`Filter the tools ${server} lists`}
            placeholder={`Filter the tools ${server} lists`}
            autoCorrect="off"
            autoCapitalize="off"
            autoComplete="off"
            spellCheck={false}
            className="min-w-0 flex-1 appearance-none border-0 bg-transparent p-0 font-mono text-ui text-ink outline-none placeholder:font-sans placeholder:text-faint [&::-webkit-search-cancel-button]:appearance-none"
            value={filter}
            onChange={(event) => setFilter(event.currentTarget.value)}
          />
        </span>
      ) : null}
      {picks.rows.length === 0 ? null : (
        <ul aria-label={drawn.field.label} className="m-0 list-none p-0">
          {picks.rows.map((row) => (
            <li key={row.name} data-tool={row.name} className="flex min-h-7 items-center gap-2 text-ui text-ink">
              <Switch label={`Pin ${row.name}`} on={row.chosen} onFlip={(on) => flip(row.name, on)} />
              <span className="font-mono">{row.name}</span>
              <span className="min-w-0 flex-1 break-words text-meta text-muted">{row.description}</span>
            </li>
          ))}
        </ul>
      )}
      <PickNotes notes={picks.notes} />
    </div>
  )
}

const controlOf = (drawn: Drawn): ReactNode => {
  const { field, item, offers } = drawn
  const control = field.control
  const held = valueAt(item, field.path)
  const absent: Json = control.kind === "json" ? null : ""
  const value = held === undefined ? absent : held
  if (control.kind === "programKind") {
    const picks = programKindPicksOf(machineOf(drawn, control.machine), value)
    const chosen = textIn(value)
    return (
      <>
        <PressMenu kind="ghost" label={field.label} menuLabel={field.label} word={picks.word} glyph={<ProgramMark kind={chosen === "" ? null : chosen} size={14} />} width={240} items={kindItems(picks, drawn.onChoose)} />
        <PickNotes notes={picks.notes} />
      </>
    )
  }
  if (control.kind === "executable") return <ExecutableField drawn={drawn} on={machineOf(drawn, control.machine)} kind={valueAt(item, control.program) ?? null} />
  if (control.kind === "mcpTools") return <ToolsField drawn={drawn} server={textIn(valueAt(item, control.server))} />
  if (control.kind === "json")
    return (
      <div className="basis-full">
        <LongTextField label={field.label} text={drawn.text ?? JSON.stringify(value, null, 2)} json={true} onText={drawn.onText} />
      </div>
    )
  return pickedField({ label: field.label, control, value, place: offers, onChoose: drawn.onChoose }) ?? <input type="text" {...TYPED} aria-label={field.label} className={cx(FIELD, "flex-1")} value={textIn(value)} onChange={(event) => drawn.onChoose(event.currentTarget.value)} />
}

const withTexts = (item: Json, fields: readonly ItemField[], texts: ReadonlyMap<string, string>): Parsed => {
  let whole = item
  for (const field of fields) {
    const text = texts.get(spot(field.path))
    const read = text === undefined ? null : parsed(text)
    if (read?.kind === "broken") return { kind: "broken", why: `${field.label}: ${read.why}` }
    if (read?.kind === "parsed") whole = itemWith(whole, field.path, read.value)
  }
  return { kind: "parsed", value: whole }
}

const firstField = (group: HTMLElement): HTMLElement | null =>
  [...group.querySelectorAll<HTMLElement>("[data-field] input, [data-field] textarea, [data-field] button, [data-field] [role=radio], [data-field] [role=switch]")].find((one) => one.tabIndex >= 0 && one.getAttribute("type") !== "hidden") ?? null

const isTyped = (target: EventTarget): boolean => target instanceof HTMLInputElement && target.type === "text"

export type Fixed = { readonly path: readonly string[]; readonly why: string }

export type ItemExtra = { readonly after: readonly string[] | null; readonly drawn: (item: Json, tried: boolean) => ReactNode; readonly refusal: (item: Json) => string | null }

export const NO_EXTRA: ItemExtra = { after: null, drawn: () => null, refusal: () => null }

const extraPlaceOf = (extra: ItemExtra, applying: readonly ItemField[]): string | null => {
  if (extra.after === null) return null
  const after = spot(extra.after)
  return applying.some((field) => spot(field.path) === after) ? after : null
}

export const NOTHING_FIXED: readonly Fixed[] = []

function FixedField({ value, why }: { readonly value: Json | undefined; readonly why: string }) {
  return (
    <>
      <span className="break-words font-mono text-ui text-ink">{typeof value === "string" ? value : JSON.stringify(value ?? null)}</span>
      <span className="basis-full break-words text-meta text-muted">{why}</span>
    </>
  )
}

export function FieldSaid({ words }: { readonly words: string }) {
  return (
    <span role="status" data-field-said="" className="basis-full break-words text-meta text-red">
      {words}
    </span>
  )
}

export type ItemEntryProps = {
  readonly label: string
  readonly fields: readonly ItemField[]
  readonly fixed: readonly Fixed[]
  readonly start: Json
  readonly extra: ItemExtra
  readonly offers: ItemOffers
  readonly onSave: (item: Json) => Promise<Notice | null>
  readonly onCancel: () => void
}

export function ItemEntry({ label, fields, fixed, start, extra, offers, onSave, onCancel }: ItemEntryProps) {
  const [item, setItem] = useState<Json>(start)
  const [texts, setTexts] = useState<ReadonlyMap<string, string>>(new Map())
  const [notice, setNotice] = useState<Notice | null>(null)
  const [tried, setTried] = useState(false)
  const group = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (group.current !== null) firstField(group.current)?.focus()
  }, [])
  const programs = useReadings(machinesAsked(fields, item), offers.programsOn)
  const tools = useReadings(serversAsked(fields, item), offers.toolsOf)
  const save = async (): Promise<void> => {
    const whole = withTexts(item, fields, texts)
    if (whole.kind === "broken") return setNotice({ words: whole.why, tone: "error" })
    const trimmed = trimmedOf(fields, whole.value)
    setTried(true)
    setNotice(null)
    if (fieldNotesOf(fields, trimmed).size > 0 || extra.refusal(trimmed) !== null) return
    setNotice(await onSave(trimmed))
  }
  const notes = fieldNotesOf(fields, trimmedOf(fields, item))
  const applying = fieldsApplyingOf(fields, item)
  const extraAt = extraPlaceOf(extra, applying)
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.defaultPrevented || event.nativeEvent.isComposing || !event.currentTarget.contains(event.target as Node)) return
    if (event.key === "Escape") {
      event.preventDefault()
      return onCancel()
    }
    if (event.key !== "Enter" || !isTyped(event.target)) return
    event.preventDefault()
    void save()
  }
  return (
    <div ref={group} role="group" aria-label={label} data-list-entry="" className="flex flex-col gap-2 border-b border-line py-2 pl-3" onKeyDown={onKeyDown}>
      {applying.map((field) => {
        const note = notes.get(spot(field.path))
        const held = fixed.find((one) => spot(one.path) === spot(field.path))
        const drawn: Drawn = {
          field,
          item,
          offers,
          programs,
          tools,
          text: texts.get(spot(field.path)) ?? null,
          onText: (text) => {
            setNotice(null)
            setTexts((was) => new Map(was).set(spot(field.path), text))
          },
          onChoose: (value) => {
            setNotice(null)
            setItem((was) => chosenIn(fields, was, field.path, value))
          },
        }
        return (
          <Fragment key={spot(field.path)}>
            <div data-field={spot(field.path)} className="flex flex-wrap items-center gap-2 text-meta text-muted">
              <span className="w-[88px] break-words">{field.label}</span>
              {held === undefined ? controlOf(drawn) : <FixedField value={valueAt(item, field.path)} why={held.why} />}
              {note !== undefined && (tried || note.kind === "wrong") ? <FieldSaid words={note.words} /> : null}
            </div>
            {spot(field.path) === extraAt ? extra.drawn(item, tried) : null}
          </Fragment>
        )
      })}
      {extraAt === null ? extra.drawn(item, tried) : null}
      <Note notice={notice} />
      <div className="flex items-center gap-2">
        <Press kind="primary" icon="check" onClick={() => void save()}>
          Save
        </Press>
        <Press kind="ghost" icon="x" onClick={onCancel}>
          Cancel
        </Press>
      </div>
    </div>
  )
}
