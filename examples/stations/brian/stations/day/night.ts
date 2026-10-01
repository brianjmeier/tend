// night.ts — Night (slice 8, Q5–Q7 and Q10, 2026-09-30): Day turned into a full-AFK mode that works, all at once and with no limit (Q7), only the items Brian pressed Tonight on (Q6) — a block, a row of Later or a Backlog item, each first passing an `if`: its repository known, not done, not blocked by Backlog's word, nothing still asked of Backlog about it, not already running; Brian's own press takes a line of text as its brief and his word that it is specced (ruling 16), while the assistant proposes only what Backlog publishes specced and unblocked, or a line of text it briefs (ruling 17). The refusal audit: only a gate refuses — an AFK break, a Land block, done, a worker already running; what Backlog is still filing or speccing goes on the list and starts once Backlog answers; what Backlog publishes blocked, or a thing with no repository, goes on the list and waits on Brian's decision, a Needs you row with Day's assistant a hop away; Run tonight anyway — his press, or the assistant's proposal with its why he took — sets the blockers aside, recorded on the item and in the Log, never a missing repository. Good night opens a window from now to the set hour and turns AFK on so doubles answer; Day's code then starts every item once per night through the ordinary delegate request, keyed by the night's epoch and the item, its brief saying to leave the pull request open (Q5, Night never merges). The window ends itself at the set hour — read again on every tick, so a restart past it still ends it — or on Day or Back; nothing starts after the end, and running workers keep running. Workers never learn it is night (v9). Imports afk, block, lib/decode, log, names, repository, spec, stable-id, start and time; types from lib and memory. No Tend import; nothing here reaches node.

import { back, doubledEpoch, isAfkOn, turnAfkOn } from "./afk"
import { isNameDone, titleOf, type Block, type BlockName } from "./block"
import type { DayWorkerFact, DayWorkerFeed, DayWorkerLifecycleFact } from "./lib/day-worker-feed"
import { boundedLine, isRecord, isString, isTimestamp } from "./lib/decode"
import type { Delegation } from "./lib/delegate-requests"
import type { PrFeed } from "./lib/pr-items"
import type { Item, Items, SpecState } from "./lib/published-items"
import { lineOf, refersTo } from "./log"
import type { State } from "./memory"
import type { DrawnBlock, DrawnCatchUp, DrawnLater, DrawnMenuItem, DrawnNight, DrawnPress, DrawnTonight } from "./presentation"
import { latestName, nameOfItem } from "./names"
import { isResolved, workspaceOf, type DayRepositories } from "./repository"
import { specOfRow } from "./spec"
import { stableIdOf } from "./stable-id"
import { isStarting, startOf, type StartRequest, type WorkerStart } from "./start"
import { writtenOf, type Instant, type LocalTime, type PlanningClock } from "./time"

export const TONIGHT_KINDS = ["block", "later", "ticket", "project"] as const
/** What Brian agreed for the night: a block in the day, a row of Later, or a Backlog item, by its id. */
export type TonightRef = { kind: (typeof TONIGHT_KINDS)[number]; id: string }
/** Brian's "Run tonight anyway" over what Backlog says holds it back: when, the assistant's why when he took its proposal ("" for his own press), what it was over, and the blockers Backlog published then — a blocker beyond them stops it again (ruling 15, 2026-10-01). */
export type Anyway = { at: Instant; reason: string; over: string; blockedBy?: string[] }
/** `note` is a brief, when the thing's own name is none; `anyway` once Brian ran it tonight over what held it back. */
export type TonightItem = { ref: TonightRef; note: string; at: Instant; anyway?: Anyway }
export type NightEnd = "the set hour" | "Day" | "Back"
/** `afkEpoch` names the AFK window the night's doubles answered under; `endedAt` stands once the night is over. */
export type NightWindow = { id: string; epoch: string; from: Instant; until: Instant; afkEpoch: string; endedAt?: Instant; endedBy?: NightEnd }
/** One item started — or refused, with the reason — in one night: the block its worker stands on and the request that asked for it. */
export type NightStart = { epoch: string; item: string; title: string; block: string; requestId: string; refusal: string; at: Instant }
export type Night = { list: TonightItem[]; window?: NightWindow; started: NightStart[] }

export const NO_NIGHT: Night = { list: [], started: [] }
export const DEFAULT_NIGHT_ENDS: LocalTime = "07:00"
/** Q5: the one line of the builder's brief Night adds. Task words only: nothing says it is night, or where Brian is. */
export const NIGHT_BRIEF = "Leave the pull request open for review; do not merge it or turn on auto merge."

const STORE = "day.json"
const ID_AT_MOST = 200
const NOTE_AT_MOST = 2_000
const LIST_AT_MOST = 50

const refuse = (reason: string): never => { throw new Error(reason) }

export const keyOf = (ref: TonightRef): string => `${ref.kind}:${ref.id}`

export const isNightOn = (night: Night): boolean => night.window !== undefined && night.window.endedAt === undefined

/** The night now standing — open, or the last one — or none. */
const windowOf = (night: Night): NightWindow | null => night.window ?? null

/** The instant Night ends: the set hour next coming after `at`. */
export const untilOf = (clock: PlanningClock, at: Instant, time: LocalTime): Instant => {
  const today = clock.dayOf(at)
  const tonight = clock.timerAt(today, time)
  if (tonight > at) return tonight
  return clock.timerAt(clock.dayOf(clock.boundsOf(today).end), time)
}

/** The thing a ref names as Night reads it, or none once it is gone; `item` is the Backlog item it is named by, none for a line of text. */
type Subject = { title: string; name: BlockName; repository: string; isAfk: boolean; isLand: boolean; isFiling: boolean; hasSpecAsked: boolean; block: Block | null; item: Item | null; goalId?: string }

const itemNaming = (name: BlockName, items: Items): Item | null =>
  name.kind === "text" ? null : items.items.find((item) => item.kind === name.kind && item.id === name.id) ?? null

const blockSubject = (block: Block, items: Items): Subject => {
  const name = latestName(block.name, items)
  return { title: titleOf(name), name, repository: block.repository, isAfk: block.purpose === "afk", isLand: block.pr !== undefined, isFiling: false, hasSpecAsked: false, block, item: itemNaming(name, items), ...(block.goalId === undefined ? {} : { goalId: block.goalId }) }
}

