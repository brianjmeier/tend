// memory.ts — what only Tend knows about a subject the source cannot tell, and how it changes. Imports nothing.

/** The source's revision the work was done at: a pull request's head, a ticket's last edit. */
export type Stamp = string
export type Key = string | number

export type Session = { id: string; running: boolean; checkout: string; startedAt: number; lastActiveAt: number }

/** How far a lane may go on its own: never start · start, and always ask before posting or pushing · start and finish alone. */
export type Mode = "off" | "ask" | "auto"

export type Memory<D, L extends string = string> = {
  session: Session | null
  question: string | null
  instruction: string | null
  draft: D | null
  /** The stamp a worker of ours handled — the one stamp only Tend knows — and the lane that did: two lanes may work one subject in turn, and neither is done by the other's work. */
  handledAt: Stamp | null
  handledBy: L | null
  /** The stamp a worker last failed or quit at, and the stamp it was already woken once at: a second failure there gives up. */
  failedAt: Stamp | null
  retriedAt: Stamp | null
  mutedAt: Stamp | "*" | null
  pending: L | null
  actionError: string | null
  pressed: boolean
  /** The lane's mode at tick time; persisted as off. */
  mode: Mode
}

export const emptyMemory = <D, L extends string = string>(): Memory<D, L> =>
  ({ session: null, question: null, instruction: null, draft: null, handledAt: null, handledBy: null, failedAt: null, retriedAt: null, mutedAt: null, pending: null, actionError: null, pressed: false, mode: "off" })

export type Remembered<D, L extends string = string> = { memory: Memory<D, L> }

export type Outcome<D, L extends string = string> =
  | { kind: "started"; session: Session; stamp: Stamp }
  | { kind: "handled"; session: Session; stamp: Stamp; by: L | null }
  | { kind: "drafted"; session: Session; draft: D }
  | { kind: "question"; session: Session; question: string }
  | { kind: "failed"; session: Session | null; stamp: Stamp }
  | { kind: "retired"; session: null }
  /** The lane acted on the world and there is nothing to remember. */
  | { kind: "acted" }

// A press stands until the lane's expected outcome; a failure keeps it for one wake at that stamp, then lets go.
export const remember = <D, L extends string>(memory: Memory<D, L>, outcome: Outcome<D, L>): Memory<D, L> => {
  if (outcome.kind === "acted") return { ...memory, mode: "off" }
  const settled: Memory<D, L> = { ...memory, mode: "off", pending: null, actionError: null, pressed: false, session: outcome.session, draft: null, question: null, instruction: null, failedAt: null, retriedAt: null }
  switch (outcome.kind) {
    case "started":  return { ...memory, mode: "off", pending: null, actionError: null, session: outcome.session, retriedAt: memory.failedAt === outcome.stamp ? outcome.stamp : memory.retriedAt }
    case "failed":   return { ...settled, pressed: memory.pressed && memory.retriedAt !== outcome.stamp, failedAt: outcome.stamp, retriedAt: memory.retriedAt, draft: memory.draft, instruction: memory.instruction }
    case "question": return { ...settled, question: outcome.question, instruction: memory.instruction }
    case "drafted":  return { ...settled, draft: outcome.draft }
    case "handled":  return { ...settled, handledAt: outcome.stamp, handledBy: outcome.by }
    case "retired":  return settled
  }
}

// A start the daemon refused is a failure at this stamp with no session to show for it: the second refusal there gives up.
export const refused = <D, L extends string>(memory: Memory<D, L>, stamp: Stamp, actionError: string): Memory<D, L> =>
  ({ ...memory, pending: null, actionError, failedAt: stamp, retriedAt: memory.failedAt === stamp ? stamp : memory.retriedAt })

export const presses = {
  press:    <D, L extends string>(m: Memory<D, L>, words: string | null): Memory<D, L> => ({ ...m, pressed: true, instruction: words ?? m.instruction, question: null }),
  answer:   <D, L extends string>(m: Memory<D, L>, text: string): Memory<D, L> => ({ ...m, pressed: true, instruction: text, question: null }),
  mute:     <D, L extends string>(m: Memory<D, L>, at: Stamp | "*"): Memory<D, L> => ({ ...m, mutedAt: at }),
  unmute:   <D, L extends string>(m: Memory<D, L>): Memory<D, L> => ({ ...m, mutedAt: null }),
  discard:  <D, L extends string>(m: Memory<D, L>): Memory<D, L> => ({ ...m, draft: null }),
  postDone: <D, L extends string>(m: Memory<D, L>, stamp: Stamp, by: L | null = null): Memory<D, L> => ({ ...m, draft: null, handledAt: stamp, handledBy: by }),
  stopped:  <D, L extends string>(m: Memory<D, L>): Memory<D, L> => ({ ...m, pressed: false, pending: null, actionError: null, session: null }),
  adopt:    <D, L extends string>(m: Memory<D, L>, session: Session): Memory<D, L> => ({ ...m, pressed: true, session }),
}

export const isRunning = (session: Session | null) => session?.running === true
export const hasGivenUp = <D>(memory: Memory<D>, stamp: Stamp) => memory.failedAt === stamp && memory.retriedAt === stamp
export const isMutedAt = <D>(memory: Memory<D>, stamp: Stamp) => memory.mutedAt === "*" || memory.mutedAt === stamp
// A handler no memory names is every lane's: files from before lanes were named stay handled.
export const isHandledBy = <D, L extends string>(memory: Memory<D, L>, stamp: Stamp, lane: L) =>
  memory.handledAt === stamp && (memory.handledBy === null || memory.handledBy === lane)

export const STALL_MS = 20 * 60_000
export const CEILING_MS = 120 * 60_000
export const isStalled = (session: Session, now: number) =>
  session.running && (now - session.lastActiveAt > STALL_MS || now - session.startedAt > CEILING_MS)

/* ——— the persisted state: one file, versioned ——— */

export type Switches<W extends string> = Record<W, Mode>
export type PersistedState<D, W extends string> = { version: number; switches: Switches<W>; memories: Record<string, Memory<D>> }

export const encodeState = <D, W extends string>(version: number, memories: Map<Key, Memory<D>>, switches: Switches<W>): string =>
  JSON.stringify({ version, switches, memories: Object.fromEntries(memories) } satisfies PersistedState<D, W>, null, 2)

const modeOf = (value: unknown): Mode => {
  if (value === true) return "ask"
  if (value === "ask" || value === "auto") return value
  return "off"
}

// An older file's switches are read as modes (a `true` from before modes is `ask`); a newer file is refused rather than misread.
export const decodeState = <D, W extends string, K extends Key>(text: string, spec: { name: string; version: number; keyOf: (key: string) => K; switches: readonly W[] }): { memories: Map<K, Memory<D>>; switches: Switches<W> } => {
  const raw = JSON.parse(text) as PersistedState<D, W>
  if (raw.version > spec.version) throw new Error(`${spec.name} is version ${raw.version}; this build reads ${spec.version}`)
  return {
    memories: new Map(Object.entries(raw.memories).map(([key, memory]) => [spec.keyOf(key), { ...emptyMemory<D>(), ...memory }])),
    switches: Object.fromEntries(spec.switches.map((name) => [name, modeOf(raw.switches?.[name])])) as Switches<W>,
  }
}
