import { isRecord } from "./lib/decode"
import { engineFor } from "./lib/rules-engine"
import type { Subject } from "./memory"
import type { Patch, Status, Ticket } from "./sources/contract"

/** When a collecting ticket starts: at `startAt` follow-ups, or holding any once `quietHours` pass with none added; never past `cap`. */
export type FollowUpQueueSettings = { startAt: number; quietHours: number; cap: number }
export const FOLLOW_UP_QUEUE: FollowUpQueueSettings = { startAt: 10, quietHours: 24, cap: 30 }

export const FOLLOW_UP_BATCH_LABEL = "follow-up-batch"
export const DECISIONS_FOR_BRIAN = "Decisions for Brian"
export const FOLLOW_UPS_FILE = "backlog.follow-up-queue.json"

const HOUR_MS = 3_600_000
const DAYS_SHOWN = 7

export type Collected = { id: string; title: string; ask: string; doneWhen: string | null; at: number; fromBatch: boolean }
export type CollectingTicket = { id: string; number: number; openedAt: number; collected: Collected[] }
export type Skipped = { id: string; why: string }
export type StartedBatch = CollectingTicket & { startedAt: number; skipped: Skipped[]; left: string[] }
export type CollectedOn = { day: string; collected: number; fromBatch: number }
export type QueueState = { next: number; open: CollectingTicket | null; started: StartedBatch[]; batches: string[]; kept: string[]; days: CollectedOn[] }

export const EMPTY_QUEUE: QueueState = { next: 1, open: null, started: [], batches: [], kept: [], days: [] }

/** A follow-up Backlog read, and what Backlog holds on it beside the source. */
export type Candidate = { ticket: Ticket; hasProposal: boolean; isWorked: boolean }

export const candidateOf = (subject: Subject): Candidate => ({
  ticket: subject.ticket,
  hasProposal: subject.memory.draft !== null || (subject.stacked?.length ?? 0) > 0,
  isWorked: Object.keys(subject.memory.sessions).length > 0 || subject.buildsOnceSpecced === true,
})

export type QueueWorld = {
  create: (draft: { title: string; body: string; labels: readonly string[] }) => Promise<string>
  update: (id: string, patch: Patch) => Promise<void>
  comment: (id: string, text: string) => Promise<string>
  read: (id: string) => Promise<Ticket>
  currentCycle: () => Promise<number | null>
  start: (id: string) => Promise<void>
  save: (state: QueueState) => Promise<void>
  now: () => number
}

const UNSTARTED: readonly Status[] = ["triage", "backlog", "prioritized"]
const pick = engineFor<Candidate>()
const isUnstarted = pick.check("isUnstarted", "It is started or closed.", (f) => UNSTARTED.includes(f.ticket.status) && !f.ticket.isGone && !f.isWorked)
const hasNoProposal = pick.check("hasNoProposal", "A proposal waits on it for a person.", (f) => !f.hasProposal)
const holdsNoDecision = pick.check("holdsNoDecision", `It holds "${DECISIONS_FOR_BRIAN}".`, (f) => !f.ticket.text.includes(DECISIONS_FOR_BRIAN))
const notABatch = pick.check("notABatch", "It is a collecting ticket.", (f) => !f.ticket.labels.includes(FOLLOW_UP_BATCH_LABEL))
const COLLECTS = pick.table<boolean>([pick.branch("collects", [isUnstarted, hasNoProposal, holdsNoDecision, notABatch], () => true)], pick.otherwise("stays its own ticket", () => false))
/** Whether a follow-up joins the queue: opened, not started, and holding no decision for Brian. */
export const isCollectable = (candidate: Candidate): boolean => pick.show(COLLECTS, candidate).value

type Due = { open: CollectingTicket; settings: FollowUpQueueSettings; now: number }
const due = engineFor<Due>()
const isBigEnough = due.check("isBigEnough", "It holds fewer than startAt.", (f) => f.open.collected.length >= Math.min(f.settings.startAt, f.settings.cap))
const holdsAny = due.check("holdsAny", "It holds none.", (f) => f.open.collected.length > 0)
const hasGoneQuiet = due.check("hasGoneQuiet", "One was added within quietHours.", (f) => f.now - lastAddedAt(f.open) >= f.settings.quietHours * HOUR_MS)
const STARTS = due.table<boolean>([
  due.branch("big enough", [isBigEnough], () => true),
  due.branch("gone quiet", [holdsAny, hasGoneQuiet], () => true),
], due.otherwise("collecting", () => false))

const lastAddedAt = (open: CollectingTicket): number => Math.max(open.openedAt, ...open.collected.map((each) => each.at))

