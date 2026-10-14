
import { useEffect, useState, useSyncExternalStore } from "react"

import type { KitTimers } from "./clock"
import { isTransientFailure } from "../../protocol/src/connection-state"
import type { Stand } from "./time-left"

export const REFUSED_SILENTLY = "Tend refused, and did not say why."

export const refusalOf = (failure: unknown, fallback: string = REFUSED_SILENTLY): string =>
  failure instanceof Error && failure.message.length > 0 ? failure.message : fallback

/** How a press shows before the daemon answers, and when the snapshot has
 *  caught up with it. `subject` is the row it is about, by the view's own
 *  key; null for a press about no row — a refresh, a switch — which is
 *  busy until answered and projects nothing. */
export type Projection<Row> = {
  readonly subject: string | null
  readonly project: (row: Row) => Row
  /** The drawn row shows the outcome, or the row is gone: the projection
   *  is let go. `isAnswered`: the daemon took the press. */
  readonly isSettled: (row: Row | undefined, isAnswered: boolean) => boolean
}

/** A press about no row: busy until the daemon answers it. */
export const untilAnswered = <Row,>(): Projection<Row> => ({
  subject: null,
  project: (row) => row,
  isSettled: (_row, isAnswered) => isAnswered,
})

export type IntentOutcome =
  | { readonly kind: "answered"; readonly answer: object }
  | { readonly kind: "refused"; readonly reason: string }

export type IntentState = { readonly busy: boolean; readonly failure: string | null; readonly holding: Stand | null }

type Standing<Row> = { readonly control: string; readonly projection: Projection<Row>; readonly isAnswered: boolean }

type Held<Row> = { readonly entry: Standing<Row>; readonly stand: Stand; readonly stop: () => void; readonly send: () => Promise<IntentOutcome> }

export const createIntents = <Row>(keyOf: (row: Row) => string) => {
  let standing: readonly Standing<Row>[] = []
  let failures: ReadonlyMap<string, string> = new Map()
  const held = new Map<string, Held<Row>>()
  let rows: readonly Row[] = []
  let version = 0
  const listeners = new Set<() => void>()
  const publish = () => {
    version += 1
    for (const listener of listeners) listener()
  }
  const rowOf = (subject: string | null): Row | undefined =>
    subject === null ? undefined : rows.find((row) => keyOf(row) === subject)
  const settle = (): boolean => {
    const kept = standing.filter((entry) => !entry.projection.isSettled(rowOf(entry.projection.subject), entry.isAnswered))
    const settled = standing.filter((entry) => !kept.includes(entry))
    standing = kept
    for (const entry of settled) {
      if (held.get(entry.control)?.entry === entry) send(entry.control)
    }
    return settled.length > 0
  }
  const replace = (from: Standing<Row>, to: Standing<Row> | null) => {
    standing = standing.flatMap((entry) => (entry !== from ? [entry] : to === null ? [] : [to]))
  }
  const withoutFailure = (control: string): ReadonlyMap<string, string> => {
    const next = new Map(failures)
    next.delete(control)
    return next
  }
  const stand = (control: string, projection: Projection<Row>): Standing<Row> => {
    const entry: Standing<Row> = { control, projection, isAnswered: false }
    standing = [...standing.filter((other) => other.control !== control), entry]
    failures = withoutFailure(control)
    return entry
  }
  const dispatchFor = async (entry: Standing<Row>, action: string, input: object, dispatch: (action: string, input: object) => Promise<object>): Promise<IntentOutcome> => {
    try {
      const reply = await dispatch(action, input)
      replace(entry, { ...entry, isAnswered: true })
      settle()
      publish()
      return { kind: "answered", answer: reply }
    } catch (failure) {
      const reason = refusalOf(failure)
      if (!standing.includes(entry)) return { kind: "refused", reason }
      replace(entry, null)
      if (!isTransientFailure(failure)) failures = new Map(failures).set(entry.control, reason)
      publish()
      return { kind: "refused", reason }
    }
  }
  const release = (control: string): Held<Row> | undefined => {
    const hold = held.get(control)
    if (hold === undefined) return undefined
    hold.stop()
    held.delete(control)
    return hold
  }
  const send = (control: string) => {
    const hold = release(control)
    if (hold === undefined) return
    publish()
    void hold.send()
  }
  return {
    version: () => version,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) rows = []
      }
    },
    observe: (next: readonly Row[]) => {
      rows = next
      if (settle()) publish()
    },
    project: (next: readonly Row[]): Row[] =>
      next.map((row) => standing.filter((entry) => entry.projection.subject === keyOf(row)).reduce((projected, entry) => entry.projection.project(projected), row)),
    state: (control: string): IntentState => ({
      busy: !held.has(control) && standing.some((entry) => entry.control === control),
      failure: failures.get(control) ?? null,
      holding: held.get(control)?.stand ?? null,
    }),
    run: (control: string, action: string, input: object, projection: Projection<Row>, dispatch: (action: string, input: object) => Promise<object>): Promise<IntentOutcome> => {
      release(control)
      const entry = stand(control, projection)
      publish()
      return dispatchFor(entry, action, input, dispatch)
    },
    hold: (control: string, action: string, input: object, projection: Projection<Row>, dispatch: (action: string, input: object) => Promise<object>, timers: KitTimers, ms: number) => {
      if (held.has(control)) return
      const entry = stand(control, projection)
      const timer = timers.setTimeout(() => send(control), ms)
      held.set(control, { entry, stand: { startedAt: timers.now(), ms }, stop: () => timers.clearTimeout(timer), send: () => dispatchFor(entry, action, input, dispatch) })
      publish()
    },
    undo: (control: string) => {
      const hold = release(control)
      if (hold === undefined) return
      replace(hold.entry, null)
      publish()
    },
    send,
  }
}

