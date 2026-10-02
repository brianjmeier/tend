// memory.ts — what only Tend knows about a subject the source cannot tell, and how it changes. Imports nothing.

/** The source's revision the work was done at: a pull request's head, a ticket's text hashed. */
export type Stamp = string
export type Key = string | number

/** Why a worker died, as the roster's diagnostics read it off its transcript: `retryable: false` is an error waking it cannot fix — a budget cap, broken credentials. */
export type FailureError = { category: string; message: string; retryable: boolean; httpStatus?: number }

/** A session on the subject. `handle` is the request it was asked through, while the daemon has not yet named its id: the roster answers by handle until then. `reported`: it filed its report and the roster still shows it running — it is saying its last words, and the stop that follows is a rest, not a quit. `seenLive`: the roster has listed it at least once — a session it never listed was still being stood up, not lost. `error`: the diagnostics' reading of its death, where it left one. `offBoard`: a kept conversation the roster no longer lists — archived, to be restored when its lane next wakes it. */
export type Session = { id: string; running: boolean; checkout: string; startedAt: number; lastActiveAt: number; handle?: string; reported?: boolean; seenLive?: boolean; error?: FailureError; offBoard?: boolean }

/** What a worker left on the subject that outlives its session — a builder's pull request — in the shape a session wears it. */
export type Ref = { kind: string; id: string; url?: string }

/** The rail: nothing starts by itself · the lane starts on its own, and its worker decides whether the work lands or holds. A press is `on` for that one subject. */
export type Mode = "off" | "on"

/** The agent's word on its finished work: whether it landed or held for a person's eyes, and the one specific sentence why. `verdict`: the judgment the work carries where the lane's work is one — a review's APPROVE or REQUEST_CHANGES — so the row says what landed, not only that it did. `heldFor`: the landing criteria a hold named, in the lane's own names `C` — empty when it landed, or where the lane's report names none. */
export type Landing<C extends string = string> = { land: boolean; why: string; verdict?: string; heldFor: readonly C[] }
/** A landing as the memory keeps it: which lane's worker said it and at which stamp. A landed word stays on the row until the next stamp; a held one until Push, Post or Open. */
export type Landed<L extends string = string, C extends string = string> = Landing<C> & { by: L; stamp: Stamp }

/** One line of the ledger: a landing or a hold, by which lane on which subject, and the reason the retrospective reads a week later. `NO_URL` is the record's word for a subject the source gives no url. */
export type LedgerSubject = { id: string; url: string; title: string }
export const NO_URL = ""
export type LedgerRecord = { at: number; station: string; lane: string; subject: LedgerSubject; stamp: Stamp; land: boolean; why: string; session: string }

/** A worker's report the station could not read — filed in a shape the action refuses: the worker's word is unread until it files one that reads, or the person presses. A quit, a wake or a moved stamp does not read it away. */
export type Refusal = { why: string }
export const NO_REFUSAL: Refusal = { why: "" }

/** A choice a worker offers with its question: what the person picks, and what picking it does. */
export type QuestionOption = { label: string; consequence: string }
/** A worker's open question, and the choices it offers — none where it is answered in words alone. */
export type Question = { text: string; options: QuestionOption[] }

/** Held work a person let go — Push, Post at a moved head, Send to the worker — and the worker of lane `by` told to go on with the work it held at `stamp`. The hold asks the person nothing more until that lane's worker speaks again: its next report answers the release, a failure withdraws it, and a new hold asks afresh. */
export type Released<L extends string = string> = { by: L; stamp: Stamp }