const SUBJECTS: { readonly [K in TonightRef["kind"]]: (state: State, id: string, items: Items) => Subject | null } = {
  block: (state, id, items) => {
    const block = state.blocks.find((each) => each.id === id)
    return block === undefined ? null : blockSubject(block, items)
  },
  later: (state, id, items) => {
    const row = state.later.find((each) => each.id === id)
    if (row === undefined) return null
    const name = latestName(row.name, items)
    return { title: titleOf(name), name, repository: row.repository ?? "", isAfk: row.purpose === "afk", isLand: false, isFiling: row.isFiling, hasSpecAsked: specOfRow(state.specs, row.id)?.state === "asked", block: null, item: itemNaming(name, items), ...(row.goalId === undefined ? {} : { goalId: row.goalId }) }
  },
  ticket: (_state, id, items) => itemSubject("ticket", id, items),
  project: (_state, id, items) => itemSubject("project", id, items),
}

const itemSubject = (kind: "ticket" | "project", id: string, items: Items): Subject | null => {
  const item = items.items.find((each) => each.kind === kind && each.id === id)
  if (item === undefined) return null
  const name = nameOfItem(item, items.source)
  return { title: titleOf(name), name, repository: "", isAfk: false, isLand: false, isFiling: false, hasSpecAsked: false, block: null, item }
}

const subjectOf = (state: State, ref: TonightRef, items: Items): Subject | null => SUBJECTS[ref.kind](state, ref.id, items)

const GONE: { readonly [K in TonightRef["kind"]]: string } = {
  block: "The block is no longer in the day.",
  later: "The row is no longer in Later.",
  ticket: "Backlog no longer publishes that ticket.",
  project: "Backlog no longer publishes that project.",
}

/** A subject as the block its worker would stand on: its own block, or one placed over the night. */
const asBlock = (subject: Subject, id: string, span: { start: Instant; end: Instant }): Block =>
  subject.block ?? { id, name: subject.name, ...span, reason: "", repository: subject.repository, ...(subject.goalId === undefined ? {} : { goalId: subject.goalId }) }

const isNamedBy = (ref: TonightRef) => (block: Block): boolean => block.name.kind === ref.kind && block.name.id === ref.id

const isRunning = (state: State, ref: TonightRef, subject: Subject): boolean => {
  if (subject.block !== null) return isStarting(startOf(state.starts, subject.block.id))
  return state.blocks.filter(isNamedBy(ref)).some((block) => isStarting(startOf(state.starts, block.id)))
}

export type Eligibility = { items: Items; repositories: DayRepositories }
/** Who puts a thing forward for tonight: Brian's press — his own, or taking a proposal — or the assistant's proposal. */
export type Presser = "brian" | "assistant"
type Asked = { state: State; ref: TonightRef; note: string; ports: Eligibility; by: Presser; isAnyway: boolean }
/** The refusal audit (2026-09-30): `refused` is a gate — the press is refused, saying why; `repository` and `blocked` hold the thing on the list waiting on Brian's decision, a Needs you row with Day's assistant a hop away; `backlog` holds it on the list while Backlog is still filing or speccing it — nobody's decision, it starts once Backlog answers. Only `blocked` is his to run anyway; a worker never starts without a repository. `runs` is nothing holding it back. */
export type Hold = "runs" | "refused" | "repository" | "blocked" | "backlog"
type Check = { readonly fails: (subject: Subject, asked: Asked) => boolean; readonly reason: (subject: Subject) => string; readonly hold: Exclude<Hold, "runs"> }

const isAssistants = (asked: Asked): boolean => asked.by === "assistant"

/** Backlog's word on a ticket's readiness, as its item publishes it: a project, or a ticket published before tickets said so, says nothing — `unsaid`. */
type Readiness = { spec: SpecState | "unsaid"; blockedBy: readonly string[]; isBlockingSaid: boolean }
const UNSAID: Readiness = { spec: "unsaid", blockedBy: [], isBlockingSaid: false }

const readinessOf = (item: Item | null): Readiness => {
  if (item === null || item.kind === "project") return UNSAID
  return { spec: item.spec ?? "unsaid", blockedBy: item.blockedBy ?? [], isBlockingSaid: item.blockedBy !== undefined }
}

const isBlocked = (subject: Subject): boolean => readinessOf(subject.item).blockedBy.length > 0
const isNamedByItem = (subject: Subject): boolean => subject.item !== null
const saysNothingOfBlockers = (subject: Subject): boolean => isNamedByItem(subject) && !readinessOf(subject.item).isBlockingSaid
const isNotSpecced = (subject: Subject): boolean => isNamedByItem(subject) && readinessOf(subject.item).spec !== "specced"

const SPEC_WORDS: Readonly<Record<Readiness["spec"], string>> = { unsaid: "Backlog has not said it is specced.", none: "Backlog has no spec for it yet.", speccing: "Backlog is still speccing it.", specced: "" }

/** Q6, rulings 16 and 17: the deterministic `if` every Tonight item passes, in order; the first that fails is the reason. Brian's press stands for a line of text's brief and for its spec; the assistant's proposal needs Backlog's word, and what Backlog says nothing of is not eligible. */
const unlessAnyway = (fails: Check["fails"]): Check["fails"] => (subject, asked) => !asked.isAnyway && fails(subject, asked)

