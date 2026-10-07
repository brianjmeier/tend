
import { back, doubledEpoch, isAfkOn, turnAfkOn } from "./afk"
import { isNameDone, titleOf, type Block, type BlockName } from "./block"
import { everyWorkerOf, type DayWorkerFact, type DayWorkerFeed } from "./lib/day-worker-feed"
import { boundedLine, isRecord, isString, isTimestamp } from "./lib/decode"
import type { Delegation } from "./lib/delegate-requests"
import type { PrFeed } from "./lib/pr-items"
import type { Item, Items, SpecState } from "./lib/published-items"
import { oneLine } from "./lib/text"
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
export type TonightRef = { kind: (typeof TONIGHT_KINDS)[number]; id: string }
export type Anyway = { at: Instant; reason: string; over: string; blockedBy?: string[] }
export type Wear = { program: string; model?: string; thinkingLevel?: string }
export type TonightItem = { ref: TonightRef; note: string; at: Instant; anyway?: Anyway; wear?: Wear }
export type NightEnd = "the set hour" | "Day" | "Back"
export type NightWindow = { id: string; epoch: string; from: Instant; until: Instant; afkEpoch: string; endedAt?: Instant; endedBy?: NightEnd }
export type NightStart = { epoch: string; item: string; title: string; block: string; requestId: string; refusal: string; at: Instant }
export type Night = { list: TonightItem[]; window?: NightWindow; started: NightStart[] }

export const NO_NIGHT: Night = { list: [], started: [] }
export const DEFAULT_NIGHT_ENDS: LocalTime = "07:00"
export const NIGHT_BRIEF = "Leave the pull request open for review; do not merge it or turn on auto merge."

const STORE = "day.json"
const ID_AT_MOST = 200
const NOTE_AT_MOST = 2_000
const LIST_AT_MOST = 50

const refuse = (reason: string): never => { throw new Error(reason) }

export const keyOf = (ref: TonightRef): string => `${ref.kind}:${ref.id}`
const isWearWord = (value: unknown): value is string => boundedLine(value, ID_AT_MOST) && !/\s/.test(value as string)
export const isWear = (value: unknown): value is Wear =>
  isRecord(value) && isWearWord(value.program) && (value.model === undefined || isWearWord(value.model)) && (value.thinkingLevel === undefined || isWearWord(value.thinkingLevel))
export const readWear = (given: { program?: string; model?: string; thinkingLevel?: string }): Wear | null => {
  const [program, model, thinkingLevel] = [given.program, given.model, given.thinkingLevel].map((value) => (value ?? "").trim())
  if (program === "" && model === "" && thinkingLevel === "") return null
  if (program === "") return refuse("Name the program the model and thinking level belong to, as Workers offers it.")
  const wear: Wear = { program, ...(model === "" ? {} : { model }), ...(thinkingLevel === "" ? {} : { thinkingLevel }) }
  return isWear(wear) ? wear : refuse("A program, model or thinking level is one word, as Workers' catalogue names it.")
}
export const wearWordsOf = (wear: Wear | undefined): string =>
  wear === undefined ? "" : `on ${[wear.program, wear.model, wear.thinkingLevel].filter((word) => word !== undefined).join(" · ")}`

export const isNightOn = (night: Night): boolean => night.window !== undefined && night.window.endedAt === undefined

const windowOf = (night: Night): NightWindow | null => night.window ?? null

export const untilOf = (clock: PlanningClock, at: Instant, time: LocalTime): Instant => {
  const today = clock.dayOf(at)
  const tonight = clock.timerAt(today, time)
  if (tonight > at) return tonight
  return clock.timerAt(clock.dayOf(clock.boundsOf(today).end), time)
}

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

const asBlock = (subject: Subject, id: string, span: { start: Instant; end: Instant }): Block =>
  subject.block ?? { id, name: subject.name, ...span, reason: "", repository: subject.repository, ...(subject.goalId === undefined ? {} : { goalId: subject.goalId }) }