export type Memory<D, L extends string = string, C extends string = string> = {
  /** One session per lane: the lane that started it remembers it, and the lane that wakes it is the one told to go on. */
  sessions: Partial<Record<L, Session>>
  question: Question | null
  instruction: string | null
  draft: D | null
  /** A worker's word that landed, kept for a person to read: it asks nothing and holds no lane back. */
  kept: D | null
  /** The stamp each lane handled the subject at — the one stamp only Tend knows: two lanes may work one subject in turn, and neither is done by the other's work. */
  handled: Partial<Record<L, Stamp>>
  /** The source revision each lane last handled alongside its subject stamp. */
  handledSources: Partial<Record<L, Stamp>>
  /** The refs handling left on the subject: they stand after the session that brought them is gone. */
  refs: Ref[]
  /** The stamp each workerless lane last acted at — the bot asked at this head: a read shows only the last few comments, and a chatty bot can push the ask out of them. */
  acted: Partial<Record<L, Stamp>>
  /** When Tend last changed the subject on the source — a comment, a post, a push it was told of. The read is behind it until one begins after. */
  actedAt: number
  /** The agent's last word on landing its work, kept so the row can say the reason and not a setting. */
  landing: Landed<L, C> | null
  released: Released<L> | null
  /** The worker's last report, where it could not be read; null once one reads. */
  refusal: Refusal | null
  /** The stamp a worker last failed or quit at, how many times in a row it failed there, and the last failure's reason: the first failures wake the worker again, the one at MAX_ATTEMPTS gives the subject back to the person — as does the first one waking cannot fix (`failedRetryable: false`), however many came before it. */
  failedAt: Stamp | null
  failedCount: number
  failedWhy: string | null
  failedRetryable: boolean
  mutedAt: Stamp | "*" | null
  pending: L | null
  actionError: string | null
  pressed: boolean
  /** The lane the press was for: only that lane reads the subject as pressed. Null is any lane's — an answer, an adopted session. */
  pressedFor: L | null
  /** The lane's mode at tick time; persisted as off. */
  mode: Mode
}

/** No failure at any stamp: what a fresh memory says, and what a report that reads sets the count back to. */
const NO_FAILURE = { failedAt: null, failedCount: 0, failedWhy: null, failedRetryable: true } as const

export const emptyMemory = <D, L extends string = string, C extends string = string>(): Memory<D, L, C> =>
  ({ sessions: {}, question: null, instruction: null, draft: null, kept: null, handled: {}, handledSources: {}, refs: [], acted: {}, actedAt: 0, landing: null, released: null, refusal: null, ...NO_FAILURE, mutedAt: null, pending: null, actionError: null, pressed: false, pressedFor: null, mode: "off" })

/** A subject as the store holds it: its memory, and when the read that produced it began — the store stamps `readAt`, so a rule can tell a read that predates Tend's last act on the subject. */
export type Remembered<D, L extends string = string, C extends string = string> = { memory: Memory<D, L, C>; readAt?: number }

/** How many failures a stamp tolerates: the start and three wakes; the fourth failure gives up. */
export const MAX_ATTEMPTS = 4

export type Outcome<D, L extends string = string, C extends string = string> =
  /** `from`: the lane that handed the session over — it moves, one session standing in one lane. */
  | { kind: "started"; session: Session; stamp: Stamp; from?: L }
  /** `acted`: the handling changed the subject on the source — a push — so the next read must begin after it. `landing`: the worker's word on whether that work landed or held. `keepDraft`: this handling is no answer to the draft that stands (another lane's work — the author's push under a held self-review), so the draft stays. `kept`: the landed word itself, kept for a person to read. */
  | { kind: "handled"; session: Session; stamp: Stamp; by: L; sourceVersion?: Stamp; refs?: Ref[]; acted?: boolean; landing?: Landing<C>; keepDraft?: boolean; kept?: D | null }
  /** Held for a person's eyes: the draft waits for Post, and `landing` says why the worker held it. */
  | { kind: "drafted"; session: Session; stamp: Stamp; draft: D; landing?: Landing<C> }
  | { kind: "question"; session: Session; question: Question }
  /** `error`: the diagnostics' reading of the death where the worker left one — `retryable: false` gives up at once. `why`: the worker-filed reason, where it said one. */
  | { kind: "failed"; session: Session | null; stamp: Stamp; error?: FailureError | null; why?: string }
  | { kind: "retired"; session: null }
  /** The lane acted on the source — a comment — and remembers at most the stamp it did so at. */
  | { kind: "acted"; stamp?: Stamp }
  /** A worker of `lane` handed the subject back to `clears`: that lane's work is undone, and its next worker is told why. */
  | { kind: "cleared"; session: Session; clears: L; instruction: string }