const NUMBER = /-(\d+)$/
const numberOf = (id: string): number => Number(NUMBER.exec(id)?.[1] ?? Number.MAX_SAFE_INTEGER)
const FROM = /^\[Follow-up from ([A-Za-z][A-Za-z0-9]*-\d+)\]/
const DONE_WHEN = /^[ \t]*(?:#+[ \t]*)?(?:\*\*)?done when(?:\*\*)?:?(?:\*\*)?[ \t]*/im
const HEADING = /^## ([A-Za-z][A-Za-z0-9]*-\d+) · /gm

const askOf = (body: string): { ask: string; doneWhen: string | null } => {
  const found = DONE_WHEN.exec(body)
  if (found === null) return { ask: body.trim(), doneWhen: null }
  return { ask: body.slice(0, found.index).trim(), doneWhen: body.slice(found.index + found[0].length).trim() }
}

const entryOf = (section: Collected): string => [
  `## ${section.id} · ${section.title}`,
  section.ask === "" ? "(The follow-up says no more than its title.)" : section.ask,
  `**Done when:** ${section.doneWhen ?? "the follow-up does not say; its title is the whole ask."}`,
].join("\n\n")

export const descriptionOf = (collected: readonly Collected[]): string => [
  "Follow-ups collected for one build: one commit each, its ticket in the commit's subject. Backlog keeps this list; each follow-up below is closed as a duplicate of this ticket.",
  ...collected.map(entryOf),
].join("\n\n")

/** The follow-ups a collecting ticket's description lists, in order. */
export const collectedIdsOf = (body: string): string[] => [...body.matchAll(HEADING)].map((found) => found[1]!)

const dayOf = (at: number): string => new Date(at).toISOString().slice(0, 10)

const counted = (days: readonly CollectedOn[], at: number, fromBatch: boolean): CollectedOn[] => {
  const day = dayOf(at)
  const today = days.find((each) => each.day === day) ?? { day, collected: 0, fromBatch: 0 }
  const kept = days.filter((each) => each.day !== day)
  return [...kept, { day, collected: today.collected + 1, fromBatch: today.fromBatch + (fromBatch ? 1 : 0) }].sort((a, b) => a.day.localeCompare(b.day)).slice(-DAYS_SHOWN)
}

export type QueueDraw = {
  collecting: { id: string; title: string; count: number; startAt: number; cap: number; openForMs: number; quietForMs: number } | null
  started: number
  days: readonly CollectedOn[]
  fromBatch: number
}

export const titleOf = (number: number) => `Follow-ups batch ${number}`

export const followUpQueueOf = (initial: QueueState, world: QueueWorld, settings: FollowUpQueueSettings) => {
  let state = initial
  const save = async (next: QueueState) => {
    state = next
    await world.save(state)
  }
  const isHeld = (id: string): boolean =>
    state.kept.includes(id) || (state.open?.collected.some((each) => each.id === id) ?? false) || state.started.some((batch) => batch.collected.some((each) => each.id === id) && !batch.left.includes(id))

  const open = async (): Promise<CollectingTicket> => {
    if (state.open !== null) return state.open
    const number = state.next
    const id = await world.create({ title: titleOf(number), body: descriptionOf([]), labels: [FOLLOW_UP_BATCH_LABEL] })
    const opened = { id, number, openedAt: world.now(), collected: [] }
    await save({ ...state, next: number + 1, open: opened, batches: [...state.batches, id] })
    return opened
  }

  const start = async (batch: CollectingTicket) => {
    const cycle = await world.currentCycle()
    if (cycle !== null) await world.update(batch.id, { cycle })
    await world.start(batch.id)
    await save({ ...state, open: null, started: [...state.started, { ...batch, startedAt: world.now(), skipped: [], left: [] }] })
  }

  const collectOne = async (ticket: Ticket) => {
    if (isHeld(ticket.id)) return
    if (state.open !== null && state.open.collected.length >= settings.cap) await start(state.open)
    const into = await open()
    const at = world.now()
    const fromBatch = state.batches.includes(FROM.exec(ticket.title)?.[1]?.toUpperCase() ?? "")
    const collected = [...into.collected, { id: ticket.id, title: ticket.title, ...askOf(ticket.body), at, fromBatch }]
    await save({ ...state, open: { ...into, collected }, days: counted(state.days, at, fromBatch) })
    await world.update(into.id, { body: descriptionOf(collected) })
    await world.update(ticket.id, { duplicate: into.id })
    await world.comment(ticket.id, `Duplicate of ${into.id}: collected into ${titleOf(into.number)}, which builds it as one commit among its follow-ups.`)
  }

  const reopen = (id: string) => world.update(id, { status: "triage" })

  const settle = async (batch: StartedBatch) => {
    const skipped = new Set(batch.skipped.map((each) => each.id))
    for (const each of batch.collected.filter((entry) => !skipped.has(entry.id) && !batch.left.includes(entry.id))) await world.update(each.id, { status: "done" })
    for (const each of batch.skipped) {
      await reopen(each.id)
      await world.comment(each.id, `${DECISIONS_FOR_BRIAN}: ${batch.id} skipped this follow-up because it needs a product decision. ${each.why}`)
    }
    const isCollecting = (id: string) => state.open?.collected.some((each) => each.id === id) ?? false
    for (const each of batch.collected.filter((entry) => batch.left.includes(entry.id) && !isCollecting(entry.id))) {
      await reopen(each.id)
      await collectOne(await world.read(each.id))
    }
    await save({ ...state, started: state.started.filter((each) => each.id !== batch.id), kept: [...new Set([...state.kept, ...skipped])] })
  }

  const settleMerged = async () => {
    for (const batch of state.started) {
      const ticket = await world.read(batch.id)
      if (ticket.status === "done" && ticket.duplicateOf === null && !/cancel/i.test(ticket.state)) await settle(batch)
    }
  }

  const startIfDue = async () => {
    if (state.open !== null && due.show(STARTS, { open: state.open, settings, now: world.now() }).value) await start(state.open)
  }

  return {
    state: () => state,
    isBatch: (id: string) => state.batches.includes(id.toUpperCase()),
    /** One pass: settle merged batches, collect at most `cap` of the follow-ups found, oldest first, then start the collecting ticket when it is due. */
    pass: async (candidates: readonly Candidate[]) => {
      await settleMerged()
      const found = [...candidates].filter((candidate) => isCollectable(candidate) && !isHeld(candidate.ticket.id)).sort((a, b) => numberOf(a.ticket.id) - numberOf(b.ticket.id))
      for (const candidate of found.slice(0, settings.cap)) await collectOne(candidate.ticket)
      await startIfDue()
    },
    /** What a builder said of a started batch: the follow-ups it skipped for a decision, and the ones it left for the next batch. */
    noteOutcome: async (id: string, skipped: readonly Skipped[], left: readonly string[]) => {
      const batch = state.started.find((each) => each.id === id.toUpperCase())
      if (batch === undefined) return
      const named = new Set(batch.collected.map((each) => each.id))
      const known = (ticket: string) => named.has(ticket.toUpperCase())
      const next = { ...batch, skipped: skipped.filter((each) => known(each.id)).map((each) => ({ ...each, id: each.id.toUpperCase() })), left: left.filter(known).map((ticket) => ticket.toUpperCase()) }
      await save({ ...state, started: state.started.map((each) => (each.id === batch.id ? next : each)) })
    },
    draw: (): QueueDraw => {
      const now = world.now()
      const { open: collecting } = state
      return {
        collecting: collecting === null ? null : { id: collecting.id, title: titleOf(collecting.number), count: collecting.collected.length, startAt: settings.startAt, cap: settings.cap, openForMs: now - collecting.openedAt, quietForMs: now - lastAddedAt(collecting) },
        started: state.started.length,
        days: state.days,
        fromBatch: state.days.reduce((sum, day) => sum + day.fromBatch, 0),
      }
    },
  }
}

export type FollowUpQueue = ReturnType<typeof followUpQueueOf>

const SKIPPED = /^\s*([A-Za-z][A-Za-z0-9]*-\d+)\s*[:—-]?\s*(.*)$/s
/** A builder's `skipped` line, "THE-7122: why it needs a decision", as the follow-up and why. */
export const skippedOf = (line: string): Skipped | null => {
  const found = SKIPPED.exec(line)
  return found === null ? null : { id: found[1]!.toUpperCase(), why: found[2]!.trim() }
}

const isText = (value: unknown): value is string => typeof value === "string"
const isCount = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)

