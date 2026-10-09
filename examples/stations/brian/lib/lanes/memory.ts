
export type Stamp = string
export type Key = string | number

export type FailureError = { category: string; message: string; retryable: boolean; httpStatus?: number }

export type Session = { id: string; running: boolean; checkout: string; startedAt: number; lastActiveAt: number; inputRevision?: number; handle?: string; reported?: boolean; seenLive?: boolean; error?: FailureError; offBoard?: boolean; waitingForAgent?: boolean }

export type Ref = { kind: string; id: string; url?: string }

export type Mode = "off" | "on"

export type Landing<C extends string = string> = { land: boolean; why: string; verdict?: string; heldFor: readonly C[] }
export type Landed<L extends string = string, C extends string = string> = Landing<C> & { by: L; stamp: Stamp }

export type LedgerSubject = { id: string; url: string; title: string }
export const NO_URL = ""
export type LedgerRecord = { at: number; station: string; lane: string; subject: LedgerSubject; stamp: Stamp; land: boolean; why: string; session: string }

export type Refusal = { why: string }
export const NO_REFUSAL: Refusal = { why: "" }

export type QuestionOption = { label: string; consequence: string; press: string | null; guidance: string | null }
export type Question = { text: string; options: QuestionOption[] }

export type Released<L extends string = string> = { by: L; stamp: Stamp }

export type Memory<D, L extends string = string, C extends string = string> = {
  sessions: Partial<Record<L, Session>>
  question: Question | null
  instruction: string | null
  draft: D | null
  kept: D | null
  handled: Partial<Record<L, Stamp>>
  handledSources: Partial<Record<L, Stamp>>
  refs: Ref[]
  acted: Partial<Record<L, Stamp>>
  actedAt: number
  landing: Landed<L, C> | null
  released: Released<L> | null
  refusal: Refusal | null
  failedAt: Stamp | null
  failedCount: number
  failedWhy: string | null
  failedRetryable: boolean
  mutedAt: Stamp | "*" | null
  pending: L | null
  actionError: string | null
  pressed: boolean
  pressedFor: L | null
  mode: Mode
}

const NO_FAILURE = { failedAt: null, failedCount: 0, failedWhy: null, failedRetryable: true } as const

export const emptyMemory = <D, L extends string = string, C extends string = string>(): Memory<D, L, C> =>
  ({ sessions: {}, question: null, instruction: null, draft: null, kept: null, handled: {}, handledSources: {}, refs: [], acted: {}, actedAt: 0, landing: null, released: null, refusal: null, ...NO_FAILURE, mutedAt: null, pending: null, actionError: null, pressed: false, pressedFor: null, mode: "off" })

export type Remembered<D, L extends string = string, C extends string = string> = { memory: Memory<D, L, C>; readAt?: number }

export const MAX_ATTEMPTS = 4

export type Outcome<D, L extends string = string, C extends string = string> =
  | { kind: "started"; session: Session; stamp: Stamp; from?: L }
  | { kind: "handled"; session: Session; stamp: Stamp; by: L; sourceVersion?: Stamp; refs?: Ref[]; acted?: boolean; landing?: Landing<C>; keepDraft?: boolean; kept?: D | null }
  | { kind: "drafted"; session: Session; stamp: Stamp; draft: D; landing?: Landing<C> }
  | { kind: "question"; session: Session; question: Question; draft: D | null }
  | { kind: "failed"; session: Session | null; stamp: Stamp; error?: FailureError | null; why?: string }
  | { kind: "retired"; session: null }
  | { kind: "acted"; stamp?: Stamp }
  | { kind: "cleared"; session: Session; clears: L; instruction: string }

const without = <L extends string, V>(record: Partial<Record<L, V>>, lane: L): Partial<Record<L, V>> => {
  const { [lane]: _, ...rest } = record
  return rest as Partial<Record<L, V>>
}
export const isSameRef = (a: Ref, b: Ref) => a.kind === b.kind && a.id === b.id
const withRefs = (standing: Ref[], added: Ref[] = []): Ref[] => [...standing.filter((ref) => !added.some((next) => isSameRef(ref, next))), ...added]
const withSession = <L extends string>(sessions: Partial<Record<L, Session>>, lane: L, session: Session | null): Partial<Record<L, Session>> =>
  session === null ? without(sessions, lane) : { ...sessions, [lane]: session }