const without = <L extends string, V>(record: Partial<Record<L, V>>, lane: L): Partial<Record<L, V>> => {
  const { [lane]: _, ...rest } = record
  return rest as Partial<Record<L, V>>
}
export const isSameRef = (a: Ref, b: Ref) => a.kind === b.kind && a.id === b.id
/** The refs as they stand with new ones folded in: a ref named again is the newer one. */
const withRefs = (standing: Ref[], added: Ref[] = []): Ref[] => [...standing.filter((ref) => !added.some((next) => isSameRef(ref, next))), ...added]
const withSession = <L extends string>(sessions: Partial<Record<L, Session>>, lane: L, session: Session | null): Partial<Record<L, Session>> =>
  session === null ? without(sessions, lane) : { ...sessions, [lane]: session }
/** The landing an outcome carries, filed under the lane and stamp it was said at. An outcome that says nothing about landing leaves the last word standing — unless it is the same lane's newer word at the same stamp, which supersedes it. */
const withLanding = <L extends string, C extends string>(standing: Landed<L, C> | null, landing: Landing<C> | undefined, by: L, stamp: Stamp): Landed<L, C> | null => {
  if (landing !== undefined) return { ...landing, by, stamp }
  const isSuperseded = standing !== null && standing.by === by && standing.stamp === stamp
  return isSuperseded ? null : standing
}

/** The landing an outcome carries, as the ledger records it; null where the outcome says nothing about landing. */
export const landingOf = <D, L extends string, C extends string>(outcome: Outcome<D, L, C>): (Landing<C> & { stamp: Stamp; session: Session }) | null => {
  if (outcome.kind !== "handled" && outcome.kind !== "drafted") return null
  if (outcome.landing === undefined) return null
  return { ...outcome.landing, stamp: outcome.stamp, session: outcome.session }
}

/** A release stands until its lane's worker speaks again; another lane's word is no answer to it. */
const releaseAfter = <L extends string>(released: Released<L> | null, lane: L): Released<L> | null => (released !== null && released.by === lane ? null : released)

/** What a retirement keeps of the memory: the stamps, the moments, the mute — everything a worker left goes with it. */
const retired = <D, L extends string, C extends string>({ handled, handledSources, acted, actedAt, mutedAt, pressedFor }: Memory<D, L, C>): Memory<D, L, C> =>
  ({ ...emptyMemory<D, L, C>(), handled, handledSources, acted, actedAt, mutedAt, pressedFor })

/** The failure's reason where the worker left none: a stall said nothing, a quit filed nothing. */
export const STALLED_WITHOUT_A_WORD = "stalled without a word"
export const QUIT_WITHOUT_REPORTING = "quit without reporting"
const failedWhyOfOutcome = (outcome: Extract<Outcome<unknown, string>, { kind: "failed" }>): string =>
  (outcome.why ?? outcome.error?.message ?? (outcome.session === null ? STALLED_WITHOUT_A_WORD : QUIT_WITHOUT_REPORTING)).slice(0, 160)
/** Why the worker last failed, as the row says it; a memory from before reasons were kept quit without reporting. */
export const failedWhyOf = <D, L extends string, C extends string>(memory: Memory<D, L, C>): string => memory.failedWhy ?? QUIT_WITHOUT_REPORTING