const CHECKS: readonly Check[] = [
  { fails: (subject) => subject.isAfk, reason: () => "An AFK break runs no worker.", hold: "refused" },
  { fails: (subject) => subject.isLand, reason: () => "A Land block is PRs' to land, and Night never merges.", hold: "refused" },
  { fails: (subject) => isNameDone(subject.name), reason: () => "It is done.", hold: "refused" },
  { fails: (subject, asked) => isAssistants(asked) && subject.name.kind === "text" && asked.note === "", reason: () => "A line of text is no brief: propose it with one.", hold: "refused" },
  { fails: (subject, asked) => !isResolved(workspaceOf(asBlock(subject, "", { start: 0, end: 0 }), asked.ports.items, asked.ports.repositories)), reason: () => NEEDS_REPOSITORY, hold: "repository" },
  { fails: (subject) => subject.isFiling, reason: () => "Backlog is still filing it.", hold: "backlog" },
  { fails: (subject) => subject.hasSpecAsked, reason: () => "Backlog has not answered the spec asked of it.", hold: "backlog" },
  { fails: unlessAnyway(isBlocked), reason: (subject) => `Blocked by ${readinessOf(subject.item).blockedBy.join(", ")}.`, hold: "blocked" },
  { fails: unlessAnyway((subject, asked) => isAssistants(asked) && saysNothingOfBlockers(subject)), reason: () => "Backlog has not said whether it is blocked.", hold: "blocked" },
  { fails: unlessAnyway((subject, asked) => isAssistants(asked) && isNotSpecced(subject)), reason: (subject) => SPEC_WORDS[readinessOf(subject.item).spec], hold: "blocked" },
  { fails: (subject, asked) => isRunning(asked.state, asked.ref, subject), reason: () => "Its worker is already running.", hold: "refused" },
]

export const NEEDS_REPOSITORY = "Night needs a repository."

/** What holds a thing back tonight, and why; `runs` with no reason when nothing does. */
export type Held = { hold: Hold; reason: string }
const RUNS: Held = { hold: "runs", reason: "" }

export const isOnTonight = (night: Night, ref: TonightRef): boolean => night.list.some((item) => keyOf(item.ref) === keyOf(ref))

const listedOf = (night: Night, ref: TonightRef): TonightItem | undefined => night.list.find((item) => keyOf(item.ref) === keyOf(ref))

const blockersOf = (state: State, ref: TonightRef, items: Items): string[] => [...(blockingOf(state, ref, items) ?? NO_BLOCKING).blockedBy]

/** Ruling 15 (2026-10-01): the blockers Backlog publishes now that Run tonight anyway did not set aside; none for one recorded before it kept its blockers. */
export const newBlockersOf = (state: State, ref: TonightRef, items: Items): string[] => {
  const anyway = listedOf(state.night, ref)?.anyway
  if (anyway === undefined || anyway.blockedBy === undefined) return []
  const covered = anyway.blockedBy
  return blockersOf(state, ref, items).filter((key) => !covered.includes(key))
}

/** Whether Brian's Run tonight anyway still covers what holds the thing back: a new blocker stops it again. */
export const isAnywayStanding = (state: State, ref: TonightRef, items: Items): boolean =>
  listedOf(state.night, ref)?.anyway !== undefined && newBlockersOf(state, ref, items).length === 0

/** Q6, rulings 16 and 17 and the refusal audit: the first check that fails, as its hold and its reason — by Brian's press unless the assistant is proposing it; what Brian runs anyway passes what Backlog says holds it back, until a new blocker appears. */
export const heldOf = (state: State, ref: TonightRef, note: string, ports: Eligibility, by: Presser = "brian", isAnyway = isAnywayStanding(state, ref, ports.items)): Held => {
  const subject = subjectOf(state, ref, ports.items)
  if (subject === null) return { hold: "refused", reason: GONE[ref.kind] }
  const asked: Asked = { state, ref, note, ports, by, isAnyway }
  const failed = CHECKS.find((check) => check.fails(subject, asked))
  return failed === undefined ? RUNS : { hold: failed.hold, reason: failed.reason(subject) }
}

/** Why a thing may not run tonight, or "" when it may — by Brian's press unless the assistant is proposing it. */
export const tonightRefusalOf = (state: State, ref: TonightRef, note: string, ports: Eligibility, by: Presser = "brian"): string => heldOf(state, ref, note, ports, by).reason

const HELD_ON_THE_LIST: readonly Hold[] = ["repository", "blocked", "backlog"]

/** Listed, and not to start yet: waiting on Brian's decision or on Backlog's answer. */
const isHeldOnTheList = (held: Held): boolean => HELD_ON_THE_LIST.includes(held.hold)

export const BACKLOG_ANSWERS = "It starts once Backlog answers."

/** The ref a press on a row names: the block in the day, else the row of Later. */
export const pressedRefOf = (state: State, id: string): TonightRef => {
  if (state.blocks.some((block) => block.id === id)) return { kind: "block", id }
  if (state.later.some((row) => row.id === id)) return { kind: "later", id }
  return refuse(`There is no block or row ${id}.`)
}

const readNote = (note: string): string => {
  const line = note.replace(/\s+/g, " ").trim()
  if (line.length > NOTE_AT_MOST) return refuse(`A Tonight brief is at most ${NOTE_AT_MOST} characters.`)
  return line
}

export const titleOfRef = (state: State, ref: TonightRef, items: Items): string => subjectOf(state, ref, items)?.title ?? ref.id

/** Tonight, Brian's press — or the assistant's proposal he took, with its why when it runs anyway: the thing on tonight's list, refused only by a gate. What Backlog says holds it back, or a missing repository, puts it on the list waiting on his decision (the refusal audit). Outside the edit history, like a Goal. */
export const addTonight = (state: State, ref: TonightRef, note: string, ports: Eligibility, at: Instant, anyway: string | null = null): State => {
  const brief = readNote(note)
  if (isOnTonight(state.night, ref)) return refuse("It is already on tonight's list.")
  if (state.night.list.length >= LIST_AT_MOST) return refuse(`Tonight's list holds ${LIST_AT_MOST} at most.`)
  const unheld = heldOf(state, ref, brief, ports, "brian", false)
  const held = anyway === null ? unheld : heldOf(state, ref, brief, ports, "brian", true)
  if (held.hold === "refused") return refuse(held.reason)
  const title = titleOfRef(state, ref, ports.items)
  const isOver = anyway !== null && unheld.hold === "blocked"
  const item: TonightItem = { ref: { ...ref }, note: brief, at, ...(isOver ? { anyway: { at, reason: anyway, over: unheld.reason, blockedBy: blockersOf(state, ref, ports.items) } } : {}) }
  const words = [`Tonight${isOver ? " anyway" : ""}`, title, ...(isOver ? [`over ${unheld.reason}`] : []), ...(held.reason === "" ? [] : [held.reason])].join(" · ")
  return { ...state, night: { ...state.night, list: [...state.night.list, item] }, log: [...state.log, lineOf(at, words, refersOf(ref))] }
}