const withLanding = <L extends string, C extends string>(standing: Landed<L, C> | null, landing: Landing<C> | undefined, by: L, stamp: Stamp): Landed<L, C> | null => {
  if (landing !== undefined) return { ...landing, by, stamp }
  const isSuperseded = standing !== null && standing.by === by && standing.stamp === stamp
  return isSuperseded ? null : standing
}

export const landingOf = <D, L extends string, C extends string>(outcome: Outcome<D, L, C>): (Landing<C> & { stamp: Stamp; session: Session }) | null => {
  if (outcome.kind !== "handled" && outcome.kind !== "drafted") return null
  if (outcome.landing === undefined) return null
  return { ...outcome.landing, stamp: outcome.stamp, session: outcome.session }
}

const releaseAfter = <L extends string>(released: Released<L> | null, lane: L): Released<L> | null => (released !== null && released.by === lane ? null : released)

const retired = <D, L extends string, C extends string>({ handled, handledSources, acted, actedAt, mutedAt, pressedFor }: Memory<D, L, C>): Memory<D, L, C> =>
  ({ ...emptyMemory<D, L, C>(), handled, handledSources, acted, actedAt, mutedAt, pressedFor })

export const STALLED_WITHOUT_A_WORD = "stalled without a word"
export const QUIT_WITHOUT_REPORTING = "quit without reporting"
const failedWhyOfOutcome = (outcome: Extract<Outcome<unknown, string>, { kind: "failed" }>): string =>
  (outcome.why ?? outcome.error?.message ?? (outcome.session === null ? STALLED_WITHOUT_A_WORD : QUIT_WITHOUT_REPORTING)).slice(0, 160)
export const failedWhyOf = <D, L extends string, C extends string>(memory: Memory<D, L, C>): string => memory.failedWhy ?? QUIT_WITHOUT_REPORTING

export const remember = <D, L extends string, C extends string>(memory: Memory<D, L, C>, outcome: Outcome<D, L, C>, lane: L): Memory<D, L, C> => {
  if (outcome.kind === "acted") return { ...memory, mode: "off", acted: outcome.stamp === undefined ? memory.acted : { ...memory.acted, [lane]: outcome.stamp } }
  if (outcome.kind === "retired") return retired(memory)
  const sessions = withSession(memory.sessions, lane, outcome.session)
  const settled: Memory<D, L, C> = { ...memory, mode: "off", pending: null, actionError: null, pressed: false, sessions, draft: null, question: null, instruction: null, released: releaseAfter(memory.released, lane), ...NO_FAILURE }
  switch (outcome.kind) {
    case "started":  return { ...memory, mode: "off", pending: null, actionError: null, sessions: outcome.from === undefined ? sessions : without(sessions, outcome.from) }
    case "failed": {
      const count = memory.failedAt === outcome.stamp ? memory.failedCount + 1 : 1
      const retryable = outcome.error?.retryable !== false
      const why = failedWhyOfOutcome(outcome)
      const session = outcome.session === null ? null : { ...outcome.session, running: false }
      return { ...settled, sessions: withSession(memory.sessions, lane, session), pressed: memory.pressed && retryable && count < MAX_ATTEMPTS, failedAt: outcome.stamp, failedCount: count, failedWhy: why, failedRetryable: retryable, draft: memory.draft, question: memory.question, instruction: memory.instruction }
    }
    case "question": return { ...settled, question: outcome.question, draft: outcome.draft, instruction: memory.instruction }
    case "drafted":  return { ...settled, draft: outcome.draft, landing: withLanding(memory.landing, outcome.landing, lane, outcome.stamp) }
    case "handled":  return { ...settled, draft: outcome.keepDraft === true ? memory.draft : null, kept: outcome.kept ?? memory.kept, handled: { ...memory.handled, [outcome.by]: outcome.stamp }, handledSources: outcome.sourceVersion === undefined ? without(memory.handledSources, outcome.by) : { ...memory.handledSources, [outcome.by]: outcome.sourceVersion }, refs: withRefs(memory.refs, outcome.refs), landing: outcome.keepDraft === true && memory.draft !== null ? memory.landing : withLanding(memory.landing, outcome.landing, outcome.by, outcome.stamp) }
    case "cleared":  return { ...settled, sessions: without(memory.sessions, lane), handled: without(memory.handled, outcome.clears), handledSources: without(memory.handledSources, outcome.clears), instruction: outcome.instruction, landing: null }
  }
}