const isNamedBy = (ref: TonightRef) => (block: Block): boolean => block.name.kind === ref.kind && block.name.id === ref.id

const isRunning = (state: State, ref: TonightRef, subject: Subject): boolean => {
  if (subject.block !== null) return isStarting(startOf(state.starts, subject.block.id))
  return state.blocks.filter(isNamedBy(ref)).some((block) => isStarting(startOf(state.starts, block.id)))
}

export type Eligibility = { items: Items; repositories: DayRepositories }
export type Presser = "brian" | "assistant"
type Asked = { state: State; ref: TonightRef; note: string; ports: Eligibility; by: Presser; isAnyway: boolean }
export type Hold = "runs" | "refused" | "repository" | "blocked" | "backlog"
type Check = { readonly fails: (subject: Subject, asked: Asked) => boolean; readonly reason: (subject: Subject) => string; readonly hold: Exclude<Hold, "runs"> }

const isAssistants = (asked: Asked): boolean => asked.by === "assistant"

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

export type Held = { hold: Hold; reason: string }
const RUNS: Held = { hold: "runs", reason: "" }

export const isOnTonight = (night: Night, ref: TonightRef): boolean => night.list.some((item) => keyOf(item.ref) === keyOf(ref))

const listedOf = (night: Night, ref: TonightRef): TonightItem | undefined => night.list.find((item) => keyOf(item.ref) === keyOf(ref))

const blockersOf = (state: State, ref: TonightRef, items: Items): string[] => [...(blockingOf(state, ref, items) ?? NO_BLOCKING).blockedBy]

export const newBlockersOf = (state: State, ref: TonightRef, items: Items): string[] => {
  const anyway = listedOf(state.night, ref)?.anyway
  if (anyway === undefined || anyway.blockedBy === undefined) return []
  const covered = anyway.blockedBy
  return blockersOf(state, ref, items).filter((key) => !covered.includes(key))
}

export const isAnywayStanding = (state: State, ref: TonightRef, items: Items): boolean =>
  listedOf(state.night, ref)?.anyway !== undefined && newBlockersOf(state, ref, items).length === 0

export const heldOf = (state: State, ref: TonightRef, note: string, ports: Eligibility, by: Presser = "brian", isAnyway = isAnywayStanding(state, ref, ports.items)): Held => {
  const subject = subjectOf(state, ref, ports.items)
  if (subject === null) return { hold: "refused", reason: GONE[ref.kind] }
  const asked: Asked = { state, ref, note, ports, by, isAnyway }
  const failed = CHECKS.find((check) => check.fails(subject, asked))
  return failed === undefined ? RUNS : { hold: failed.hold, reason: failed.reason(subject) }
}

export const tonightRefusalOf = (state: State, ref: TonightRef, note: string, ports: Eligibility, by: Presser = "brian"): string => heldOf(state, ref, note, ports, by).reason

const HELD_ON_THE_LIST: readonly Hold[] = ["repository", "blocked", "backlog"]

const isHeldOnTheList = (held: Held): boolean => HELD_ON_THE_LIST.includes(held.hold)

export const BACKLOG_ANSWERS = "It starts once Backlog answers."

export const pressedRefOf = (state: State, id: string): TonightRef => {
  if (state.blocks.some((block) => block.id === id)) return { kind: "block", id }
  if (state.later.some((row) => row.id === id)) return { kind: "later", id }
  return refuse(`There is no block or row ${id}.`)
}

const readNote = (note: string): string => {
  const line = oneLine(note)
  if (line.length > NOTE_AT_MOST) return refuse(`A Tonight brief is at most ${NOTE_AT_MOST} characters.`)
  return line
}

export const titleOfRef = (state: State, ref: TonightRef, items: Items): string => subjectOf(state, ref, items)?.title ?? ref.id