// A press stands until the lane's expected outcome; a failure keeps it while a wake remains at that stamp, then lets go. The session an outcome carries is filed under the lane whose worker it is.
export const remember = <D, L extends string, C extends string>(memory: Memory<D, L, C>, outcome: Outcome<D, L, C>, lane: L): Memory<D, L, C> => {
  if (outcome.kind === "acted") return { ...memory, mode: "off", acted: outcome.stamp === undefined ? memory.acted : { ...memory.acted, [lane]: outcome.stamp } }
  if (outcome.kind === "retired") return retired(memory)
  const sessions = withSession(memory.sessions, lane, outcome.session)
  const settled: Memory<D, L, C> = { ...memory, mode: "off", pending: null, actionError: null, pressed: false, sessions, draft: null, question: null, instruction: null, released: releaseAfter(memory.released, lane), ...NO_FAILURE }
  switch (outcome.kind) {
    case "started":  return { ...memory, mode: "off", pending: null, actionError: null, sessions: outcome.from === undefined ? sessions : without(sessions, outcome.from) }
    case "failed": {
      // A new stamp starts the count over. A failed session stays remembered — stopped, so the retry wakes it; a stall's is dropped, so the retry starts afresh.
      const count = memory.failedAt === outcome.stamp ? memory.failedCount + 1 : 1
      const retryable = outcome.error?.retryable !== false
      const why = failedWhyOfOutcome(outcome)
      const session = outcome.session === null ? null : { ...outcome.session, running: false }
      return { ...settled, sessions: withSession(memory.sessions, lane, session), pressed: memory.pressed && retryable && count < MAX_ATTEMPTS, failedAt: outcome.stamp, failedCount: count, failedWhy: why, failedRetryable: retryable, draft: memory.draft, question: memory.question, instruction: memory.instruction }
    }
    case "question": return { ...settled, question: outcome.question, instruction: memory.instruction }
    case "drafted":  return { ...settled, draft: outcome.draft, landing: withLanding(memory.landing, outcome.landing, lane, outcome.stamp) }
    case "handled":  return { ...settled, draft: outcome.keepDraft === true ? memory.draft : null, kept: outcome.kept ?? memory.kept, handled: { ...memory.handled, [outcome.by]: outcome.stamp }, handledSources: outcome.sourceVersion === undefined ? without(memory.handledSources, outcome.by) : { ...memory.handledSources, [outcome.by]: outcome.sourceVersion }, refs: withRefs(memory.refs, outcome.refs), landing: outcome.keepDraft === true && memory.draft !== null ? memory.landing : withLanding(memory.landing, outcome.landing, outcome.by, outcome.stamp) }
    case "cleared":  return { ...settled, sessions: without(memory.sessions, lane), handled: without(memory.handled, outcome.clears), handledSources: without(memory.handledSources, outcome.clears), instruction: outcome.instruction, landing: null }
  }
}

/** The outcome a report settled to: its session has had its say, so the stop the roster shows next is a rest. */
export const asReported = <D, L extends string, C extends string>(outcome: Outcome<D, L, C>): Outcome<D, L, C> => {
  if (outcome.kind === "acted" || outcome.kind === "retired" || outcome.session === null) return outcome
  return { ...outcome, session: { ...outcome.session, reported: true } }
}

/** A start the machine refused — the clone, the disk, the spawn — is no failure of the subject's: no worker ran and nothing was judged, so failedAt, failedCount and failedWhy stand as they were. The row says why; the lane tries again. */
export const unstarted = <D, L extends string, C extends string>(memory: Memory<D, L, C>, actionError: string): Memory<D, L, C> =>
  ({ ...memory, pending: null, actionError })

/** A report filed in a shape the station could not read: the row says so until a report reads or the person presses — the failure that follows (the worker writes its word in chat and quits) must not take it off the row. */
export const refused = <D, L extends string, C extends string>(memory: Memory<D, L, C>, why: string): Memory<D, L, C> =>
  ({ ...memory, refusal: { why } })
/** A report read: any refusal before it is answered. */
export const heard = <D, L extends string, C extends string>(memory: Memory<D, L, C>): Memory<D, L, C> =>
  ({ ...memory, refusal: null })
export const refusalOf = <D, L extends string, C extends string>(memory: Memory<D, L, C>): Refusal => memory.refusal ?? NO_REFUSAL