export const asReported = <D, L extends string, C extends string>(outcome: Outcome<D, L, C>): Outcome<D, L, C> => {
  if (outcome.kind === "acted" || outcome.kind === "retired" || outcome.session === null) return outcome
  return { ...outcome, session: { ...outcome.session, reported: true } }
}

export const unstarted = <D, L extends string, C extends string>(memory: Memory<D, L, C>, actionError: string): Memory<D, L, C> =>
  ({ ...memory, pending: null, actionError })

export const refused = <D, L extends string, C extends string>(memory: Memory<D, L, C>, why: string): Memory<D, L, C> =>
  ({ ...memory, refusal: { why } })
export const heard = <D, L extends string, C extends string>(memory: Memory<D, L, C>): Memory<D, L, C> =>
  ({ ...memory, refusal: null })
export const refusalOf = <D, L extends string, C extends string>(memory: Memory<D, L, C>): Refusal => memory.refusal ?? NO_REFUSAL

export const presses = {
  press:    <D, L extends string, C extends string>(m: Memory<D, L, C>, lane: L, words: string | null, undoes: L | null = null): Memory<D, L, C> =>
    ({ ...m, pressed: true, pressedFor: lane, instruction: words ?? m.instruction, question: null, handled: undoes === null ? m.handled : without(m.handled, undoes), handledSources: undoes === null ? m.handledSources : without(m.handledSources, undoes) }),
  undo:     <D, L extends string, C extends string>(m: Memory<D, L, C>, lane: L): Memory<D, L, C> => ({ ...m, handled: without(m.handled, lane), handledSources: without(m.handledSources, lane) }),
  answer:   <D, L extends string, C extends string>(m: Memory<D, L, C>, text: string): Memory<D, L, C> => ({ ...m, pressed: true, pressedFor: null, instruction: text, question: null }),
  mute:     <D, L extends string, C extends string>(m: Memory<D, L, C>, at: Stamp | "*"): Memory<D, L, C> => ({ ...m, mutedAt: at }),
  unmute:   <D, L extends string, C extends string>(m: Memory<D, L, C>): Memory<D, L, C> => ({ ...m, mutedAt: null }),
  discard:  <D, L extends string, C extends string>(m: Memory<D, L, C>): Memory<D, L, C> => ({ ...m, draft: null, kept: null }),
  release:  <D, L extends string, C extends string>(m: Memory<D, L, C>, by: L, stamp: Stamp): Memory<D, L, C> => ({ ...m, released: { by, stamp } }),
  postDone: <D, L extends string, C extends string>(m: Memory<D, L, C>, stamp: Stamp, by: L): Memory<D, L, C> => ({ ...m, draft: null, handled: { ...m.handled, [by]: stamp } }),
  stopped:  <D, L extends string, C extends string>(m: Memory<D, L, C>, lanes: readonly L[], keeps = false): Memory<D, L, C> =>
    ({ ...m, pressed: false, pending: null, actionError: null, refusal: null, sessions: lanes.filter((lane) => isRunning(m.sessions[lane])).reduce((sessions, lane) => (keeps ? { ...sessions, [lane]: { ...sessions[lane]!, reported: true } } : without(sessions, lane)), m.sessions) }),
  adopt:    <D, L extends string, C extends string>(m: Memory<D, L, C>, lane: L, session: Session): Memory<D, L, C> => ({ ...m, pressed: true, pressedFor: null, sessions: { ...m.sessions, [lane]: session } }),
  handedOff: <D, L extends string, C extends string>(m: Memory<D, L, C>, lane: L, stamp: Stamp, sourceVersion?: Stamp): Memory<D, L, C> =>
    ({ ...m, ...NO_FAILURE, pressed: false, pressedFor: null, pending: null, actionError: null, refusal: null, sessions: without(m.sessions, lane), handled: { ...m.handled, [lane]: stamp }, handledSources: sourceVersion === undefined ? without(m.handledSources, lane) : { ...m.handledSources, [lane]: sourceVersion }, released: m.landing !== null && m.landing.by === lane ? { by: lane, stamp: m.landing.stamp } : m.released }),
}

