/**
 * The requests a station holds, printed as they are (SDK-08): who asked,
 * the kind in the sender's own word, how long ago, where it stands, and the
 * input and the answer as the raw JSON they are. Presentational — the
 * renderer resolves names and ages, reads the list and holds the hand;
 * nothing here decodes a kind.
 *
 * The one verb a row offers is the person's (Brian, 2026-09-24): a pending
 * row's Refuse asks for a one-line reason and hands it, with the row's id,
 * to `onRefuse`. The caller settles the request as the person and reads the
 * list again; a refusal the hand throws stands under the field, the reason
 * kept, so the person can say it another way. Without a hand no row offers
 * anything.
 *
 * Esc follows focus (h3): the reason field holds its own Escape
 * (`data-holds-escape`, which `useDismiss` leaves to it), so a list hung in
 * a popover puts the field away first and closes on the next Escape. When
 * the field goes, focus goes back to the row's Refuse, or to the row itself
 * once it is answered and offers nothing.
 */

import { useEffect, useRef, useState, type KeyboardEvent } from "react"

import { cx } from "./cx"
import { IntakeInput } from "./intake"
import { FOCUS_RING, Press } from "./primitives"
import { useScreen } from "./screen"
import { Refusal, refusalOf } from "./view"

export type RequestListRow = {
  readonly id: string
  /** Who is on the other end, as the renderer names them: "from Backlog",
   *  "to Workers", "from you". */
  readonly party: string
  /** The sender's label, verbatim. */
  readonly kind: string
  /** '14m' · '2h' · '3d', from `ageOf`. */
  readonly age: string
  readonly state: "pending" | "settled" | "refused"
  /** Who answered, as the renderer names them: "you", a session, a
   *  context. Absent while pending, and on Tend's own refusal. */
  readonly answeredBy?: string
  readonly input: unknown
  /** Present once the request is answered. */
  readonly answer?: { readonly result: unknown } | { readonly refusal: string }
}

/** The person's hand on a pending row: refuse it, saying why in one line. */
export type RequestRefuseHand = (id: string, refusal: string) => Promise<void>

const STATE_WORD: Readonly<Record<RequestListRow["state"], string>> = {
  pending: "waiting",
  settled: "settled",
  refused: "refused",
}

export const REFUSE_REASON_LABEL = "Why not, in one line"

/** A ref that files its element under the row's id while it stands. */
const heldIn =
  <E extends HTMLElement>(held: Map<string, E>, id: string) =>
  (element: E | null): void => {
    if (element === null) held.delete(id)
    else held.set(id, element)
  }

/** JSON as it came, two-space indented; anything JSON cannot say reads as
 *  its own name rather than vanishing. */
export const prettyJson = (value: unknown): string => {
  const text = JSON.stringify(value, null, 2)
  return text === undefined ? String(value) : text
}

function Json({ label, value }: { readonly label: string; readonly value: unknown }) {
  return (
    <div className="mt-1">
      <div className="text-eyebrow uppercase text-faint">{label}</div>
      <pre className="m-0 max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-row bg-hover px-2 py-1 type-mono-body text-ink">
        {prettyJson(value)}
      </pre>
    </div>
  )
}

/** The reason field under a row whose Refuse was pressed: one line, sent
 *  by Enter in the field (never mid-composition) or the Refuse press, put
 *  away by Escape or Keep. While the hand runs the press is busy and the
 *  field is held; a refusal from the hand stands under the field and the
 *  reason stays. */