export const presses = {
  /** A press of a lane whose work stands for good (`undoes`) asks for it afresh. */
  press:    <D, L extends string, C extends string>(m: Memory<D, L, C>, lane: L, words: string | null, undoes: L | null = null): Memory<D, L, C> =>
    ({ ...m, pressed: true, pressedFor: lane, instruction: words ?? m.instruction, question: null, handled: undoes === null ? m.handled : without(m.handled, undoes), handledSources: undoes === null ? m.handledSources : without(m.handledSources, undoes) }),
  /** The lane's standing work is undone: its stamp forgotten. */
  undo:     <D, L extends string, C extends string>(m: Memory<D, L, C>, lane: L): Memory<D, L, C> => ({ ...m, handled: without(m.handled, lane), handledSources: without(m.handledSources, lane) }),
  answer:   <D, L extends string, C extends string>(m: Memory<D, L, C>, text: string): Memory<D, L, C> => ({ ...m, pressed: true, pressedFor: null, instruction: text, question: null }),
  mute:     <D, L extends string, C extends string>(m: Memory<D, L, C>, at: Stamp | "*"): Memory<D, L, C> => ({ ...m, mutedAt: at }),
  unmute:   <D, L extends string, C extends string>(m: Memory<D, L, C>): Memory<D, L, C> => ({ ...m, mutedAt: null }),
  discard:  <D, L extends string, C extends string>(m: Memory<D, L, C>): Memory<D, L, C> => ({ ...m, draft: null, kept: null }),
  /** The person let the lane's held work at this stamp go: the worker was told to go on. */
  release:  <D, L extends string, C extends string>(m: Memory<D, L, C>, by: L, stamp: Stamp): Memory<D, L, C> => ({ ...m, released: { by, stamp } }),
  postDone: <D, L extends string, C extends string>(m: Memory<D, L, C>, stamp: Stamp, by: L): Memory<D, L, C> => ({ ...m, draft: null, handled: { ...m.handled, [by]: stamp } }),
  /** Stop forgets the running sessions of the lanes named — the ones this store owns; a resting one is kept, there is nothing to stop. A store that keeps its conversations (`keeps`) remembers them stopping instead — still running, marked `reported` — until the roster shows the abort landed: that stop is the rest Stop asked for, not a quit. */
  stopped:  <D, L extends string, C extends string>(m: Memory<D, L, C>, lanes: readonly L[], keeps = false): Memory<D, L, C> =>
    ({ ...m, pressed: false, pending: null, actionError: null, refusal: null, sessions: lanes.filter((lane) => isRunning(m.sessions[lane])).reduce((sessions, lane) => (keeps ? { ...sessions, [lane]: { ...sessions[lane]!, reported: true } } : without(sessions, lane)), m.sessions) }),
  adopt:    <D, L extends string, C extends string>(m: Memory<D, L, C>, lane: L, session: Session): Memory<D, L, C> => ({ ...m, pressed: true, pressedFor: null, sessions: { ...m.sessions, [lane]: session } }),
}

export const isRunning = (session: Session | null | undefined) => session?.running === true
export const sessionsOf = <D, L extends string, C extends string>(memory: Memory<D, L, C>): [L, Session][] => Object.entries(memory.sessions) as [L, Session][]
/** The session the subject is with: the running one, else the one most lately active. */
export const currentSession = <D, L extends string, C extends string>(memory: Memory<D, L, C>): Session | null =>
  sessionsOf(memory).map(([, session]) => session).sort((a, b) => Number(b.running) - Number(a.running) || b.lastActiveAt - a.lastActiveAt)[0] ?? null
export const isBusy = <D, L extends string, C extends string>(memory: Memory<D, L, C>) => sessionsOf(memory).some(([, session]) => isRunning(session))
/** Busy only with turns already told to end — a Stop whose abort is still landing, a report's last words. */
export const isStopping = <D, L extends string, C extends string>(memory: Memory<D, L, C>) => isBusy(memory) && sessionsOf(memory).filter(([, session]) => isRunning(session)).every(([, session]) => session.reported === true)
/** The memory as one lane reads it: a press for another lane is no press here. */
export const asReadBy = <D, L extends string, C extends string>(memory: Memory<D, L, C>, lane: L): Memory<D, L, C> =>
  memory.pressedFor === null || memory.pressedFor === lane ? memory : { ...memory, pressed: false }