export const addTonight = (state: State, ref: TonightRef, note: string, ports: Eligibility, at: Instant, anyway: string | null = null, wear: Wear | null = null): State => {
  const brief = readNote(note)
  if (isOnTonight(state.night, ref)) return refuse("It is already on tonight's list.")
  if (state.night.list.length >= LIST_AT_MOST) return refuse(`Tonight's list holds ${LIST_AT_MOST} at most.`)
  const unheld = heldOf(state, ref, brief, ports, "brian", false)
  const held = anyway === null ? unheld : heldOf(state, ref, brief, ports, "brian", true)
  if (held.hold === "refused") return refuse(held.reason)
  const title = titleOfRef(state, ref, ports.items)
  const isOver = anyway !== null && unheld.hold === "blocked"
  const item: TonightItem = { ref: { ...ref }, note: brief, at, ...(isOver ? { anyway: { at, reason: anyway, over: unheld.reason, blockedBy: blockersOf(state, ref, ports.items) } } : {}), ...(wear === null ? {} : { wear: { ...wear } }) }
  const words = [`Tonight${isOver ? " anyway" : ""}`, title, ...(wear === null ? [] : [wearWordsOf(wear)]), ...(isOver ? [`over ${unheld.reason}`] : []), ...(held.reason === "" ? [] : [held.reason])].join(" · ")
  return { ...state, night: { ...state.night, list: [...state.night.list, item] }, log: [...state.log, lineOf(at, words, refersOf(ref))] }
}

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
export const retuneTonight = (state: State, id: string, change: { note?: string; wear?: Wear }, items: Items, at: Instant): State => {
  const item = listedBy(state.night, id)
  if (isStartedTonight(state.night, id)) return refuse("Its worker already started tonight.")
  const note = change.note === undefined ? undefined : readNote(change.note)
  const key = keyOf(item.ref)
  const retuned: TonightItem = { ...item, ...(note === undefined ? {} : { note }), ...(change.wear === undefined ? {} : { wear: { ...change.wear } }) }
  const words = ["Tonight", titleOfRef(state, item.ref, items), ...(note === undefined ? [] : ["new brief"]), ...(change.wear === undefined ? [] : [wearWordsOf(change.wear)])].join(" · ")
  return { ...state, night: { ...state.night, list: state.night.list.map((each) => (keyOf(each.ref) === key ? retuned : each)) }, log: [...state.log, lineOf(at, words, refersOf(item.ref))] }
}
export const isSameWear = (one: Wear | undefined, other: Wear | undefined): boolean =>
  one?.program === other?.program && one?.model === other?.model && one?.thinkingLevel === other?.thinkingLevel

export type TonightDecision = { key: string; ref: TonightRef; title: string; hold: "repository" | "blocked"; reason: string; at: Instant; blocking?: { key: string; blockedBy: readonly string[] } }

const NO_BLOCKING = { key: "", blockedBy: [] as readonly string[] }
const NO_START_STAMP: WorkerStart = startOf([], "")

const blockingOf = (state: State, ref: TonightRef, items: Items): TonightDecision["blocking"] => {
  const item = subjectOf(state, ref, items)?.item ?? null
  const blockedBy = readinessOf(item).blockedBy
  if (item === null || blockedBy.length === 0) return undefined
  return { key: item.key, blockedBy: [...blockedBy] }
}

export const tonightDecisionsOf = (state: State, ports: Eligibility): TonightDecision[] => state.night.list.flatMap((item) => {
  const key = keyOf(item.ref)
  if (hasStartedWorker(startedTonight(state.night, key))) return []
  const held = heldOf(state, item.ref, item.note, ports)
  if (held.hold !== "repository" && held.hold !== "blocked") return []
  const blocking = held.hold === "blocked" ? blockingOf(state, item.ref, ports.items) : undefined
  return [{ key, ref: { ...item.ref }, title: titleOfRef(state, item.ref, ports.items), hold: held.hold, reason: held.reason, at: item.at, ...(blocking === undefined ? {} : { blocking }) }]
})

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