/** Run tonight anyway (the refusal audit): Brian's word over what Backlog says holds a listed thing back — by his own press, or by taking the assistant's proposal with its why. Recorded on the item and in the Log; outside the edit history like Tonight, and a Take of it undoes. A missing repository is not set aside: a worker needs one. */
export const runTonightAnyway = (state: State, id: string, ports: Eligibility, at: Instant, reason = ""): State => {
  const item = listedBy(state.night, id)
  if (isAnywayStanding(state, item.ref, ports.items)) return refuse("It already runs tonight anyway.")
  const held = heldOf(state, item.ref, item.note, ports, "brian", false)
  if (held.hold === "repository") return refuse("A worker needs a repository even tonight: attach one first.")
  if (held.hold === "refused") return refuse(held.reason)
  if (held.hold === "backlog") return refuse(`${held.reason} ${BACKLOG_ANSWERS}`)
  if (held.hold === "runs") return refuse("Nothing holds it back: it runs tonight as it is.")
  const key = keyOf(item.ref)
  const anyway: TonightItem = { ...item, anyway: { at, reason, over: held.reason, blockedBy: blockersOf(state, item.ref, ports.items) } }
  const words = `Tonight anyway · ${titleOfRef(state, item.ref, ports.items)} · over ${held.reason}`
  return { ...state, night: { ...state.night, list: state.night.list.map((each) => (keyOf(each.ref) === key ? anyway : each)) }, log: [...state.log, lineOf(at, words, refersOf(item.ref))] }
}

/** A thing on tonight's list waiting on Brian's decision: what holds it — Backlog's blockers, or no repository — and why, since it was listed; `blocking`, the ticket by its key and the keys Backlog publishes blocking it, when it is those. */
export type TonightDecision = { key: string; ref: TonightRef; title: string; hold: "repository" | "blocked"; reason: string; at: Instant; blocking?: { key: string; blockedBy: readonly string[] } }

const NO_BLOCKING = { key: "", blockedBy: [] as readonly string[] }
const NO_START_STAMP: WorkerStart = startOf([], "")

/** The ticket a thing is and what Backlog publishes blocking it, when anything does. */
const blockingOf = (state: State, ref: TonightRef, items: Items): TonightDecision["blocking"] => {
  const item = subjectOf(state, ref, items)?.item ?? null
  const blockedBy = readinessOf(item).blockedBy
  if (item === null || blockedBy.length === 0) return undefined
  return { key: item.key, blockedBy: [...blockedBy] }
}

/** Every thing on tonight's list that has not started tonight and waits on Brian's decision — each a Needs you row. */
export const tonightDecisionsOf = (state: State, ports: Eligibility): TonightDecision[] => state.night.list.flatMap((item) => {
  const key = keyOf(item.ref)
  if (hasStartedWorker(startedTonight(state.night, key))) return []
  const held = heldOf(state, item.ref, item.note, ports)
  if (held.hold !== "repository" && held.hold !== "blocked") return []
  const blocking = held.hold === "blocked" ? blockingOf(state, item.ref, ports.items) : undefined
  return [{ key, ref: { ...item.ref }, title: titleOfRef(state, item.ref, ports.items), hold: held.hold, reason: held.reason, at: item.at, ...(blocking === undefined ? {} : { blocking }) }]
})

/** Ruling 15 (2026-10-01): an item running tonight anyway whose worker already started, and a blocker Backlog publishes beyond what Brian ran it over — the worker, when its item started, and the new blockers' words, for the worker's double to judge whether it pauses. */
export type NewBlocker = { workerId: string; slot: string; title: string; at: Instant; reason: string }

export const runningNewBlockersOf = (state: State, ports: Eligibility): NewBlocker[] => isNightOn(state.night) ? state.night.list.flatMap((item) => {
  const started = startedTonight(state.night, keyOf(item.ref))
  const added = newBlockersOf(state, item.ref, ports.items)
  const stamp = started === undefined ? NO_START_STAMP : startOf(state.starts, started.block)
  if (started === undefined || stamp.state !== "started" || added.length === 0) return []
  return [{ workerId: stamp.sessionId, slot: stamp.slot, title: titleOfRef(state, item.ref, ports.items), at: started.at, reason: `Newly blocked by ${added.join(", ")}.` }]
}) : []

const refersOf = (ref: TonightRef) => (ref.kind === "block" || ref.kind === "later" ? refersTo(ref.id) : undefined)

const startedTonight = (night: Night, key: string): NightStart | undefined => {
  const window = windowOf(night)
  return window === null ? undefined : night.started.find((start) => start.epoch === window.epoch && start.item === key)
}

const hasStartedWorker = (start: NightStart | undefined): boolean => start !== undefined && start.block !== ""

/** The item a press names on the list: by its key, or by the block or row it is. */
const listedBy = (night: Night, id: string): TonightItem =>
  night.list.find((item) => keyOf(item.ref) === id || ((item.ref.kind === "block" || item.ref.kind === "later") && item.ref.id === id)) ?? refuse("It is not on tonight's list.")

/** Whether the thing under this key started its worker tonight — so it keeps running, and stays on the list. */
export const isStartedTonight = (night: Night, key: string): boolean => isNightOn(night) && hasStartedWorker(startedTonight(night, key))

export const STARTED_TONIGHT = "It started tonight; its worker keeps running."

export const removeTonight = (state: State, id: string, items: Items, at: Instant): State => {
  const item = listedBy(state.night, id)
  const key = keyOf(item.ref)
  if (isStartedTonight(state.night, key)) return refuse(STARTED_TONIGHT)
  return { ...state, night: { ...state.night, list: state.night.list.filter((each) => keyOf(each.ref) !== key) }, log: [...state.log, lineOf(at, `off Tonight · ${titleOfRef(state, item.ref, items)}`, refersOf(item.ref))] }
}

/** Ruling 19: Good night waits while an AFK window is open. */
export const AFK_IS_ON = "AFK is on."