export const hasGivenUp = <D>(memory: Memory<D>, stamp: Stamp) => memory.failedAt === stamp && (memory.failedRetryable === false || memory.failedCount >= MAX_ATTEMPTS)
export const isMutedAt = <D>(memory: Memory<D>, stamp: Stamp) => memory.mutedAt === "*" || memory.mutedAt === stamp
export const isHandledBy = <D, L extends string, C extends string>(memory: Memory<D, L, C>, stamp: Stamp, lane: L) => memory.handled[lane] === stamp
/** The lane's work stands, whatever the stamp: specced is specced until undone. */
export const isHandledFor = <D, L extends string, C extends string>(memory: Memory<D, L, C>, lane: L) => memory.handled[lane] !== undefined
/** The worker's word as the row reads it; a memory from before words were kept says nothing. */
export const NO_WORD: Landing<never> = { land: false, why: "", heldFor: [] }
export const wordOf = <D, L extends string, C extends string>(memory: Memory<D, L, C>): Landing<C> => memory.landing ?? NO_WORD
/** The row's held clause: the state word, and the reason after it where the worker gave one — `Fix ready · held: touches the deadline migration`; a word from before reasons were kept is the state word alone. */
export const heldWordOf = (word: string, landing: Pick<Landing, "why">): string => (landing.why === NO_WORD.why ? word : `${word} · held: ${landing.why}`)
/** The lane's worker landed its work at this stamp: the row says so, with the reason, until the stamp moves. */
export const hasLandedAt = <D, L extends string, C extends string>(memory: Memory<D, L, C>, stamp: Stamp, lane: L) => memory.landing !== null && memory.landing.land && memory.landing.by === lane && memory.landing.stamp === stamp
/** The person let the lane's work held at this stamp go, and the lane's worker has not spoken since. */
export const isReleasedAt = <D, L extends string, C extends string>(memory: Memory<D, L, C>, stamp: Stamp, lane: L) => memory.released !== null && memory.released.by === lane && memory.released.stamp === stamp
/** The lane's worker holds its work at this stamp for a person's eyes: Push, Post or Open lets it go. */
export const isHeldAt = <D, L extends string, C extends string>(memory: Memory<D, L, C>, stamp: Stamp, lane: L) => memory.landing !== null && !memory.landing.land && memory.landing.by === lane && memory.landing.stamp === stamp && !isReleasedAt(memory, stamp, lane)

const STALL_MS = 20 * 60_000
const CEILING_MS = 120 * 60_000
export const isStalled = (session: Session, now: number) =>
  session.running && (now - session.lastActiveAt > STALL_MS || now - session.startedAt > CEILING_MS)

/* ——— the persisted state: one file, versioned ——— */

export type Switches<W extends string> = Record<W, Mode>
export type PersistedState<D, W extends string> = { version: number; switches: Switches<W>; memories: Record<string, Memory<D>> }

export const encodeState = <D, W extends string>(version: number, memories: Map<Key, Memory<D>>, switches: Switches<W>): string =>
  JSON.stringify({ version, switches, memories: Object.fromEntries(memories) } satisfies PersistedState<D, W>, null, 2)

/** A switch as an older file spelled it — `true`, `ask` or `auto` from the three-stop rail — is on; anything else is off. */
const modeOf = (value: unknown): Mode => {
  if (value === true || value === "ask" || value === "auto" || value === "on") return "on"
  return "off"
}

/** A memory from before sessions and stamps were kept per lane: one session, one stamp, and maybe the lane that made it. */
type LegacyMemory<L extends string> = { session?: Session | null; handledAt?: Stamp | null; handledBy?: L | null; pending?: L | null }
/** The stamps a memory from before `acted` kept under their own names, and the lane each was: `{ nudgedAt: "nudge" }`. */
export type LegacyStamps<L extends string> = Readonly<Record<string, L>>
const isLegacy = (raw: object, stamps: LegacyStamps<string>): raw is LegacyMemory<string> => "session" in raw || "handledAt" in raw || Object.keys(stamps).some((field) => field in raw)