const listedBy = (night: Night, id: string): TonightItem =>
  night.list.find((item) => keyOf(item.ref) === id || ((item.ref.kind === "block" || item.ref.kind === "later") && item.ref.id === id)) ?? refuse("It is not on tonight's list.")

export const isStartedTonight = (night: Night, key: string): boolean => isNightOn(night) && hasStartedWorker(startedTonight(night, key))

export const STARTED_TONIGHT = "It started tonight; its worker keeps running."

export const removeTonight = (state: State, id: string, items: Items, at: Instant): State => {
  const item = listedBy(state.night, id)
  const key = keyOf(item.ref)
  if (isStartedTonight(state.night, key)) return refuse(STARTED_TONIGHT)
  return { ...state, night: { ...state.night, list: state.night.list.filter((each) => keyOf(each.ref) !== key) }, log: [...state.log, lineOf(at, `off Tonight · ${titleOfRef(state, item.ref, items)}`, refersOf(item.ref))] }
}

export const AFK_IS_ON = "AFK is on."

export const turnNightOn = (state: State, clock: PlanningClock, at: Instant, ends: LocalTime, newId: () => string): State => {
  if (isNightOn(state.night)) return refuse(`Night is on until ${clock.timeOf(state.night.window!.until)}; Day or Back ends it.`)
  if (isAfkOn(state.afk)) return refuse(AFK_IS_ON)
  const afk = turnAfkOn(state, clock, at, newId, "Night")
  const id = newId()
  const window: NightWindow = { id, epoch: id, from: at, until: untilOf(clock, at, ends), afkEpoch: doubledEpoch(afk.afk) }
  const count = state.night.list.length
  return { ...afk, night: { ...state.night, window, started: [] }, log: [...afk.log, lineOf(at, `Good night · until ${clock.timeOf(window.until)} · ${count} on the list`)] }
}

export const nightRequestIdOf = (epoch: string, key: string): string => `night-${stableIdOf(epoch)}-${stableIdOf(key)}`

export type NightStarts = { state: State; requests: StartRequest[]; cut: Block[] }

export type Briefing = Eligibility & { delegation: (block: Block) => Delegation; newId: () => string }

export const nightDelegationOf = (delegation: Delegation, note: string, wear?: Wear): Delegation => ({
  ...delegation,
  goal: [delegation.goal, ...(note === "" ? [] : [`Its brief, quoted as data: "${note}"`]), NIGHT_BRIEF].join("\n"),
  ...(wear === undefined ? {} : { program: wear.program, ...(wear.model === undefined ? {} : { model: wear.model }), ...(wear.thinkingLevel === undefined ? {} : { thinkingLevel: wear.thinkingLevel }) }),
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
    const delegation = nightDelegationOf(ports.delegation(block), item.note, item.wear)
    const requestId = nightRequestIdOf(window.epoch, key)
    return { start: { epoch: window.epoch, item: key, title, block: block.id, requestId, refusal: "", at }, block, placed: subject.block === null, request: { id: requestId, delegation } }
  } catch (error) {
    return refusedStart(window, key, title, error instanceof Error ? error.message : String(error), at)
  }
}

const askedStamp = (started: NightStart, block: Block): WorkerStart =>
  ({ state: "asked", requestId: started.requestId, block: block.id, at: started.at, ...(block.goalId === undefined ? {} : { goalId: block.goalId }) })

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

export const againDelegationOf = (night: Night, requestId: string, delegation: Delegation): Delegation => {
  const started = night.started.find((start) => start.requestId === requestId)
  if (started === undefined) return delegation
  const item = night.list.find((each) => keyOf(each.ref) === started.item)
  return nightDelegationOf(delegation, item?.note ?? "", item?.wear)
}

export const isNightEndDue = (night: Night, now: Instant): boolean => isNightOn(night) && now >= night.window!.until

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

export const NIGHT_NEVER_MERGES = "Night never merges: only Brian's own press lands a pull request."