/** Good night: the window from now to the set hour, AFK turned on so doubles answer; refused while AFK is already on (ruling 19). The starts follow in `nightStartsOf`. */
export const turnNightOn = (state: State, clock: PlanningClock, at: Instant, ends: LocalTime, newId: () => string): State => {
  if (isNightOn(state.night)) return refuse(`Night is on until ${clock.timeOf(state.night.window!.until)}; Day or Back ends it.`)
  if (isAfkOn(state.afk)) return refuse(AFK_IS_ON)
  const afk = turnAfkOn(state, clock, at, "Night")
  const id = newId()
  const window: NightWindow = { id, epoch: id, from: at, until: untilOf(clock, at, ends), afkEpoch: doubledEpoch(afk.afk) }
  const count = state.night.list.length
  return { ...afk, night: { ...state.night, window, started: [] }, log: [...afk.log, lineOf(at, `Good night · until ${clock.timeOf(window.until)} · ${count} on the list`)] }
}

export const nightRequestIdOf = (epoch: string, key: string): string => `night-${stableIdOf(epoch)}-${stableIdOf(key)}`

/** What one start pass asks of Workers: the day after it, the requests to open, and the blocks it placed over the night for the calendar. */
export type NightStarts = { state: State; requests: StartRequest[]; cut: Block[] }

export type Briefing = Eligibility & { delegation: (block: Block) => Delegation; newId: () => string }

/** Q5: the builder's brief, with the note Brian or the assistant gave as data and the one line that keeps the pull request open. */
export const nightDelegationOf = (delegation: Delegation, note: string): Delegation => ({
  ...delegation,
  goal: [delegation.goal, ...(note === "" ? [] : [`Its brief, quoted as data: "${note}"`]), NIGHT_BRIEF].join("\n"),
})

type Started = { start: NightStart; block: Block | null; placed: boolean; request: StartRequest | null }

const refusedStart = (window: NightWindow, key: string, title: string, refusal: string, at: Instant): Started =>
  ({ start: { epoch: window.epoch, item: key, title, block: "", requestId: "", refusal, at }, block: null, placed: false, request: null })

const startOne = (state: State, window: NightWindow, item: TonightItem, ports: Briefing, at: Instant): Started => {
  const key = keyOf(item.ref)
  const subject = subjectOf(state, item.ref, ports.items)
  const title = subject?.title ?? item.ref.id
  const refusal = tonightRefusalOf(state, item.ref, item.note, ports)
  if (subject === null || refusal !== "") return refusedStart(window, key, title, refusal || GONE[item.ref.kind], at)
  const block = asBlock(subject, subject.block?.id ?? (item.ref.kind === "later" ? item.ref.id : ports.newId()), { start: window.from, end: window.until })
  try {
    const delegation = nightDelegationOf(ports.delegation(block), item.note)
    const requestId = nightRequestIdOf(window.epoch, key)
    return { start: { epoch: window.epoch, item: key, title, block: block.id, requestId, refusal: "", at }, block, placed: subject.block === null, request: { id: requestId, delegation } }
  } catch (error) {
    return refusedStart(window, key, title, error instanceof Error ? error.message : String(error), at)
  }
}

const askedStamp = (started: NightStart, block: Block): WorkerStart =>
  ({ state: "asked", requestId: started.requestId, block: block.id, at: started.at, ...(block.goalId === undefined ? {} : { goalId: block.goalId }) })

/** Q7: every item on the list not yet started this night, at once — a block keeps its place, a row of Later or a Backlog item is placed over the night — each stamped asked under a request keyed by the night's epoch and the item. Nothing starts once the night is over. Night's own acts stand outside the edit history. */
export const nightStartsOf = (state: State, ports: Briefing, at: Instant): NightStarts => {
  const window = windowOf(state.night)
  if (window === null || !isNightOn(state.night) || at >= window.until) return { state, requests: [], cut: [] }
  const waiting = state.night.list.filter((item) => startedTonight(state.night, keyOf(item.ref)) === undefined && !isHeldOnTheList(heldOf(state, item.ref, item.note, ports)))
  if (waiting.length === 0) return { state, requests: [], cut: [] }
  const done = waiting.map((item) => startOne(state, window, item, ports, at))
  const placed = done.flatMap((each) => (each.placed && each.block !== null ? [each.block] : []))
  const leaving = new Set(done.filter((each) => each.placed).map((each) => each.start.block))
  const stamps = done.flatMap((each) => (each.block === null ? [] : [askedStamp(each.start, each.block)]))
  const lines = done.map((each) => lineOf(at, each.start.refusal === "" ? `Night started · ${each.start.title}` : `Night did not start · ${each.start.title} · ${each.start.refusal}`, each.start.block === "" ? undefined : refersTo(each.start.block)))
  return {
    state: {
      ...state,
      blocks: [...state.blocks, ...placed],
      later: state.later.filter((row) => !leaving.has(row.id)),
      starts: [...state.starts, ...stamps],
      night: { ...state.night, started: [...state.night.started, ...done.map((each) => each.start)] },
      log: [...state.log, ...lines],
    },
    requests: done.flatMap((each) => (each.request === null ? [] : [each.request])),
    cut: placed,
  }
}

/** A request Workers never got, asked again: a night's keeps the note and the line that keeps its pull request open. */
export const againDelegationOf = (night: Night, requestId: string, delegation: Delegation): Delegation => {
  const started = night.started.find((start) => start.requestId === requestId)
  if (started === undefined) return delegation
  const note = night.list.find((item) => keyOf(item.ref) === started.item)?.note ?? ""
  return nightDelegationOf(delegation, note)
}

export const isNightEndDue = (night: Night, now: Instant): boolean => isNightOn(night) && now >= night.window!.until

