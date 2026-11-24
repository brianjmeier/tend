import { createContext, useContext, useEffect, useState } from "react"

import { isRefused, isWaits, type Call, type Called } from "../../../../packages/client/src/index"
import type { InputField, PressGlyph } from "../../../../packages/protocol/src/index"
import { openFieldsOf, sentOf, type GridLine, type OpenFields, type Piece, type PressedOn, type PressShown, type Typed } from "../../../../packages/view/src/index"
import { cx, Icon, type IconName } from "../kit/icons"
import { FOCUS_RING, IconButton, pressClass } from "../kit/primitives"
import { useTimers } from "../kit/timers"
import { DrawnLeaf } from "./drawn"

export const RAN_MS = 2_500

const GLYPH: Readonly<Record<PressGlyph, IconName>> = { trash: "trash", play: "play", on: "check", off: "x" }

const FIELD = cx("h-7 min-w-0 rounded-press border border-line-strong bg-card px-2 font-sans text-ui text-ink outline-none touch:min-h-11", FOCUS_RING)

const RUNS = "m-0 min-w-0 break-all font-mono text-fact text-muted"

type Outcome = { readonly kind: "idle" } | { readonly kind: "pressing" } | { readonly kind: "ran" } | { readonly kind: "waits"; readonly waitsFor: string } | { readonly kind: "refused"; readonly words: string }

export const PressCallContext = createContext<Call | null>(null)

const usePressCall = (): Call => {
  const call = useContext(PressCallContext)
  if (call === null) throw new Error("A press is sent through the call handed in at the app's root.")
  return call
}

const LABELLED = pressClass("quiet").replace("whitespace-nowrap", "whitespace-normal break-words text-left").replace("h-6", "min-h-6 py-[3px]")

const outcomeOf = (called: Called<"boards.press">): Outcome => {
  if (isRefused(called)) return { kind: "refused", words: called.why }
  if (isWaits(called)) return { kind: "refused", words: `It waits until ${called.machine} can be reached, and did not run.` }
  if (called.kind === "refused") return { kind: "refused", words: called.refusal.why }
  if (called.kind === "queued") return { kind: "waits", waitsFor: called.condition.waitsFor }
  return { kind: "ran" }
}

type Fields = { readonly kind: "none" } | { readonly kind: "reading" } | { readonly kind: "read"; readonly fields: OpenFields }

const unreadWords = (tool: string, why: string): string => `The daemon that hosts this board could not say what ${tool}'s fields take, so this press cannot be filled in: ${why}`

const fieldsOf = (press: PressShown, read: Called<"boards.fields">): OpenFields => {
  if (isRefused(read)) return { kind: "unread", words: unreadWords(press.tool, read.why) }
  if (isWaits(read)) return { kind: "unread", words: unreadWords(press.tool, `it waits until ${read.machine} can be reached`) }
  return openFieldsOf(press, read)
}

const useFields = (press: PressShown, on: PressedOn): Fields => {
  const call = usePressCall()
  const asked = press.open.length > 0
  const [fields, setFields] = useState<Fields>(asked ? { kind: "reading" } : { kind: "none" })
  const board = JSON.stringify(on.board)
  const shown = JSON.stringify([press.tool, press.input, press.open])
  useEffect(() => {
    if (!asked) return
    let live = true
    void call("boards.fields", { board: on.board, tool: press.tool }).then((read) => {
      if (live) setFields({ kind: "read", fields: fieldsOf(press, read) })
    })
    return () => {
      live = false
    }
  }, [call, board, shown])
  return fields
}

function Runs({ press }: { readonly press: PressShown }) {
  const [whole, setWhole] = useState(false)
  const runs = press.runs
  if (runs.whole === null) return <p data-runs="" className={RUNS}>{runs.line}</p>
  return (
    <div data-runs="" className="flex min-w-0 flex-col items-start gap-1">
      {whole ? <pre className={cx(RUNS, "whitespace-pre-wrap")}>{runs.whole}</pre> : <p className={RUNS}>{runs.line}</p>}
      <button type="button" className={pressClass("ghost")} onClick={() => setWhole(!whole)}>
        <Icon name={whole ? "up" : "down"} size={14} />
        {whole ? "Show less of the input" : "Show the whole input"}
      </button>
    </div>
  )
}