export type IntentLedger<Row> = ReturnType<typeof createIntents<Row>>


export type ControlState = {
  readonly busy?: boolean
  readonly failure?: string
  readonly note?: string
  readonly holding?: Stand
}

export type Controls = {
  readonly state: (key: string) => ControlState
  readonly run: (key: string, action: string, input: object, answered?: (answer: object) => string) => void
  readonly hold: (key: string, action: string, input: object, timers: KitTimers, ms: number) => void
  readonly undo: (key: string) => void
  readonly send: (key: string) => void
}

const useLedger = <Row,>(ledger: IntentLedger<Row>, rows: readonly Row[]) => {
  useSyncExternalStore(ledger.subscribe, ledger.version, ledger.version)
  useEffect(() => { ledger.observe(rows) }, [ledger, rows])
}

const controlsOver = <Row,>(
  ledger: IntentLedger<Row>,
  dispatch: (action: string, input: object) => Promise<object>,
  projectionOf: (action: string, input: object) => Projection<Row>,
  notes: ReadonlyMap<string, string>,
  note: (key: string, words: string | null) => void,
): Controls => ({
  state: (key) => {
    const standing = ledger.state(key)
    const words = notes.get(key)
    return {
      ...(standing.busy ? { busy: true } : {}),
      ...(standing.failure === null ? {} : { failure: standing.failure }),
      ...(words === undefined ? {} : { note: words }),
      ...(standing.holding === null ? {} : { holding: standing.holding }),
    }
  },
  run: (key, action, input, answered) => {
    note(key, null)
    void ledger.run(key, action, input, projectionOf(action, input), dispatch).then((outcome) => {
      if (outcome.kind === "answered" && answered !== undefined) note(key, answered(outcome.answer))
    })
  },
  hold: (key, action, input, timers, ms) => {
    note(key, null)
    ledger.hold(key, action, input, projectionOf(action, input), dispatch, timers, ms)
  },
  undo: ledger.undo,
  send: ledger.send,
})

const useNotes = (): [ReadonlyMap<string, string>, (key: string, words: string | null) => void] => {
  const [notes, setNotes] = useState<ReadonlyMap<string, string>>(new Map())
  const note = (key: string, words: string | null) =>
    setNotes((current) => {
      const next = new Map(current)
      if (words === null) next.delete(key)
      else next.set(key, words)
      return next
    })
  return [notes, note]
}

const ledgers = new Map<string, IntentLedger<unknown>>()
const ledgerFor = <Row,>(identity: string, keyOf: (row: Row) => string): IntentLedger<Row> => {
  const known = ledgers.get(identity)
  if (known !== undefined) return known as IntentLedger<Row>
  const made = createIntents(keyOf)
  ledgers.set(identity, made as IntentLedger<unknown>)
  return made
}

export type Intents<Row> = {
  /** The drawn rows with every standing intent projected over them. */
  readonly rows: Row[]
  /** The view's presses: each shows its projection at once; `busy` is paint. */
  readonly controls: Controls
}

export const useIntents = <Row,>({ identity, rows, keyOf, dispatch, projectionOf }: {
  readonly identity: string
  readonly rows: readonly Row[]
  readonly keyOf: (row: Row) => string
  readonly dispatch: (action: string, input: object) => Promise<object>
  readonly projectionOf: (action: string, input: object) => Projection<Row>
}): Intents<Row> => {
  const ledger = ledgerFor(identity, keyOf)
  useLedger(ledger, rows)
  const [notes, note] = useNotes()
  return { rows: ledger.project(rows), controls: controlsOver(ledger, dispatch, projectionOf, notes, note) }
}

const NO_ROWS: readonly never[] = []

/** @deprecated A press that only waits: prefer `useIntents`, which shows
 *  the asked-for row at once. Kept as the thin keyed wrapper — `busy` is
 *  paint until the daemon answers; a view never disables on it. */
export const useControls = (dispatch: (action: string, input: object) => Promise<object>): Controls => {
  const [ledger] = useState(() => createIntents<never>(() => ""))
  useLedger(ledger, NO_ROWS)
  const [notes, note] = useNotes()
  return controlsOver(ledger, dispatch, untilAnswered, notes, note)
}