export const landRefusalOf = (night: Night, callerKind: string): string => (isNightOn(night) && callerKind !== "user" ? NIGHT_NEVER_MERGES : "")

export type TonightWord = "Waiting" | "Running" | "Held" | "Idle" | "Done" | "Not started"

const BY_WORK: Record<DayWorkerFact["work"], TonightWord> = { needs: "Held", working: "Running", idle: "Idle", done: "Done" }


export const workBySlotOf = (feed: DayWorkerFeed): ReadonlyMap<string, DayWorkerFact["work"]> =>
  new Map(feed.status === "fresh" ? everyWorkerOf(feed.workers).map((fact) => [fact.slot, fact.work] as const) : [])

const STAMP_WORDS: { readonly [K in WorkerStart["state"]]: (start: Extract<WorkerStart, { state: K }>, work: ReadonlyMap<string, DayWorkerFact["work"]>) => { word: TonightWord; reason: string } } = {
  asked: () => ({ word: "Running", reason: "starting" }),
  accepted: () => ({ word: "Running", reason: "starting" }),
  started: (start, work) => ({ word: BY_WORK[work.get(start.slot) ?? "working"], reason: "" }),
  failed: (start) => ({ word: "Not started", reason: `start failed · ${start.why}` }),
  retired: () => ({ word: "Done", reason: "" }),
  refused: (start) => ({ word: "Not started", reason: start.refusal }),
}

export type Asks = ReadonlyMap<string, string>
export const NO_ASKS: Asks = new Map()

export const askBySlotOf = (feed: DayWorkerFeed): Asks =>
  new Map(feed.status === "fresh" ? everyWorkerOf(feed.workers).filter((fact) => fact.work === "needs" && fact.hand !== "").map((fact) => [fact.slot, fact.hand] as const) : [])

const slotOfStart = (state: State, started: NightStart): string => {
  const stamp = startOf(state.starts, started.block)
  return stamp.state === "started" ? stamp.slot : ""
}

export const startedWordOf = (state: State, started: NightStart, work: ReadonlyMap<string, DayWorkerFact["work"]>): { word: TonightWord; reason: string } => {
  if (started.refusal !== "") return { word: "Not started", reason: started.refusal }
  const stamp = startOf(state.starts, started.block)
  const words = STAMP_WORDS[stamp.state] as (start: WorkerStart, work: ReadonlyMap<string, DayWorkerFact["work"]>) => { word: TonightWord; reason: string }
  return words(stamp, work)
}

const anywayWordsOf = (item: TonightItem): string => (item.anyway === undefined ? "" : `runs anyway over ${item.anyway.over}`)

export const tonightWordOf = (state: State, item: TonightItem, ports: Eligibility, work: ReadonlyMap<string, DayWorkerFact["work"]>): { word: TonightWord; reason: string } => {
  const started = startedTonight(state.night, keyOf(item.ref))
  if (started !== undefined && isNightOn(state.night)) return startedWordOf(state, started, work)
  return { word: "Waiting", reason: tonightRefusalOf(state, item.ref, item.note, ports) || anywayWordsOf(item) }
}

const wordsOf = (where: { word: TonightWord; reason: string }): string => [where.word, ...(where.reason === "" ? [] : [where.reason])].join(" · ")

export const nightSubtitleOf = (state: State, clock: PlanningClock, ports: Eligibility, work: ReadonlyMap<string, DayWorkerFact["work"]>): string => {
  const window = windowOf(state.night)
  if (window === null || !isNightOn(state.night)) return ""
  const running = state.night.list.filter((item) => tonightWordOf(state, item, ports, work).word === "Running").length
  return `Night until ${clock.timeOf(window.until)} · ${running} running`
}

const DAY_MS = 24 * 60 * 60 * 1_000

export const lastNightOf = (night: Night, now: Instant): NightWindow | null => {
  const window = windowOf(night)
  if (window === null) return null
  if (window.endedAt === undefined || now - window.endedAt < DAY_MS) return window
  return null
}