/** A file from the one-retry days kept `retriedAt` beside `failedAt` — given up where they matched: two failures of the budget, else the one; none where nothing failed. */
const failuresOfOneRetryFile = (raw: Record<string, unknown>): number => {
  if (raw.failedAt == null) return 0
  return raw.failedAt === raw.retriedAt ? 2 : 1
}

/** A refusal as an older file kept it carried its moment too (`at`, which only the Inbox row read): the why is all it says now. */
const refusalIn = (raw: unknown): Refusal | null => {
  const why = typeof raw === "object" && raw !== null ? (raw as { why?: unknown }).why : undefined
  return typeof why === "string" ? { why } : null
}

/** A landing as an older file kept it, before holds named their criteria: none named. */
const landingIn = (raw: unknown): Landed<string> | null =>
  typeof raw === "object" && raw !== null ? { heldFor: [], ...(raw as Omit<Landed<string>, "heldFor">) } : null

/** A question as an older file kept it, its words alone: no choices offered. */
const questionIn = (raw: unknown): Question | null => {
  if (typeof raw === "string") return { text: raw, options: [] }
  return typeof raw === "object" && raw !== null && typeof (raw as Partial<Question>).text === "string" ? (raw as Question) : null
}

/** Only the fields a memory has today: what an older file kept beside them — a watch, a waiting proposal, the moment a report was read (`reportedAt`, which only the Inbox row read) — is gone with the feature. */
const known = <D, L extends string, C extends string>(raw: Record<string, unknown>): Memory<D, L, C> => {
  const empty = emptyMemory<D, L, C>()
  const failedCount = typeof raw.failedCount === "number" ? raw.failedCount : failuresOfOneRetryFile(raw)
  return { ...empty, ...Object.fromEntries(Object.entries(raw).filter(([field]) => field in empty)), failedCount, refusal: refusalIn(raw.refusal), landing: landingIn(raw.landing) as Landed<L, C> | null, question: questionIn(raw.question) }
}

// A session no lane claims was the lane that handled or was pressed for it, else the first legacy lane's; a stamp no lane claims was every lane's — a handler no memory names was every lane's.
const foldLegacy = <D, L extends string, C extends string>(raw: LegacyMemory<L> & Partial<Memory<D, L, C>> & Record<string, unknown>, lanes: readonly L[], stamps: LegacyStamps<L>): Memory<D, L, C> => {
  const { session, handledAt, handledBy, ...rest } = raw
  const claimed = handledBy ?? raw.pending ?? lanes[0]
  const sessions: Partial<Record<L, Session>> = session == null || claimed === undefined ? {} : { [claimed]: session } as Partial<Record<L, Session>>
  const stamped: L[] = handledBy == null ? [...lanes] : [handledBy]
  const handled = Object.fromEntries(handledAt == null ? [] : stamped.map((lane) => [lane, handledAt])) as Partial<Record<L, Stamp>>
  const acted = Object.fromEntries(Object.entries(stamps).filter(([field]) => typeof raw[field] === "string").map(([field, lane]) => [lane, raw[field]])) as Partial<Record<L, Stamp>>
  return { ...known<D, L, C>(rest), sessions, handled, acted }
}

/** `draftOf`: a waiting draft as an older file spelled it, brought to today's shape — a review or a proposal from before the worker said why. */
export type StateSpec<W extends string, K extends Key, L extends string = string, D = unknown> = { name: string; version: number; keyOf: (key: string) => K; switches: readonly W[]; legacyLanes?: readonly L[]; legacyStamps?: LegacyStamps<L>; draftOf?: (draft: unknown) => D }

// An older file's switches are read as modes (a `true`, `ask` or `auto` from before the two-stop rail is `on`) and its memories folded per lane, the fields of gone features dropped; a newer file is refused rather than misread.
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