function RefuseIntake({
  id,
  onRefuse,
  onDone,
  onKeep,
}: {
  readonly id: string
  readonly onRefuse: RequestRefuseHand
  readonly onDone: () => void
  readonly onKeep: () => void
}) {
  const [reason, setReason] = useState("")
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | undefined>(undefined)
  const touch = useScreen().touch
  const ready = reason.trim().length > 0 && !busy
  const send = () => {
    if (!ready) return
    setBusy(true)
    setFailure(undefined)
    onRefuse(id, reason.trim()).then(onDone, (error: unknown) => {
      setBusy(false)
      setFailure(refusalOf(error))
    })
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    /* Enter sends from the field alone: on Keep or Refuse it is that
       press's own, and a candidate being composed is the IME's. */
    if (event.key === "Enter" && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing) {
      event.preventDefault()
      send()
    } else if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      onKeep()
    }
  }
  return (
    <div data-request-refuse data-holds-escape className="mt-2 flex min-w-0 flex-col gap-1" onKeyDown={onKeyDown}>
      <label className="flex min-w-0 flex-col gap-1">
        <span className="text-eyebrow uppercase text-faint">{REFUSE_REASON_LABEL}</span>
        <IntakeInput value={reason} autoFocus disabled={busy} placeholder="No machine is free this week." onInput={setReason} />
      </label>
      <div className="flex items-center gap-2">
        <Press kind="danger" size={touch ? "touch" : "sm"} busy={busy} disabled={!ready} onClick={send} title={ready ? undefined : "Say why, in one line."}>
          Refuse
        </Press>
        <Press kind="ghost" size={touch ? "touch" : "sm"} disabled={busy} onClick={onKeep}>
          Keep
        </Press>
      </div>
      <Refusal text={failure} />
    </div>
  )
}

export function RequestList({
  rows,
  emptyReason = "No request stands here.",
  onRefuse,
  className,
}: {
  readonly rows: readonly RequestListRow[]
  /** What the list says when it holds nothing — the caller's reading state
   *  included ("Reading the requests…"). */
  readonly emptyReason?: string
  /** The person's hand: given, every pending row offers Refuse. */
  readonly onRefuse?: RequestRefuseHand
  readonly className?: string
}) {
  /* The one row asking for a reason right now. */
  const [asking, setAsking] = useState<string | null>(null)
  /* Where focus goes once the field has left: the row's Refuse, else the row. */
  const [returning, setReturning] = useState<string | null>(null)
  const presses = useRef(new Map<string, HTMLButtonElement>())
  const sections = useRef(new Map<string, HTMLElement>())
  useEffect(() => {
    if (returning === null) return
    ;(presses.current.get(returning) ?? sections.current.get(returning))?.focus()
    setReturning(null)
  }, [returning])
  const putAway = (id: string) => {
    setAsking(null)
    setReturning(id)
  }
  const touch = useScreen().touch
  return (
    <div data-request-list className={cx("flex min-w-0 flex-col gap-1", className)}>
      {rows.length === 0 ? <p className="m-0 px-[10px] py-2 text-ui text-muted">{emptyReason}</p> : null}
      {rows.map((row) => (
        <section
          key={row.id}
          ref={heldIn(sections.current, row.id)}
          data-request={row.id}
          data-request-state={row.state}
          tabIndex={-1}
          className={cx("min-w-0 rounded-row px-[10px] py-2", FOCUS_RING)}
        >
          <div className="flex min-w-0 items-baseline gap-2">
            <span className="min-w-0 truncate text-ui text-ink">{row.party}</span>
            <span data-request-kind className="flex-none type-mono-fact text-muted">{row.kind}</span>
            <span className="ml-auto flex-none type-mono-fact text-faint">{row.age}</span>
            <span className="flex-none text-meta text-muted">
              {row.answeredBy === undefined ? STATE_WORD[row.state] : `${STATE_WORD[row.state]} by ${row.answeredBy}`}
            </span>
          </div>
          <Json label="Input" value={row.input} />
          {row.answer === undefined ? null : "refusal" in row.answer ? (
            <p className="m-0 mt-1 text-meta text-muted">
              <span className="text-eyebrow uppercase text-faint">Refusal</span> {row.answer.refusal}
            </p>
          ) : (
            <Json label="Result" value={row.answer.result} />
          )}
          {onRefuse === undefined || row.state !== "pending" ? null : asking === row.id ? (
            <RefuseIntake id={row.id} onRefuse={onRefuse} onDone={() => putAway(row.id)} onKeep={() => putAway(row.id)} />
          ) : (
            <div className="mt-2 flex">
              <Press
                ref={heldIn(presses.current, row.id)}
                kind="quiet"
                size={touch ? "touch" : "sm"}
                label={`Refuse ${row.kind} ${row.party}`}
                onClick={() => setAsking(row.id)}
              >
                Refuse
              </Press>
            </div>
          )}
        </section>
      ))}
    </div>
  )
}