export const isRunning = (session: Session | null | undefined) => session?.running === true
export const sessionsOf = <D, L extends string, C extends string>(memory: Memory<D, L, C>): [L, Session][] => Object.entries(memory.sessions) as [L, Session][]
export const currentSession = <D, L extends string, C extends string>(memory: Memory<D, L, C>): Session | null =>
  sessionsOf(memory).map(([, session]) => session).sort((a, b) => Number(b.running) - Number(a.running) || b.lastActiveAt - a.lastActiveAt)[0] ?? null
export const isBusy = <D, L extends string, C extends string>(memory: Memory<D, L, C>) => sessionsOf(memory).some(([, session]) => isRunning(session))
export const isStopping = <D, L extends string, C extends string>(memory: Memory<D, L, C>) => isBusy(memory) && sessionsOf(memory).filter(([, session]) => isRunning(session)).every(([, session]) => session.reported === true)
export const asReadBy = <D, L extends string, C extends string>(memory: Memory<D, L, C>, lane: L): Memory<D, L, C> =>
  memory.pressedFor === null || memory.pressedFor === lane ? memory : { ...memory, pressed: false }
export const hasGivenUp = <D>(memory: Memory<D>, stamp: Stamp) => memory.failedAt === stamp && (memory.failedRetryable === false || memory.failedCount >= MAX_ATTEMPTS)
export const isMutedAt = <D>(memory: Memory<D>, stamp: Stamp) => memory.mutedAt === "*" || memory.mutedAt === stamp
export const isHandledBy = <D, L extends string, C extends string>(memory: Memory<D, L, C>, stamp: Stamp, lane: L) => memory.handled[lane] === stamp
export const isHandledFor = <D, L extends string, C extends string>(memory: Memory<D, L, C>, lane: L) => memory.handled[lane] !== undefined
export const NO_WORD: Landing<never> = { land: false, why: "", heldFor: [] }
export const wordOf = <D, L extends string, C extends string>(memory: Memory<D, L, C>): Landing<C> => memory.landing ?? NO_WORD
export const heldWordOf = (word: string, landing: Pick<Landing, "why">): string => (landing.why === NO_WORD.why ? word : `${word} · held: ${landing.why}`)
export const hasLandedAt = <D, L extends string, C extends string>(memory: Memory<D, L, C>, stamp: Stamp, lane: L) => memory.landing !== null && memory.landing.land && memory.landing.by === lane && memory.landing.stamp === stamp
export const isReleasedAt = <D, L extends string, C extends string>(memory: Memory<D, L, C>, stamp: Stamp, lane: L) => memory.released !== null && memory.released.by === lane && memory.released.stamp === stamp
export const isHeldAt = <D, L extends string, C extends string>(memory: Memory<D, L, C>, stamp: Stamp, lane: L) => memory.landing !== null && !memory.landing.land && memory.landing.by === lane && memory.landing.stamp === stamp && !isReleasedAt(memory, stamp, lane)

const STALL_MS = 20 * 60_000
const CEILING_MS = 120 * 60_000
export const isStalled = (session: Session, now: number) =>
  session.running && session.waitingForAgent !== true && (now - session.lastActiveAt > STALL_MS || now - session.startedAt > CEILING_MS)


export type Switches<W extends string> = Record<W, Mode>
export type PersistedState<D, W extends string> = { version: number; switches: Switches<W>; memories: Record<string, Memory<D>> }

export const encodeState = <D, W extends string>(version: number, memories: Map<Key, Memory<D>>, switches: Switches<W>): string =>
  JSON.stringify({ version, switches, memories: Object.fromEntries(memories) } satisfies PersistedState<D, W>, null, 2)

const modeOf = (value: unknown): Mode => {
  if (value === true || value === "ask" || value === "auto" || value === "on") return "on"
  return "off"
}

type LegacyMemory<L extends string> = { session?: Session | null; handledAt?: Stamp | null; handledBy?: L | null; pending?: L | null }
export type LegacyStamps<L extends string> = Readonly<Record<string, L>>
const isLegacy = (raw: object, stamps: LegacyStamps<string>): raw is LegacyMemory<string> => "session" in raw || "handledAt" in raw || Object.keys(stamps).some((field) => field in raw)