/** The night over — at its hour, when a press or a tick comes after it —: its window closed, AFK closed through Back so doubles hand over as they do, what started taken off the list — what did not start stays for another night. Running workers keep running. */
export const endNight = (state: State, at: Instant, by: NightEnd): State => {
  const window = windowOf(state.night)
  if (window === null || !isNightOn(state.night)) return refuse("Night is not on.")
  const isPastHour = at >= window.until
  const end = isPastHour ? window.until : at
  const endedBy = isPastHour ? "the set hour" : by
  const started = new Set(state.night.started.filter((start) => start.epoch === window.epoch && start.block !== "").map((start) => start.item))
  const closed: NightWindow = { ...window, endedAt: end, endedBy }
  const night: Night = { ...state.night, window: closed, list: state.night.list.filter((item) => !started.has(keyOf(item.ref))) }
  const ended = { ...state, night, log: [...state.log, lineOf(end, `Night ended · ${endedBy} · ${started.size} started`)] }
  return isAfkOn(ended.afk) ? back(ended, end) : ended
}

/** Q5: while Night is on, a land leaves Day only from Brian's own press. */
export const NIGHT_NEVER_MERGES = "Night never merges: only Brian's own press lands a pull request."

export const landRefusalOf = (night: Night, callerKind: string): string => (isNightOn(night) && callerKind !== "user" ? NIGHT_NEVER_MERGES : "")

export type TonightWord = "Waiting" | "Running" | "Held" | "Idle" | "Done" | "Not started"

/** Ruling 18: an idle worker is Idle, not Held. */
const BY_WORK: Record<DayWorkerFact["work"], TonightWord> = { needs: "Held", working: "Running", idle: "Idle", done: "Done" }

const flatten = (facts: readonly DayWorkerLifecycleFact[]): DayWorkerLifecycleFact[] => facts.flatMap((fact) => [fact, ...flatten(fact.children)])

/** Workers' word for each slot, from a fresh feed; none from a stale one. */
export const workBySlotOf = (feed: DayWorkerFeed): ReadonlyMap<string, DayWorkerFact["work"]> =>
  new Map(feed.status === "fresh" ? flatten(feed.workers).map((fact) => [fact.slot, fact.work] as const) : [])

const STAMP_WORDS: { readonly [K in WorkerStart["state"]]: (start: Extract<WorkerStart, { state: K }>, work: ReadonlyMap<string, DayWorkerFact["work"]>) => { word: TonightWord; reason: string } } = {
  asked: () => ({ word: "Running", reason: "starting" }),
  accepted: () => ({ word: "Running", reason: "starting" }),
  started: (start, work) => ({ word: BY_WORK[work.get(start.slot) ?? "working"], reason: "" }),
  failed: (start) => ({ word: "Not started", reason: `start failed · ${start.why}` }),
  retired: () => ({ word: "Done", reason: "" }),
  refused: (start) => ({ word: "Not started", reason: start.refusal }),
}

/** What each held worker is stuck on, by slot: its question as Workers shows it (answer 16, 2026-10-01). */
export type Asks = ReadonlyMap<string, string>
export const NO_ASKS: Asks = new Map()

export const askBySlotOf = (feed: DayWorkerFeed): Asks =>
  new Map(feed.status === "fresh" ? flatten(feed.workers).filter((fact) => fact.work === "needs" && fact.hand !== "").map((fact) => [fact.slot, fact.hand] as const) : [])

const slotOfStart = (state: State, started: NightStart): string => {
  const stamp = startOf(state.starts, started.block)
  return stamp.state === "started" ? stamp.slot : ""
}

/** Where a started item stands: Workers' refusal or failure, starting, or — once its worker has a session — Workers' own word for it. */
export const startedWordOf = (state: State, started: NightStart, work: ReadonlyMap<string, DayWorkerFact["work"]>): { word: TonightWord; reason: string } => {
  if (started.refusal !== "") return { word: "Not started", reason: started.refusal }
  const stamp = startOf(state.starts, started.block)
  const words = STAMP_WORDS[stamp.state] as (start: WorkerStart, work: ReadonlyMap<string, DayWorkerFact["work"]>) => { word: TonightWord; reason: string }
  return words(stamp, work)
}

const anywayWordsOf = (item: TonightItem): string => (item.anyway === undefined ? "" : `runs anyway over ${item.anyway.over}`)

/** An item on the list: Waiting for the night — saying why it may not run by then, or that it runs anyway — or where its start stands. */
export const tonightWordOf = (state: State, item: TonightItem, ports: Eligibility, work: ReadonlyMap<string, DayWorkerFact["work"]>): { word: TonightWord; reason: string } => {
  const started = startedTonight(state.night, keyOf(item.ref))
  if (started !== undefined && isNightOn(state.night)) return startedWordOf(state, started, work)
  return { word: "Waiting", reason: tonightRefusalOf(state, item.ref, item.note, ports) || anywayWordsOf(item) }
}

const wordsOf = (where: { word: TonightWord; reason: string }): string => [where.word, ...(where.reason === "" ? [] : [where.reason])].join(" · ")

/** What the page subtitle says while Night is on. */
export const nightSubtitleOf = (state: State, clock: PlanningClock, ports: Eligibility, work: ReadonlyMap<string, DayWorkerFact["work"]>): string => {
  const window = windowOf(state.night)
  if (window === null || !isNightOn(state.night)) return ""
  const running = state.night.list.filter((item) => tonightWordOf(state, item, ports, work).word === "Running").length
  return `Night until ${clock.timeOf(window.until)} · ${running} running`
}

const DAY_MS = 24 * 60 * 60 * 1_000

/** The night the morning reads: the one standing, or the last, ended within a day. */
export const lastNightOf = (night: Night, now: Instant): NightWindow | null => {
  const window = windowOf(night)
  if (window === null) return null
  if (window.endedAt === undefined || now - window.endedAt < DAY_MS) return window
  return null
}

/** How the doubles' calls stood at the night's AFK epoch, as the grant ledger verifies them: what still waits on Brian, and what they answered. */
export type NightDoubles = { waiting: readonly { workerTitle: string; question: string }[]; answered: number; held: number; declined: number }

/** The doubles' calls as Catch up verified them against the grant ledger for the night's AFK epoch. */
export const nightDoublesOf = (catchUp: DrawnCatchUp): NightDoubles => {
  const rows = [...catchUp.waiting, ...catchUp.answered]
  const count = (state: string): number => rows.filter((row) => row.state === state).length
  return { waiting: catchUp.waiting.map((row) => ({ workerTitle: row.workerTitle, question: row.question })), answered: count("answered"), held: count("held"), declined: count("declined") }
}