function OpenInput({ field, typed, onType }: { readonly field: InputField; readonly typed: string | boolean | undefined; readonly onType: (value: string | boolean) => void }) {
  const text = typeof typed === "string" ? typed : ""
  const takes = field.takes
  if (takes.kind === "toggle") return <input type="checkbox" aria-label={field.name} className={cx("size-4 accent-accent touch:size-6", FOCUS_RING)} checked={typed === true} onChange={(event) => onType(event.currentTarget.checked)} />
  if (takes.kind === "choice")
    return (
      <select aria-label={field.name} className={FIELD} value={text} onChange={(event) => onType(event.currentTarget.value)}>
        <option value="">{field.required ? "Pick one" : "None"}</option>
        {takes.of.map((member) => (
          <option key={String(member)} value={String(member)}>
            {String(member)}
          </option>
        ))}
      </select>
    )
  if (takes.kind === "json") return <textarea aria-label={field.name} placeholder={field.says ?? undefined} className={cx(FIELD, "h-auto min-h-14 py-1 font-mono text-meta")} value={text} onChange={(event) => onType(event.currentTarget.value)} />
  return <input type="text" inputMode={takes.kind === "number" ? "decimal" : "text"} aria-label={field.name} placeholder={field.says ?? undefined} className={cx(FIELD, "flex-1")} value={text} onChange={(event) => onType(event.currentTarget.value)} />
}

function OpenInputs({ fields, typed, onType }: { readonly fields: Fields; readonly typed: Typed; readonly onType: (name: string, value: string | boolean) => void }) {
  if (fields.kind === "none") return null
  if (fields.kind === "reading") return <p className="m-0 text-meta text-muted">Reading what its fields take…</p>
  if (fields.fields.kind !== "fields") return <p data-fields-unread="" className="m-0 text-meta text-amber">{fields.fields.words}</p>
  return (
    <div className="flex flex-col gap-2">
      {fields.fields.fields.map((one) =>
        one.kind === "untaken" ? (
          <p key={one.name} className="m-0 text-meta text-amber">{`It leaves ${one.name} open, a field its tool does not take.`}</p>
        ) : (
          <label key={one.field.name} className="flex min-w-0 flex-wrap items-center gap-2 text-ui text-ink">
            <span className="font-mono text-meta">{one.field.name}</span>
            <OpenInput field={one.field} typed={typed[one.field.name]} onType={(value) => onType(one.field.name, value)} />
          </label>
        ),
      )}
    </div>
  )
}

export function PressCard({ press, on }: { readonly press: PressShown; readonly on: PressedOn }) {
  const call = usePressCall()
  const timers = useTimers()
  const fields = useFields(press, on)
  const [typed, setTyped] = useState<Typed>({})
  const [outcome, setOutcome] = useState<Outcome>({ kind: "idle" })
  useEffect(() => {
    if (outcome.kind !== "ran") return
    const timer = timers.setTimeout(() => setOutcome({ kind: "idle" }), RAN_MS)
    return () => timers.clearTimeout(timer)
  }, [outcome, timers])
  const send = async () => {
    const sendable = sentOf(press, fields.kind === "read" ? fields.fields : { kind: "fields", fields: [] }, typed)
    if (sendable.kind === "unready") return setOutcome({ kind: "refused", words: sendable.words })
    setOutcome({ kind: "pressing" })
    setOutcome(outcomeOf(await call("boards.press", { board: on.board, region: on.region, at: press.at, label: press.label, tool: press.tool, input: sendable.input })))
  }
  const ran = outcome.kind === "ran"
  return (
    <div data-press={press.at} className="flex min-w-0 max-w-full flex-col items-start gap-1 self-start rounded-card border border-line bg-surface p-2">
      <div className="flex min-w-0 max-w-full flex-wrap items-center gap-2">
        <button type="button" aria-busy={outcome.kind === "pressing" || undefined} disabled={outcome.kind === "pressing" || fields.kind === "reading"} className={LABELLED} onClick={() => void send()}>
          <Icon name={press.glyph === null ? "send" : GLYPH[press.glyph]} size={14} />
          <bdi>{press.label}</bdi>
        </button>
        <span data-ran="" aria-live="polite" aria-hidden={!ran || undefined} className={cx("inline-flex items-center gap-1 text-meta text-green", ran ? "" : "invisible")}>
          <Icon name="check" size={14} />
          Ran
        </span>
      </div>
      <Runs press={press} />
      <OpenInputs fields={fields} typed={typed} onType={(name, value) => setTyped({ ...typed, [name]: value })} />
      {outcome.kind === "waits" ? <p data-press-waits="" className="m-0 text-meta text-amber">{`It waits for ${outcome.waitsFor}, and has not run yet.`}</p> : null}
      {outcome.kind === "refused" ? (
        <p role="alert" data-press-refused="" className="m-0 text-meta text-red">
          {outcome.words}
        </p>
      ) : null}
    </div>
  )
}