const collectedOf = (value: unknown): Collected[] =>
  isRecord(value) && isText(value.id) && isText(value.title) && isText(value.ask) && (value.doneWhen === null || isText(value.doneWhen)) && isCount(value.at) && typeof value.fromBatch === "boolean"
    ? [{ id: value.id, title: value.title, ask: value.ask, doneWhen: value.doneWhen, at: value.at, fromBatch: value.fromBatch }]
    : []

const collectingOf = (value: unknown): CollectingTicket | null =>
  isRecord(value) && isText(value.id) && isCount(value.number) && isCount(value.openedAt) && Array.isArray(value.collected)
    ? { id: value.id, number: value.number, openedAt: value.openedAt, collected: value.collected.flatMap(collectedOf) }
    : null

const skippedEntryOf = (value: unknown): Skipped[] => (isRecord(value) && isText(value.id) && isText(value.why) ? [{ id: value.id, why: value.why }] : [])

const startedOf = (value: unknown): StartedBatch[] => {
  const batch = collectingOf(value)
  if (batch === null || !isRecord(value) || !isCount(value.startedAt)) return []
  return [{ ...batch, startedAt: value.startedAt, skipped: Array.isArray(value.skipped) ? value.skipped.flatMap(skippedEntryOf) : [], left: Array.isArray(value.left) ? value.left.filter(isText) : [] }]
}

const dayEntryOf = (value: unknown): CollectedOn[] =>
  isRecord(value) && isText(value.day) && isCount(value.collected) && isCount(value.fromBatch) ? [{ day: value.day, collected: value.collected, fromBatch: value.fromBatch }] : []

export const decodeQueue = (value: unknown): QueueState => {
  if (!isRecord(value)) return EMPTY_QUEUE
  return {
    next: isCount(value.next) ? value.next : 1,
    open: collectingOf(value.open),
    started: Array.isArray(value.started) ? value.started.flatMap(startedOf) : [],
    batches: Array.isArray(value.batches) ? value.batches.filter(isText) : [],
    kept: Array.isArray(value.kept) ? value.kept.filter(isText) : [],
    days: Array.isArray(value.days) ? value.days.flatMap(dayEntryOf) : [],
  }
}