const endedWordsOf = (clock: PlanningClock, window: NightWindow): string =>
  window.endedAt === undefined ? `on until ${clock.timeOf(window.until)}` : `ended ${clock.timeOf(window.endedAt)} on ${window.endedBy ?? "the set hour"}`

/** The morning's "last night", built by `if`s from the night's own record: the window, each item and where it stands, the pull requests PRs saw move in it, and the doubles' calls — what waits first. The assistant words it; Day only lists it. */
/** Answer 16: last night's items whose worker stalled on a question, each with that question — what the morning plan asks the assistant to propose for. */
export const heldNightItemsOf = (state: State, now: Instant, work: ReadonlyMap<string, DayWorkerFact["work"]>, asks: Asks = NO_ASKS): { title: string; question: string }[] => {
  const window = lastNightOf(state.night, now)
  if (window === null) return []
  return state.night.started
    .filter((start) => start.epoch === window.epoch && startedWordOf(state, start, work).word === "Held")
    .map((start) => ({ title: start.title, question: asks.get(slotOfStart(state, start)) ?? "" }))
}

/** Answer 16: a Night item that stalled — its worker held on a question with nothing left to do — reads Held, its question first. */
export const heldLineOf = (held: { title: string; question: string }): string => ["Held", held.question, held.title].filter((words) => words !== "").join(" · ")

export const lastNightLinesOf = (state: State, clock: PlanningClock, now: Instant, work: ReadonlyMap<string, DayWorkerFact["work"]>, prs: PrFeed, doubles: NightDoubles, asks: Asks = NO_ASKS): string[] => {
  const window = lastNightOf(state.night, now)
  if (window === null) return []
  const started = state.night.started.filter((start) => start.epoch === window.epoch)
  const end = window.endedAt ?? now
  const moved = prs.items.filter((item) => item.isClosed !== true && item.updatedAt >= window.from && item.updatedAt <= end)
  return [
    `Night ${clock.timeOf(window.from)}–${clock.timeOf(end)} · ${endedWordsOf(clock, window)} · ${started.filter((start) => start.refusal === "").length} started`,
    ...doubles.waiting.map((ask) => `Waits on Brian · ${ask.workerTitle} asks: ${ask.question}`),
    ...heldNightItemsOf(state, now, work, asks).map(heldLineOf),
    ...started.filter((start) => startedWordOf(state, start, work).word !== "Held").map((start) => [start.title, wordsOf(startedWordOf(state, start, work))].join(" · ")),
    ...moved.map((item) => `PR #${item.number} · ${item.title} · ${item.reason}`),
    `Doubles answered ${doubles.answered} · held ${doubles.held} · declined ${doubles.declined}`,
  ]
}

/** The list and the night as the assistant reads them, one a line, keys first so a proposal can name them. */
export const tonightLinesOf = (state: State, clock: PlanningClock, ports: Eligibility, work: ReadonlyMap<string, DayWorkerFact["work"]>): string[] => [
  isNightOn(state.night) ? `Night is on until ${clock.timeOf(state.night.window!.until)}.` : "Night is off.",
  ...state.night.list.map((item) => {
    return [keyOf(item.ref), titleOfRef(state, item.ref, ports.items), wordsOf(tonightWordOf(state, item, ports, work))].join(" · ")
  }),
]

const WORD_LIFE: Record<TonightWord, DrawnTonight["state"]> = { Waiting: "resting", Running: "working", Held: "needs", Idle: "resting", Done: "settled", "Not started": "resting" }
const REMOVE: DrawnMenuItem = { label: "Remove from Tonight", action: "untonight" }
export const RUN_ANYWAY: DrawnMenuItem = { label: "Run tonight anyway", action: "tonightAnyway" }
const GOOD_NIGHT: DrawnPress = { action: "night", label: "Good night", icon: "moon" }

const removeItemOf = (state: State, item: TonightItem): DrawnMenuItem =>
  isNightOn(state.night) && hasStartedWorker(startedTonight(state.night, keyOf(item.ref))) ? { ...REMOVE, reason: STARTED_TONIGHT } : REMOVE

const isWarned = (word: TonightWord, reason: string): boolean => reason !== "" && word !== "Running"

const isAnywayWords = (item: TonightItem, reason: string): boolean => reason === anywayWordsOf(item)

const tonightDrawn = (state: State, ports: Eligibility, work: ReadonlyMap<string, DayWorkerFact["work"]>) => (item: TonightItem): DrawnTonight => {
  const where = tonightWordOf(state, item, ports, work)
  const isBlocked = !hasStartedWorker(startedTonight(state.night, keyOf(item.ref))) && heldOf(state, item.ref, item.note, ports).hold === "blocked"
  return {
    id: keyOf(item.ref),
    title: titleOfRef(state, item.ref, ports.items),
    state: WORD_LIFE[where.word],
    headline: wordsOf(where),
    headlineTone: isWarned(where.word, where.reason) && !isAnywayWords(item, where.reason) ? "warn" : "none",
    menu: [...(isBlocked ? [RUN_ANYWAY] : []), removeItemOf(state, item)],
  }
}

/** Good night as drawn: waiting with the reason while Night is on, or while AFK is (ruling 19). */
const goodNightOf = (state: State, untilLabel: string): DrawnPress => {
  if (isNightOn(state.night)) return { ...GOOD_NIGHT, reason: `Night is on until ${untilLabel}; Day or Back ends it.` }
  if (isAfkOn(state.afk)) return { ...GOOD_NIGHT, reason: AFK_IS_ON }
  return GOOD_NIGHT
}

/** Night as the page draws it: which side the rail stands on, tonight's list with each item's state word, and Good night — waiting with the reason while Night or AFK is on. */
export const nightDrawnOf = (state: State, clock: PlanningClock, ports: Eligibility, work: ReadonlyMap<string, DayWorkerFact["work"]>): DrawnNight => {
  const isOn = isNightOn(state.night)
  const untilLabel = isOn ? clock.timeOf(state.night.window!.until) : ""
  return {
    mode: isOn ? "night" : "day",
    untilLabel,
    subtitle: nightSubtitleOf(state, clock, ports, work),
    rows: state.night.list.map(tonightDrawn(state, ports, work)),
    goodNight: goodNightOf(state, untilLabel),
  }
}