function Line({ line, on, depth }: { readonly line: GridLine; readonly on: PressedOn; readonly depth: number }) {
  const [menu, setMenu] = useState(false)
  return (
    <div data-line={line.header} className="flex min-w-0 flex-col gap-2 border-t border-line py-2">
      <div className="flex min-w-0 items-start gap-2">
        <div data-cells="" className="flex min-w-0 flex-1 flex-wrap items-start gap-x-4 gap-y-1 text-ui">
          <b className="max-w-full font-medium text-ink [overflow-wrap:anywhere]">{line.header}</b>
          {[line.beside, ...line.cells]
            .filter((cell) => cell.length > 0)
            .map((cell, index) => (
              <div key={index} className={FLOW}>
                <Pieces pieces={cell} on={on} depth={depth} />
              </div>
            ))}
        </div>
        {line.menu.length === 0 ? null : <IconButton name="dots" label={menu ? `Hide what else ${line.header} can do` : `What else ${line.header} can do`} size={14} box={24} className="" onClick={() => setMenu(!menu)} />}
      </div>
      {[...(line.press === null ? [] : [line.press]), ...(menu ? line.menu : [])].map((press) => (
        <PressCard key={press.at} press={press} on={on} />
      ))}
    </div>
  )
}

function Grid({ piece, on, depth }: { readonly piece: Extract<Piece, { readonly kind: "grid" }>; readonly on: PressedOn; readonly depth: number }) {
  return (
    <div data-grid="" className="flex min-w-0 flex-col">
      <div className="flex min-w-0 flex-wrap items-start gap-x-4 gap-y-1">
        {piece.heads.map((head, index) => (
          <div key={index} className={FLOW}>
            <span className="text-meta font-semibold text-muted">{head.label}</span>
            <Pieces pieces={head.beside} on={on} depth={depth} />
          </div>
        ))}
      </div>
      {piece.lines.map((line, at) => (
        <Line key={at} line={line} on={on} depth={depth} />
      ))}
    </div>
  )
}

const CARD_GROUNDS = ["bg-surface", "bg-paper-deep"] as const

const FLOW = "flex min-w-0 max-w-full flex-col gap-2"

function Pieces({ pieces, on, depth }: { readonly pieces: readonly Piece[]; readonly on: PressedOn; readonly depth: number }) {
  return (
    <>
      {pieces.map((piece, index) => (
        <PieceShown key={index} piece={piece} on={on} depth={depth} />
      ))}
    </>
  )
}

function PieceShown({ piece, on, depth }: { readonly piece: Piece; readonly on: PressedOn; readonly depth: number }) {
  switch (piece.kind) {
    case "press":
      return <PressCard press={piece.press} on={on} />
    case "grid":
      return <Grid piece={piece} on={on} depth={depth} />
    case "card":
      return (
        <div data-card="" className={cx(FLOW, "rounded-card border border-line p-3", CARD_GROUNDS[depth % CARD_GROUNDS.length])}>
          <Pieces pieces={piece.pieces} on={on} depth={depth + 1} />
        </div>
      )
    case "row":
      return (
        <div data-row="" className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-2">
          {piece.items.map((item, index) => (
            <div key={index} className={FLOW}>
              <Pieces pieces={item} on={on} depth={depth} />
            </div>
          ))}
        </div>
      )
    case "list":
      return (
        <ul className="m-0 list-disc space-y-1 pl-[22px]">
          {piece.items.map((item, index) => (
            <li key={index} className="min-w-0">
              <div className={FLOW}>
                <Pieces pieces={item} on={on} depth={depth} />
              </div>
            </li>
          ))}
        </ul>
      )
    default:
      return <DrawnLeaf leaf={piece} />
  }
}

export function DrawnPieces({ by, pieces, on }: { readonly by: string; readonly pieces: readonly Piece[]; readonly on: PressedOn }) {
  return (
    <div data-drawn={by} className="flex min-h-[160px] flex-col gap-2 text-prose text-ink">
      <Pieces pieces={pieces} on={on} depth={0} />
    </div>
  )
}