const failuresOfOneRetryFile = (raw: Record<string, unknown>): number => {
  if (raw.failedAt == null) return 0
  return raw.failedAt === raw.retriedAt ? 2 : 1
}

const refusalIn = (raw: unknown): Refusal | null => {
  const why = typeof raw === "object" && raw !== null ? (raw as { why?: unknown }).why : undefined
  return typeof why === "string" ? { why } : null
}

const landingIn = (raw: unknown): Landed<string> | null =>
  typeof raw === "object" && raw !== null ? { heldFor: [], ...(raw as Omit<Landed<string>, "heldFor">) } : null

const questionIn = (raw: unknown): Question | null => {
  if (typeof raw === "string") return { text: raw, options: [] }
  if (typeof raw !== "object" || raw === null || typeof (raw as Partial<Question>).text !== "string") return null
  const question = raw as { text: string; options?: Partial<QuestionOption>[] }
  return { text: question.text, options: (question.options ?? []).map((option) => ({ label: option.label ?? "", consequence: option.consequence ?? "", press: option.press ?? null, guidance: option.guidance ?? null })) }
}

const known = <D, L extends string, C extends string>(raw: Record<string, unknown>): Memory<D, L, C> => {
  const empty = emptyMemory<D, L, C>()
  const failedCount = typeof raw.failedCount === "number" ? raw.failedCount : failuresOfOneRetryFile(raw)
  return { ...empty, ...Object.fromEntries(Object.entries(raw).filter(([field]) => field in empty)), failedCount, refusal: refusalIn(raw.refusal), landing: landingIn(raw.landing) as Landed<L, C> | null, question: questionIn(raw.question) }
}

const foldLegacy = <D, L extends string, C extends string>(raw: LegacyMemory<L> & Partial<Memory<D, L, C>> & Record<string, unknown>, lanes: readonly L[], stamps: LegacyStamps<L>): Memory<D, L, C> => {
  const { session, handledAt, handledBy, ...rest } = raw
  const claimed = handledBy ?? raw.pending ?? lanes[0]
  const sessions: Partial<Record<L, Session>> = session == null || claimed === undefined ? {} : { [claimed]: session } as Partial<Record<L, Session>>
  const stamped: L[] = handledBy == null ? [...lanes] : [handledBy]
  const handled = Object.fromEntries(handledAt == null ? [] : stamped.map((lane) => [lane, handledAt])) as Partial<Record<L, Stamp>>
  const acted = Object.fromEntries(Object.entries(stamps).filter(([field]) => typeof raw[field] === "string").map(([field, lane]) => [lane, raw[field]])) as Partial<Record<L, Stamp>>
  return { ...known<D, L, C>(rest), sessions, handled, acted }
}

export type StateSpec<W extends string, K extends Key, L extends string = string, D = unknown> = { name: string; version: number; keyOf: (key: string) => K; switches: readonly W[]; legacyLanes?: readonly L[]; legacyStamps?: LegacyStamps<L>; draftOf?: (draft: unknown) => D }

export const decodeState = <D, W extends string, K extends Key, L extends string = string, C extends string = string>(text: string, spec: StateSpec<W, K, L, D>): { memories: Map<K, Memory<D, L, C>>; switches: Switches<W> } => {
  const raw = JSON.parse(text) as PersistedState<D, W>
  if (raw.version > spec.version) throw new Error(`${spec.name} is version ${raw.version}; this build reads ${spec.version}`)
  const lanes = spec.legacyLanes ?? []
  const stamps = spec.legacyStamps ?? {}
  const draftOf = spec.draftOf ?? ((draft: unknown) => draft as D)
  const withDraft = (memory: Memory<D, L, C>): Memory<D, L, C> => (memory.draft === null ? memory : { ...memory, draft: draftOf(memory.draft) })
  const memoryOf = (memory: object): Memory<D, L, C> => withDraft(isLegacy(memory, stamps) ? foldLegacy<D, L, C>(memory as LegacyMemory<L> & Partial<Memory<D, L, C>> & Record<string, unknown>, lanes, stamps) : known<D, L, C>(memory as Record<string, unknown>))
  return {
    memories: new Map(Object.entries(raw.memories).map(([key, memory]) => [spec.keyOf(key), memoryOf(memory)])),
    switches: Object.fromEntries(spec.switches.map((name) => [name, modeOf(raw.switches?.[name])])) as Switches<W>,
  }
}