const TONIGHT: DrawnMenuItem = { label: "Tonight", action: "tonight" }

/** Tonight in a block's or a Later row's ⋯, or Remove from Tonight once it is on the list; shut with the reason only by a gate — what waits on Brian's decision goes on the list. None on an AFK break or a Land block. */
export const tonightItemOf = (state: State, ref: TonightRef, ports: Eligibility): DrawnMenuItem[] => {
  const subject = subjectOf(state, ref, ports.items)
  if (subject === null || subject.isAfk || subject.isLand) return []
  const listed = listedOf(state.night, ref)
  if (listed !== undefined) return [removeItemOf(state, listed)]
  const held = heldOf(state, ref, "", ports)
  return [held.hold === "refused" ? { ...TONIGHT, reason: held.reason } : TONIGHT]
}

/** A drawn block or row with Tonight put before its Drop. */
export const withTonight = <T extends DrawnBlock | DrawnLater>(state: State, kind: "block" | "later", ports: Eligibility) => (row: T): T => {
  const extra = tonightItemOf(state, { kind, id: row.id }, ports)
  if (extra.length === 0) return row
  const drop = row.menu.findIndex((item) => item.action === "drop")
  const at = drop === -1 ? row.menu.length : drop
  return { ...row, menu: [...row.menu.slice(0, at), ...extra, ...row.menu.slice(at)] }
}

const encodeRef = (ref: TonightRef): TonightRef => ({ kind: ref.kind, id: ref.id })

export const encodeTonightItem = (item: TonightItem) => ({
  ref: encodeRef(item.ref), note: item.note, at: writtenOf(item.at),
  ...(item.anyway === undefined ? {} : { anyway: { at: writtenOf(item.anyway.at), reason: item.anyway.reason, over: item.anyway.over, ...(item.anyway.blockedBy === undefined ? {} : { blockedBy: [...item.anyway.blockedBy] }) } }),
})

export const encodeNight = (night: Night) => ({
  list: night.list.map(encodeTonightItem),
  ...(night.window === undefined ? {} : { window: {
    ...night.window, from: writtenOf(night.window.from), until: writtenOf(night.window.until),
    ...(night.window.endedAt === undefined ? {} : { endedAt: writtenOf(night.window.endedAt) }),
  } }),
  started: night.started.map((start) => ({ ...start, at: writtenOf(start.at) })),
})

const NIGHT_ENDS: readonly NightEnd[] = ["the set hour", "Day", "Back"]
const isId = (value: unknown): value is string => boundedLine(value, ID_AT_MOST)
const isIdOrNone = (value: unknown): value is string => value === "" || isId(value)

export const isTonightRef = (value: unknown): value is TonightRef => isRecord(value) && TONIGHT_KINDS.includes(value.kind as TonightRef["kind"]) && isId(value.id)

const notNight = (): never => refuse(`Night in ${STORE} is not one: its list, its window and what it started.`)

const isAnyway = (value: unknown): value is { at: string; reason: string; over: string; blockedBy?: string[] } =>
  isRecord(value) && isTimestamp(value.at) && isString(value.reason) && value.reason.length <= NOTE_AT_MOST && isString(value.over) && value.over.length <= NOTE_AT_MOST &&
  (value.blockedBy === undefined || Array.isArray(value.blockedBy) && value.blockedBy.length <= LIST_AT_MOST && value.blockedBy.every((key: unknown) => boundedLine(key, ID_AT_MOST)))

export const decodeTonightItem = (value: unknown): TonightItem => {
  if (!isRecord(value) || !isTonightRef(value.ref) || !isString(value.note) || value.note.length > NOTE_AT_MOST || !isTimestamp(value.at) || !(value.anyway === undefined || isAnyway(value.anyway))) return notNight()
  const anyway = value.anyway === undefined ? {} : { anyway: { at: Date.parse(value.anyway.at), reason: value.anyway.reason, over: value.anyway.over, ...(value.anyway.blockedBy === undefined ? {} : { blockedBy: [...value.anyway.blockedBy] }) } }
  return { ref: encodeRef(value.ref), note: value.note, at: Date.parse(value.at), ...anyway }
}

const windowFrom = (value: unknown): NightWindow => {
  if (!isRecord(value) || !isId(value.id) || !isId(value.epoch) || !isTimestamp(value.from) || !isTimestamp(value.until) || !isIdOrNone(value.afkEpoch) ||
      !(value.endedAt === undefined || isTimestamp(value.endedAt)) || !(value.endedBy === undefined || NIGHT_ENDS.includes(value.endedBy as NightEnd))) return notNight()
  return {
    id: value.id, epoch: value.epoch, from: Date.parse(value.from), until: Date.parse(value.until as string), afkEpoch: value.afkEpoch as string,
    ...(value.endedAt === undefined ? {} : { endedAt: Date.parse(value.endedAt as string) }),
    ...(value.endedBy === undefined ? {} : { endedBy: value.endedBy as NightEnd }),
  }
}

const startFrom = (value: unknown): NightStart => {
  if (!isRecord(value) || !isId(value.epoch) || !boundedLine(value.item, ID_AT_MOST * 2) || !isString(value.title) || !isIdOrNone(value.block) || !isIdOrNone(value.requestId) || !isString(value.refusal) || !isTimestamp(value.at)) return notNight()
  return { epoch: value.epoch, item: value.item, title: value.title, block: value.block as string, requestId: value.requestId as string, refusal: value.refusal, at: Date.parse(value.at) }
}

/** A Day file written before Night holds none. */
export const decodeNight = (value: unknown): Night => {
  if (value === undefined) return NO_NIGHT
  if (!isRecord(value) || !Array.isArray(value.list) || !(value.started === undefined || Array.isArray(value.started))) return notNight()
  return {
    list: value.list.map(decodeTonightItem),
    ...(value.window === undefined ? {} : { window: windowFrom(value.window) }),
    started: (Array.isArray(value.started) ? value.started : []).map(startFrom),
  }
}