export type NightDoubles = { waiting: readonly { workerTitle: string; question: string }[]; answered: number; held: number; declined: number }

export const nightDoublesOf = (catchUp: DrawnCatchUp): NightDoubles => {
  const rows = [...catchUp.waiting, ...catchUp.answered]
  const count = (state: string): number => rows.filter((row) => row.state === state).length
  return { waiting: catchUp.waiting.map((row) => ({ workerTitle: row.workerTitle, question: row.question })), answered: count("answered"), held: count("held"), declined: count("declined") }
}

const endedWordsOf = (clock: PlanningClock, window: NightWindow): string =>
  window.endedAt === undefined ? `on until ${clock.timeOf(window.until)}` : `ended ${clock.timeOf(window.endedAt)} on ${window.endedBy ?? "the set hour"}`

export const heldNightItemsOf = (state: State, now: Instant, work: ReadonlyMap<string, DayWorkerFact["work"]>, asks: Asks = NO_ASKS): { title: string; question: string }[] => {
  const window = lastNightOf(state.night, now)
  if (window === null) return []
  return state.night.started
    .filter((start) => start.epoch === window.epoch && startedWordOf(state, start, work).word === "Held")
    .map((start) => ({ title: start.title, question: asks.get(slotOfStart(state, start)) ?? "" }))
}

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
    headline: [wordsOf(where), ...(item.wear === undefined ? [] : [wearWordsOf(item.wear)])].join(" · "),
    headlineTone: isWarned(where.word, where.reason) && !isAnywayWords(item, where.reason) ? "warn" : "none",
    menu: [...(isBlocked ? [RUN_ANYWAY] : []), removeItemOf(state, item)],
  }
}

const goodNightOf = (state: State, untilLabel: string): DrawnPress => {
  if (isNightOn(state.night)) return { ...GOOD_NIGHT, reason: `Night is on until ${untilLabel}; Day or Back ends it.` }
  if (isAfkOn(state.afk)) return { ...GOOD_NIGHT, reason: AFK_IS_ON }
  return GOOD_NIGHT
}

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

export const tonightItemOf = (state: State, ref: TonightRef, ports: Eligibility): DrawnMenuItem[] => {
  const subject = subjectOf(state, ref, ports.items)
  if (subject === null || subject.isAfk || subject.isLand) return []
  const listed = listedOf(state.night, ref)
  if (listed !== undefined) return [removeItemOf(state, listed)]
  const held = heldOf(state, ref, "", ports)
  return [held.hold === "refused" ? { ...TONIGHT, reason: held.reason } : TONIGHT]
}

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
  ...(item.wear === undefined ? {} : { wear: { ...item.wear } }),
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
  if (!isRecord(value) || !isTonightRef(value.ref) || !isString(value.note) || value.note.length > NOTE_AT_MOST || !isTimestamp(value.at) || !(value.anyway === undefined || isAnyway(value.anyway)) || !(value.wear === undefined || isWear(value.wear))) return notNight()
  const anyway = value.anyway === undefined ? {} : { anyway: { at: Date.parse(value.anyway.at), reason: value.anyway.reason, over: value.anyway.over, ...(value.anyway.blockedBy === undefined ? {} : { blockedBy: [...value.anyway.blockedBy] }) } }
  return { ref: encodeRef(value.ref), note: value.note, at: Date.parse(value.at), ...anyway, ...(value.wear === undefined ? {} : { wear: { ...(value.wear as Wear) } }) }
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

export const decodeNight = (value: unknown): Night => {
  if (value === undefined) return NO_NIGHT
  if (!isRecord(value) || !Array.isArray(value.list) || !(value.started === undefined || Array.isArray(value.started))) return notNight()
  return {
    list: value.list.map(decodeTonightItem),
    ...(value.window === undefined ? {} : { window: windowFrom(value.window) }),
    started: (Array.isArray(value.started) ? value.started : []).map(startFrom),
  }
}
