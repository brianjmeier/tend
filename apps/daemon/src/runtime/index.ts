import { CheckId, closest, SayId, type Above, type AboveAt, decodeWith, startedBy, hand as handCodec, isRecord, list, nullable, pageToldRefusal, REPOSITORY, RoleId, struct, TendyId as TendyIdCodec, text, type Answer, type Ask, type Raising, type Revision, type Automations, type AskId, type Decoder, type At, type BuildId, type BoardEdit, type Described, type GateAnswer, type Hand, type InputField, type Json, type ListItem, type Maker, type PageBody, type PageId, type Pressed, type PressKept, type RegionId, type SettingId, type Subject, type TendyId, type TendyStart, type View, type ReportedGroup } from "../../../../packages/protocol/src/index"
import { InputShapeRefused, validateToolInput } from "../../../../packages/tend/src/tool-schema"
import { done, doneAll, queued, refusal, refused } from "../../../../packages/tend/src/answers"
import { LANDED_BY_ITS_TENDY } from "../../../../packages/tend/src/land"
import type { Tool } from "../../../../packages/tend/src/tool"
import type { Fetched } from "../../../../packages/tend/src/fetched"
import { notAHelperWords } from "../../../../packages/tend/src/helpers"
import { CallName, toolkitOf, type ListenerId, type PartName, type ToolkitId } from "../../../../packages/tend/src/ids"
import {
  coveredFor,
  getTendy,
  judgedAs,
  personCaller,
  reaches,
  seenBy,
  standsIn,
  supervisorCaller,
  supervisorsOver,
  tendyCaller,
  toolkitCaller,
  unheardWords,
  weigh,
  callOutcomeFrom,
  settledAnswer,
  type Admit,
  type Caller,
  type Settled,
  type Checker,
  type Gated,
  type GatedCall,
  type MadeBy,
  type Over,
  type RosterEntry,
  type ArchivedEntry,
  type TendyLookup,
  type Telling,
  voiceOf,
  actsFor,
} from "../../../../packages/tend/src/ports"
import { AUTOMATIONS_OFF, awayCallsWords, COMPACTED_BY_ITS_TENDY, GIVEN_BY_A_TENDY, hear, NAME_PROPOSED_BY_ITS_TENDY, STANDING_SET_BY_ITS_TENDY, nobodyRuled, openTend, parsePlace, PROPOSED_BY_ITS_TENDY, refusedBy, RESULT_LEFT_BY_ITS_TENDY, ROLE_TAKEN_BY_ITS_TENDY, type Tend, TOOL_DEADLINE_MS, TOOLKIT_MOVES_OFF, unseenBoardWords, unseenCallsWords, wordsOf, type BoardRead, type CallsRead, type CodeHere, type Host, type PublishedSource, type Opening, type Place, type SettingValue, type Store } from "../../../../packages/tend/src/tend"
import { nowAt, sleep, stampOf, type BuiltFrom, type MachineId, type World } from "../../../../packages/world/src/index"
import type { Comments } from "../comments/index"
import type { Diagnostics } from "../diagnostics/index"
import { gate, keptRefusals, refusedSeen, type Check, type KeptRefusal, type GateTurns, type Refusing, type Asking, type Heard, type Safety } from "../gate/index"
import { outages, type HeldOutage } from "../gate/outage"
import { REVIEWER_ROLE } from "../../../../packages/view/src/safety-setup"
import { toolkitsInUse, type Registry } from "../registry/index"
import type { Report } from "../scope/task"
import { PART_KEY_LONGEST, type Claim, type PartKey, type Writer } from "../state/index"
import type { WorktreeActs } from "../worktrees/acts"
import { ASK_AGAIN_MS } from "../machines/waiting"
import { briefRefusal, type ListenerSource } from "../../../../packages/tend/src/work"
import { belowRefusal, handedBy, handerCaller, handRefusal, givenRoleRefusal, isOpen, notOnRoster, partRefusal, programToolRefusal, stillHeld, toolOfHeld, unfilledWords, type Forking, type Handed, type Handing, type Holding } from "../../../../packages/tend/src/holding"
import { chooserRefusal, REPOSITORY_BY_A_TENDY, repositoryOf } from "../../../../packages/tend/src/repository"
import type { Describing } from "../../../../packages/tend/src/describe"
import { HANDED_BY_ITS_TOOLKIT, TROUBLE_SHOWN_BY_ITS_TOOLKIT } from "../../../../packages/tend/src/tend"
import type { Owing } from "../owing/index"
import { DRAWN_BY_ITS_TENDY, drawerOf, drawnRefusal, fieldsTaken, pageRefusal, pressEndedOf, type InputOf, type PressHeld, type Sent } from "../../../../packages/tend/src/press"
import { callsPicked } from "./ports"
import { forkedRefusal, handedParentRefusal, helperParentRefusal, onceRefusal, tendyStartRefusal } from "../../../../packages/tend/src/starting"
import { ASKED, type Made } from "../serve/index"
import { onceOf, startedAgain, type HandedPart, type Once, type StartedOnce } from "../../../../packages/tend/src/once"
import { partKey, partKeyIn, storeOver } from "./stores"
import { openRecentCalls } from "./calls"
import { heldBy, LISTENERS_AT_MOST, LOOKS_AT_LEAST_MS, lookPart, tendyStoreScope, writtenBy, writtenPart } from "./written"

export type RuntimeOptions = {
  readonly world: World
  readonly folders: string
  readonly machine: MachineId
  readonly build: BuildId
  readonly builtFrom: BuiltFrom
  readonly registry: () => Registry
  readonly lookup: TendyLookup
  readonly admit: Admit
  readonly turns: GateTurns
  readonly safety: (garden: TendyId) => Safety
  readonly refusing: (refused: Refusing) => Asking
  readonly heard: (heard: Heard) => void
  readonly writer: Writer
  readonly worktree: WorktreeActs
  readonly fetched: (garden: TendyId) => Promise<Fetched>
  readonly report: Report
  readonly holding: Holding
  readonly start: (by: Hand, start: TendyStart, helping: ToolkitId | null, handed: readonly Handed[], pressed: Pressed | null, claim: Claim | null, fork: Forking) => Promise<Answer>
  readonly homeUnheard: (garden: TendyId) => Answer | null
  readonly startIn: (by: Hand, made: Made, input: TendyStart, signal: AbortSignal) => Promise<Answer>
  readonly fork: (starter: TendyId, parent: TendyId, role: RoleId, name: string | null, brief: string) => Promise<Answer>
  readonly hand: (tendy: TendyId, handed: Handed) => Promise<Answer>
  readonly takeBack: (tendy: TendyId, toolkit: ToolkitId, part: PartName) => Promise<Answer>
  readonly handedTo: (tendy: TendyId) => readonly Handed[]
  readonly end: (by: Hand, tendy: TendyId, why: string) => Promise<Answer>
  readonly rename: (by: Hand, tendy: TendyId, name: string) => Promise<Answer>
  readonly move: (by: Hand, tendy: TendyId, parent: TendyId) => Promise<Answer>
  readonly repositories: (garden: TendyId) => Promise<Answer>
  readonly chooseRepository: (garden: TendyId, repository: string) => Promise<Answer>
  readonly proposeDeletion: (by: Hand, tendy: TendyId, why: string) => Promise<Answer>
  readonly archived: () => readonly ArchivedEntry[]
  readonly above: (tendy: TendyId, at: AboveAt | null) => Promise<Above>
  readonly endedBy: (tendy: TendyId) => Hand | null
  readonly takeRole: (tendy: TendyId, role: RoleId, by: Hand, madeBy: MadeBy) => Promise<Answer>
  readonly leaveResult: (tendy: TendyId, outcome: string, words: string) => Promise<Answer>
  readonly resultOf: (tendy: TendyId) => Promise<Answer>
  readonly proposeName: (tendy: TendyId, name: string) => Promise<Answer>
  readonly stand: (tendy: TendyId, line: string) => Promise<Answer>
  readonly compactItself: (tendy: TendyId, keep: string) => Promise<Answer>
  readonly setting: (garden: TendyId, id: SettingId) => SettingValue | null
  readonly items: (garden: TendyId, id: SettingId) => readonly ListItem[]
  readonly mail: (from: Hand, to: TendyId, body: string) => Promise<Answer>
  readonly fyi: (from: Hand, to: TendyId, body: string) => Promise<Answer>
  readonly unfyi: (by: Hand, to: TendyId, fyi: SayId) => Promise<Answer>
  readonly told: (tendy: TendyId) => Promise<Telling>
  readonly ask: (by: Hand, raising: Raising) => Promise<Answer>
  readonly openAsks: () => readonly Ask[]
  readonly revise: (by: Hand, revision: Revision) => Promise<Answer>
  readonly withdraw: (by: Hand, ask: AskId, why: string) => Promise<Answer>
  readonly close: (by: Hand, ask: AskId, why: string, answeredElsewhere: string | null) => Promise<Answer>
  readonly draw: (tendy: TendyId, region: RegionId, view: View, made: Maker) => Promise<Answer>
  readonly pressHeld: (tendy: TendyId, sent: Sent, inputOf: InputOf) => PressHeld
  readonly pageTell: (tendy: TendyId, region: RegionId, words: string) => Promise<Answer>
  readonly keepPressed: (tendy: TendyId, press: PressKept) => Promise<void>
  readonly say: (to: TendyId, words: string, pressed: Pressed) => Promise<Answer>
  readonly page: (tendy: TendyId, region: RegionId, page: PageId, body: PageBody, made: Maker) => Promise<Answer>
  readonly propose: (tendy: TendyId, edit: BoardEdit) => Promise<Answer>
  readonly describe: (tendy: TendyId, describing: Describing) => Promise<Answer>
  readonly described: (tendy: TendyId) => Described
  readonly board: (tendy: TendyId) => BoardRead
  readonly sources: () => readonly PublishedSource[]
  readonly code: () => Promise<CodeHere>
  readonly comments: Pick<Comments, "reply" | "resolve" | "threads">
  readonly held: Diagnostics["held"]
  readonly listened: () => void
  readonly automations: (tendy: TendyId) => Automations
  readonly root: () => TendyId | null
  readonly takeable: () => readonly RoleId[]
  readonly opensRole: (tendy: TendyId) => boolean
  readonly onMachine: (machine: string, call: CallName, input: Json, signal: AbortSignal) => Promise<Answer>
  readonly give: (tendy: TendyId, path: string, label: string | null) => Promise<Answer>
  readonly owing: Pick<Owing, "made" | "trouble">
  readonly troubles: () => readonly ReportedGroup[]
}

export type From = { readonly kind: "role"; readonly role: RoleId } | { readonly kind: "toolkit"; readonly toolkit: ToolkitId } | { readonly kind: "written" }

export type LiveCall = { readonly check: CheckId; readonly caller: Caller; readonly call: string; readonly since: At }

export type Runtime = {
  start(by: Hand, made: Made, claim: Claim | null, input: TendyStart): Promise<Answer>
  startKeyed(by: Hand, made: Made, input: TendyStart, run: (bare: TendyStart, claim: Claim | null) => Promise<Answer>): Promise<Answer>
  startBy(tend: Tend, input: TendyStart): Promise<Answer>
  call(tendy: TendyId, call: string, input: Json, signal: AbortSignal | null): Promise<Answer>
  press(garden: TendyId, call: string, input: Json, signal: AbortSignal | null): Promise<Answer>
  pressOn(board: Subject, sent: Sent, signal: AbortSignal | null): Promise<Answer>
  tellOn(board: Subject, region: RegionId, words: string): Promise<Answer>
  fields(tool: string): readonly InputField[] | null
  run(call: string, input: Json, signal: AbortSignal | null): Promise<Answer>
  judge(tendy: TendyId, gated: Gated, signal: AbortSignal | null): Promise<GateAnswer>
  live(): readonly LiveCall[]
  cancel(check: CheckId): boolean
  journal(): readonly Check[]
  outages(): readonly HeldOutage[]
  allowOnce(check: CheckId, by: Hand): Answer
  dismiss(check: CheckId, by: Hand): Answer
  toolkitHand(garden: TendyId, toolkit: ToolkitId, madeBy: MadeBy): Opening
  tendyHand(entry: RosterEntry, from: From, madeBy: MadeBy): Opening
  supervisorHand(over: Over, madeBy: MadeBy): Opening
  handedHand(handed: Handed, holder: TendyId): Opening
  endAgain(connected: (heard: () => void, signal: AbortSignal) => void, signal: AbortSignal): Promise<void>
  stop(): Promise<void>
}

type Found = { readonly tool: Tool; readonly toolkit: ToolkitId }

const foundIn = (tool: Tool | null, toolkit: ToolkitId): Found | null => (tool === null ? null : { tool, toolkit })

type Known = { readonly entry: RosterEntry; readonly held: readonly ToolkitId[] }

export const UNFINISHED = partKey(["endings", "unfinished"])

export const START_KEY_TOO_LONG = `the key is too long to keep: a start is kept under its key and who started it, in at most ${PART_KEY_LONGEST} characters of the state document, and a key can take more than two characters a byte there; give a shorter key`

export const UNFINISHED_AT_MOST = 256

export const REFUSED = partKey(["gate", "refused"])

type Unfinished = { readonly tool: ToolkitId; readonly tendy: TendyId; readonly garden: TendyId; readonly by: Hand }

type KeptUnfinished = Omit<Unfinished, "by"> & { readonly by: Hand | null }

const unfinishedOne = struct<KeptUnfinished>({ tool: { decode: (value, where, refuse) => text.decode(value, where, refuse) as ToolkitId }, tendy: TendyIdCodec, garden: TendyIdCodec, by: nullable(handCodec) })

const unfinishedCodec = list<KeptUnfinished>({ decode: (value, where, refuse) => unfinishedOne.decode(isRecord(value) && !Object.hasOwn(value, "by") ? { ...value, by: null } : value, where, refuse) })

const sameEnding = (one: Unfinished, other: Unfinished): boolean => one.tool === other.tool && one.tendy === other.tendy

type Live = { readonly line: LiveCall; readonly stop: AbortController; readonly settled: Promise<Answer> }


const UNWORN = RoleId.spelled("unworn")

const TEND: Hand = { kind: "tend" }

const notWired = (verb: string): Answer => refused("unreachable", `${verb} is not wired in the daemon yet`)

const NOT_ITS_TENDY = refused("denied", DRAWN_BY_ITS_TENDY)

const cancelled = (signal: AbortSignal): Settled => ({ kind: "failed", refusal: refusal("gone", `the call was cancelled: ${wordsOf(signal.reason)}`) })

const ONLY_A_TENDY_LISTENS = "only a Tendy adds a listener, for itself: a toolkit and a role declare their own in listens"

const asTendy = <A>(caller: Caller, otherwise: NoInfer<Awaited<A>>, work: (tendy: TendyId) => A): A | Awaited<A> => (caller.kind === "tendy" ? work(caller.who.tendy) : otherwise)

const noWorktree = (caller: Caller): Answer => refused("invalid", `a ${caller.kind} has no worktree of its own; only a Tendy pushes or squashes, from its worktree`)

const partsKept = (parts: Json | undefined): readonly string[] | null => {
  if (parts === undefined) return []
  return Array.isArray(parts) && parts.every((one) => typeof one === "string") ? (parts as string[]) : null
}

const keptOf = (part: Json | null): StartedOnce | null => {
  if (!isRecord(part) || typeof part.tendy !== "string" || typeof part.role !== "string" || typeof part.brief !== "string") return null
  const parts = partsKept(part.parts)
  if (parts === null) return null
  const tendy = part.tendy as TendyId
  if (typeof part.parent !== "string" || typeof part.machine !== "string") return { kind: "before", tendy, before: { role: part.role, name: typeof part.name === "string" ? part.name : null, brief: part.brief, parts } }
  return { kind: "asked", tendy, asked: { role: part.role, parent: part.parent, name: typeof part.name === "string" ? part.name : null, brief: part.brief, machine: part.machine, route: part.route ?? null, parts } }
}

export const runtime = (options: RuntimeOptions): Runtime => {
  const { world, folders, machine, build, builtFrom, registry, lookup, admit, turns, safety, refusing, heard, writer, worktree, fetched, report, holding, start, homeUnheard, hand, takeBack, handedTo, end, rename, move, proposeDeletion, archived, above, endedBy, takeRole, takeable, opensRole, leaveResult, resultOf, proposeName, stand, compactItself, setting, items, mail, fyi, unfyi, told, ask, revise, withdraw, close, draw, pressHeld, pageTell, keepPressed, say, page, propose, describe, described, board, sources, code, comments, held, listened, automations, root, onMachine, give, owing, troubles, openAsks } = options
  const life = new AbortController()
  const live = new Map<CheckId, Live>()
  const endings = new Set<Promise<void>>()
  const starting = new Map<string, Promise<Answer>>()

  const toolkitStore = (toolkit: ToolkitId): Store => storeOver(writer, ["tools", toolkit])
  const tendyStore = (tendy: TendyId): Store => storeOver(writer, tendyStoreScope(tendy))
  const opening = (caller: Caller, madeBy: MadeBy, store: Store, toolkit: ToolkitId | null): Opening => ({ host, caller, madeBy, machine, build, builtFrom, world, folders, store, toolkit })
  const toolkitHand = (garden: TendyId, toolkit: ToolkitId, madeBy: MadeBy): Opening => opening(toolkitCaller(garden), madeBy, toolkitStore(toolkit), toolkit)
  const supervisorHand = (over: Over, madeBy: MadeBy): Opening => opening(supervisorCaller(lookup.now(), over), madeBy, toolkitStore(over.toolkit), over.toolkit)
  const handedHand = (handed: Handed, holder: TendyId): Opening => opening(handerCaller(lookup.now(), handed), handedBy(handed, holder), toolkitStore(handed.toolkit), handed.toolkit)

  const toolFor = (caller: Caller, call: CallName): Found | null => {
    const code = registry()
    const entry = caller.kind === "tendy" ? getTendy(lookup.now(), caller.who.tendy) : null
    const held = entry === null ? undefined : holding.holds(entry).tools.find((one) => one.call === call && one.handed !== null)
    if (entry === null || held === undefined || held.handed === null) return foundIn(code.tool(call), toolkitOf(call))
    return foundIn(toolOfHeld(held, (handed) => handedHand(handed, entry.id)), held.handed.toolkit)
  }

  const reviews = outages(world.clock, {
    gardenOf: (subject) => {
      const entry = getTendy(lookup.now(), subject)
      return entry === null ? subject : standsIn(entry)
    },
    isSafety: (toolkit) => (registry().role(REVIEWER_ROLE)?.tools ?? []).some((call) => toolkitOf(call) === toolkit),
  })
  const checker: Checker = {
    check: async (gated) => {
      const subject = judgedAs(gated.caller, gated.madeBy)
      if (subject === null) return { kind: "allowed", allowed: [] }
      const code = registry()
      const over = supervisorsOver(lookup.now(), code.supervising(), subject)
      const heard = await hear(over, gated, (toolkit) => code.toolkit(toolkit)?.supervises?.supervisors ?? [], (one) => supervisorHand(one, { kind: "caller" }))
      if (gated.gated.kind !== "tool" && heard.length === 0) return { kind: "refused", reason: nobodyRuled(over, getTendy(lookup.now(), subject)?.name ?? subject), by: null, stands: "until the person speaks" }
      reviews.heard(subject, heard)
      return weigh(heard)
    },
  }
  const readList = <T>(decoder: Decoder<readonly T[]>, part: PartKey, words: string): readonly T[] => {
    const read = decodeWith(decoder, writer.doc().part(part) ?? [])
    if (read.kind === "decoded") return read.value
    report(words, new Error(read.why))
    return []
  }
  const keepList = (part: PartKey, kept: readonly Json[], words: string): Promise<void> =>
    writer.commit(() => new Map<PartKey, Json | null>([[part, kept.length === 0 ? null : kept]])).then(
      () => undefined,
      (error: unknown) => report(words, error),
    )
  const readRefused = (): readonly KeptRefusal[] => readList(keptRefusals, REFUSED, `the calls Safety refused, kept at ${REFUSED}, do not read, so the list of refused calls starts empty`)
  const keepRefused = (refusals: readonly KeptRefusal[]): Promise<void> => keepList(REFUSED, refusals, "a call Safety refused was not kept in this daemon's state, so a restart does not list it")
  const judged = gate(checker, safety, lookup, turns, world, life.signal, refusing, heard, { before: readRefused(), keep: keepRefused })
  const homeOn = (): MachineId | null => {
    const home = root()
    return home === null ? null : (getTendy(lookup.now(), home)?.machine ?? null)
  }
  const recentCalls = openRecentCalls(writer, world.clock, (tendy) => getTendy(lookup.now(), tendy) !== null, report)

  const answered = (answer: Answer): Settled => ({ kind: "answered", answer })

  const unreached = (why: string): Settled => ({ kind: "failed", refusal: refusal("unreachable", why) })

  const runTool = async (on: Opening, call: CallName, tool: Tool, input: Json, signal: AbortSignal): Promise<Settled> => {
    const decoded = ((): { readonly kind: "decoded"; readonly input: unknown } | { readonly kind: "refused"; readonly answer: Answer } => {
      try {
        return { kind: "decoded", input: validateToolInput(tool.input, input) }
      } catch (error) {
        if (error instanceof InputShapeRefused) return { kind: "refused", answer: refused("invalid", `${call}: ${error.message}`) }
        throw error
      }
    })()
    if (decoded.kind === "refused") return answered(decoded.answer)
    if (signal.aborted) return cancelled(signal)
    const opened = openTend(on)
    const over = new AbortController()
    const stopped = Promise.withResolvers<Settled>()
    const stop = (): void => stopped.resolve(cancelled(signal))
    signal.addEventListener("abort", stop, { once: true })
    const late = sleep(world.clock, TOOL_DEADLINE_MS, over.signal).then(
      (): Settled => {
        const why = `${call} did not answer within ${TOOL_DEADLINE_MS / 1000} s, so it was cancelled. ${tool.onlyReads ? "It only reads, so calling it again changes nothing." : "It had started and it changes things, so look whether its change was made before calling it again."}`
        report(`${call} ran past its deadline`, new Error(why))
        return unreached(why)
      },
      () => new Promise<Settled>(() => {}),
    )
    const calling = Promise.resolve()
      .then(() => held(call, () => tool.call(opened.tend, decoded.input as never)))
      .then(answered)
      .catch((error: unknown): Settled => {
        if (!opened.tend.signal.aborted) report(`${call} crashed`, error)
        return unreached(`${call} failed: ${wordsOf(error)}`)
      })
    try {
      return await Promise.race([calling, stopped.promise, late])
    } finally {
      signal.removeEventListener("abort", stop)
      over.abort()
      opened.end()
    }
  }

  const through = async (check: CheckId, claimed: Caller, name: string, input: Json, madeBy: MadeBy, signal: AbortSignal): Promise<Settled> => {
    if (signal.aborted) return cancelled(signal)
    const parsed = CallName.parse(name)
    if (parsed.kind === "refused") return answered(refused("invalid", `${name} is not a call: name it toolkit.tool`))
    const call = parsed.id
    const admission = admit.admit({ caller: claimed, call, input })
    if (admission.kind === "refused") return answered({ kind: "refused", refusal: admission.refusal })
    if (signal.aborted) return cancelled(signal)
    const caller = admission.admitted.caller
    const code = registry()
    const found = toolFor(caller, call)
    if (found === null && isOpen(code, call)) return answered(refused("denied", unfilledWords(call)))
    if (found === null) return answered(refused({ kind: "unknown", closest: closest(call, caller.role === null ? [] : (code.role(caller.role)?.tools ?? [])) }, `no tool is called ${call}`))
    const { tool, toolkit } = found
    const gated: GatedCall = { check, caller, gated: { kind: "tool", call, input, onlyReads: tool.onlyReads }, at: nowAt(world.clock), madeBy }
    if (caller.kind === "person") {
      const heard = await checker.check(gated)
      if (heard.kind === "refused") return answered(heard.by === null ? refused("denied", `${call} was refused: ${heard.reason}`) : refusedBy(heard.by, call, heard.reason))
      return runTool(opening(caller, madeBy, toolkitStore(toolkit), toolkit), call, tool, input, signal)
    }
    const judgment = await judged.judge(gated, signal).catch((error: unknown) => {
      if (signal.aborted) return null
      throw error
    })
    if (judgment === null || signal.aborted) return cancelled(signal)
    if (judgment.kind === "pending") return answered(queued(`the gate to decide ${check}`, "gate"))
    if (judgment.kind === "refused") return answered(judgment.by === null ? refused("denied", `${call} was refused: ${judgment.reason}`) : refusedBy(judgment.by, call, judgment.reason))
    const result = await runTool(opening(caller, madeBy, toolkitStore(toolkit), toolkit), call, tool, input, signal)
    if (caller.kind === "tendy" && caller.who.kind === "tendy" && result.kind === "answered" && result.answer.kind !== "refused") owing.made(caller.who.tendy, call)
    return result
  }

  const called = async (caller: Caller, name: string, input: Json, madeBy: MadeBy, from: AbortSignal | null): Promise<Answer> => {
    const check = CheckId.spelled(`check-${world.ids.mint()}`)
    const stop = new AbortController()
    const startedAt = nowAt(world.clock)
    const signal = AbortSignal.any(from === null ? [life.signal, stop.signal] : [life.signal, stop.signal, from])
    const settled = through(check, caller, name, input, madeBy, signal).catch((error: unknown): Settled => {
      report(`${name} failed in the runtime`, error)
      return unreached(`${name} failed: ${wordsOf(error)}`)
    })
    live.set(check, { line: { check, caller, call: name, since: startedAt }, stop, settled: settled.then(settledAnswer) })
    try {
      const result = await settled
      if (caller.who.kind === "tendy" && getTendy(lookup.now(), caller.who.tendy) !== null) {
        recentCalls.record(caller.who.tendy, { call: name, at: startedAt, outcome: callOutcomeFrom(result) })
      }
      return settledAnswer(result)
    } finally {
      live.delete(check)
    }
  }

  const startKept = async (scope: readonly string[], asked: Once, key: string, run: (claim: Claim | null) => Promise<Answer>): Promise<Answer> => {
    const part = partKeyIn(["starts", ...scope, key])
    if (part === null) return refused("invalid", START_KEY_TOO_LONG)
    const first = keptOf(writer.doc().part(part))
    if (first !== null) return startedAgain(key, first, asked, endedBy(first.tendy) === null)
    return run((tendy) => [part, { tendy, ...asked }])
  }

  const startOnce = (scope: readonly string[], asked: Once, key: string, run: (claim: Claim | null) => Promise<Answer>): Promise<Answer> => {
    const named = [...scope, key].join(" ")
    const kept = (): Promise<Answer> => startKept(scope, asked, key, run)
    const before = starting.get(named)
    const next = before === undefined ? kept() : before.then(kept, kept)
    starting.set(named, next)
    void next.finally(() => {
      if (starting.get(named) === next) starting.delete(named)
    }).catch(() => undefined)
    return next
  }

  const gatedStart = async (by: Hand, begun: TendyStart, helping: ToolkitId | null, handed: readonly Handed[], pressed: Pressed | null, claim: Claim | null, fork: Forking): Promise<Answer> => (begun.route === null ? homeUnheard(begun.parent) : null) ?? start(by, begun, helping, handed, pressed, claim, fork)

  const scopeOf = (by: Hand, made: Made): readonly string[] => {
    if (made.kind === "helping") return ["supervisor", made.owner, made.toolkit]
    return by.kind === "tendy" ? [by.tendy] : [by.kind]
  }

  const partsOf = (made: Made): readonly HandedPart[] => (made.kind === "handing" ? made.parts.map((part) => ({ toolkit: made.toolkit, part })) : [])

  const startKeyed = (by: Hand, made: Made, input: TendyStart, run: (bare: TendyStart, claim: Claim | null) => Promise<Answer>): Promise<Answer> => {
    const unkeyed = onceRefusal(input)
    if (unkeyed !== null) return Promise.resolve(unkeyed)
    if (input.once === null) return run(input, null)
    const bare: TendyStart = { ...input, once: null }
    return startOnce(scopeOf(by, made), onceOf(input, machine, partsOf(made)), input.once, async (claim) => {
      const answer = await run(bare, claim)
      const tendy = startedBy(answer)
      if (tendy === null || claim === null) return answer
      const [part, kept] = claim(tendy)
      await writer.commit((doc) => (doc.part(part) === null ? new Map([[part, kept]]) : new Map()))
      return answer
    })
  }

  const helperStart = async (made: Extract<Made, { readonly kind: "helping" }>, input: TendyStart, claim: Claim | null): Promise<Answer> => {
    const own = registry().toolkit(made.toolkit)
    if (own === null) return refused({ kind: "unknown", closest: [] }, `no toolkit is called ${made.toolkit}`)
    if (own.supervises?.helpers.includes(input.role) !== true) return refused("denied", notAHelperWords(own, input.role))
    return helperParentRefusal(made.toolkit, made.owner, input) ?? briefed(input.role, input.brief, made.owner, []) ?? gatedStart(TEND, input, made.toolkit, [], null, claim, null)
  }

  const briefed = (role: RoleId, brief: string, under: TendyId, handed: readonly Handed[]): Answer | null => {
    const code = registry()
    if (code.role(role) === null) return null
    return briefRefusal(callsPicked(code), holding.starting(role, getTendy(lookup.now(), under), handed).tools.map((one) => one.call), role, brief)
  }

  const startsUnder = (caller: Caller, place: Place): TendyId => {
    if (caller.kind === "person" || caller.who.kind !== "tendy") return caller.garden
    return place === "beside" ? caller.garden : caller.who.tendy
  }

  const unheard = (caller: Caller, to: TendyId): Answer | null => {
    if (caller.kind !== "supervisor") return null
    const roster = lookup.now()
    if (getTendy(roster, to)?.helping === caller.toolkit) return null
    if (!supervisorsOver(roster, registry().supervising(), to).some((one) => one.toolkit === caller.toolkit)) return null
    return refused("denied", unheardWords(roster, caller.toolkit, to))
  }

  const listen = async (caller: Caller, source: ListenerSource): Promise<Answer> => {
    if (caller.kind !== "tendy") return refused("denied", ONLY_A_TENDY_LISTENS)
    const tendy = caller.who.tendy
    if (source.every < LOOKS_AT_LEAST_MS) return refused("invalid", `${source.id}: every is at least ${LOOKS_AT_LEAST_MS} ms, the shortest a listener may wait between looks, and this one is ${source.every} ms`)
    const written = world.clock.now()
    let answer = automations(tendy) === "on" ? doneAll({ listening: source.id, firstLook: stampOf(written + source.every) }) : doneAll({ kept: source.id, looks: AUTOMATIONS_OFF })
    await writer.commit((doc) => {
      const own = writtenBy(doc, tendy)
      if (own.length < LISTENERS_AT_MOST || own.some((one) => one.id === source.id)) return new Map<PartKey, Json | null>([[writtenPart(tendy, source.id), { every: source.every, when: source.when, then: source.then }], [lookPart(tendy, source.id), written]])
      answer = refused("invalid", `a Tendy holds at most ${LISTENERS_AT_MOST} listeners, and you hold ${own.length}: remove one with unlisten before you add ${source.id}`)
      return new Map()
    })
    if (answer.kind === "done") listened()
    return answer
  }

  const unlisten = async (caller: Caller, id: ListenerId): Promise<Answer> => {
    if (caller.kind !== "tendy") return refused("denied", ONLY_A_TENDY_LISTENS)
    const tendy = caller.who.tendy
    const own = writtenBy(writer.doc(), tendy)
    if (!own.some((one) => one.id === id)) return refused({ kind: "unknown", closest: closest(id, own.map((one) => one.id)) }, `no listener of yours is called ${id}`)
    await writer.commit(() => new Map<PartKey, Json | null>([[writtenPart(tendy, id), null], [lookPart(tendy, id), null]]))
    listened()
    return done("unlistened", id)
  }

  const ownRun = async (name: string, input: Json, from: AbortSignal | null): Promise<Answer> => {
    const parsed = CallName.parse(name)
    if (parsed.kind === "refused") return refused("invalid", `${name} is not a call: name it toolkit.tool`)
    const call = parsed.id
    const over = root()
    if (over === null) return refused({ kind: "unknown", closest: [] }, `${call} is run over the root's garden, and no Home is known to this daemon yet: start Home, or ask again once the machine it runs on has listed it`)
    const tool = registry().tool(call)
    if (tool === null) return refused({ kind: "unknown", closest: closest(call, Object.keys(registry().toolkit(toolkitOf(call))?.tools ?? {}).map((one) => `${toolkitOf(call)}.${one}`)) }, `no tool is called ${call}`)
    const signal = AbortSignal.any(from === null ? [life.signal] : [life.signal, from])
    return settledAnswer(await runTool(toolkitHand(over, toolkitOf(call), { kind: "caller" }), call, tool, input, signal))
  }

  const roleNow = (tendy: TendyId): RoleId => getTendy(lookup.now(), tendy)?.role ?? UNWORN

  const pairOf = (by: TendyId, tendy: TendyId): { readonly kind: "pair"; readonly from: RosterEntry; readonly to: RosterEntry } | { readonly kind: "refused"; readonly answer: Answer } => {
    const roster = lookup.now()
    const from = getTendy(roster, by)
    const to = getTendy(roster, tendy)
    if (from === null || to === null) return { kind: "refused", answer: refused({ kind: "unknown", closest: closest(tendy, roster.entries.map((one) => one.id)) }, `no Tendy ${from === null ? by : tendy} is alive`) }
    return { kind: "pair", from, to }
  }

  const handTo = async (by: TendyId, toolkit: ToolkitId, tendy: TendyId, part: PartName): Promise<Answer> => {
    const pair = pairOf(by, tendy)
    if (pair.kind === "refused") return pair.answer
    return handRefusal(registry(), toolkit, part, pair.from, pair.to, handedTo(tendy)) ?? hand(tendy, { toolkit, part, by })
  }

  const takeBackFrom = async (by: TendyId, toolkit: ToolkitId, tendy: TendyId, part: PartName): Promise<Answer> => {
    const pair = pairOf(by, tendy)
    if (pair.kind === "refused") return pair.answer
    return belowRefusal(pair.from, pair.to) ?? takeBack(tendy, toolkit, part)
  }

  const ownStart = (by: TendyId, garden: TendyId, role: RoleId, place: Place): TendyId | Answer => givenRoleRefusal(registry(), roleNow(by), role) ?? (place === "beside" ? garden : by)

  const startAs = async (by: Hand, made: Made, claim: Claim | null, input: TendyStart, fork: Forking): Promise<Answer> => {
    const drawn = made.kind === "pressed" ? briefed(input.role, input.brief, input.parent, []) : null
    if (drawn !== null) return drawn
    if (made.kind === "helping") return helperStart(made, input, claim)
    if (by.kind === "person") return gatedStart(by, input, null, [], made.kind === "pressed" ? made.pressed : null, claim, null)
    if (by.kind !== "tendy") return notWired("a start through tendies.start made by anyone but the person, a Tendy or a supervisor")
    const handed = partsOf(made).map((one): Handed => ({ ...one, by: by.tendy }))
    const wrong = handed.flatMap((one) => partRefusal(registry(), one.toolkit, one.part) ?? [])[0] ?? (made.kind === "handing" ? handedParentRefusal(by.tendy, input) : null)
    if (wrong !== null) return wrong
    const place = tendyStartRefusal(lookup.now(), registry(), by.tendy, input, (role, brief, parent) => briefed(role, brief, parent, handed))
    if (typeof place !== "string") return place
    return gatedStart(by, input, null, handed, null, claim, fork)
  }

  const forkedStart = (by: Hand, made: Made, input: TendyStart): Promise<Answer> => {
    if (by.kind !== "tendy") return Promise.resolve(notWired("a start from the conversation of anyone but a Tendy"))
    return startKeyed(by, made, input, (bare, claim) => startAs(by, made, claim, bare, { starter: by.tendy, unforkable: "fresh" }))
  }

  const madeOf = (tend: Tend, handing: Handing): Made => {
    const caller = tend.caller
    if (caller.kind === "supervisor") return { kind: "helping", toolkit: caller.toolkit, owner: caller.owner }
    if (handing !== null) return { kind: "handing", toolkit: handing.toolkit, parts: handing.parts }
    return tend.madeBy.kind === "pressed" ? { kind: "pressed", pressed: tend.madeBy.pressed } : ASKED
  }

  const startBy = async (tend: Tend, input: TendyStart, handing: Handing): Promise<Answer> => {
    const made = madeOf(tend, handing)
    const elsewhere = input.machine !== null && input.machine !== machine
    if (handing !== null && handing.from === "conversation") return forkedRefusal(input, machine) ?? forkedStart(tend.caller.who, made, input)
    if (elsewhere && (made.kind === "helping" || made.kind === "handing")) return refused("invalid", `a helper and a start that hands parts run on this machine, ${machine}, beside the toolkit that starts them: name ${machine} or no machine`)
    if (elsewhere && made.kind === "pressed") return refused("invalid", `a press starts its Tendy on the machine its board is on, ${machine}: draw it naming ${machine} or no machine, or on the board of a Tendy on ${input.machine} to start it there`)
    return options.startIn(tend.caller.who, made, input, tend.signal)
  }

  const host: Host = {
    call: (tend, call, input) => called(tend.caller, call, input, tend.madeBy, tend.signal),
    onMachine: (tend, machine, call, input) => onMachine(machine, call, input, tend.signal),
    start: startBy,
    fork: async (tend, role, brief, place, name) => {
      const caller = tend.caller
      if (caller.kind !== "tendy" || caller.who.kind !== "tendy") return notWired("a fork asked by anyone but a Tendy")
      const refusing = briefed(role, brief, startsUnder(caller, place), [])
      if (refusing !== null) return refusing
      const parent = ownStart(caller.who.tendy, caller.garden, role, place)
      return typeof parent === "string" ? options.fork(caller.who.tendy, parent, role, name, brief) : parent
    },
    hand: async (tend, toolkit, tendy, part) => asTendy(tend.caller, refused("denied", HANDED_BY_ITS_TOOLKIT), (by) => handTo(by, toolkit, tendy, part)),
    takeBack: async (tend, toolkit, tendy, part) => asTendy(tend.caller, refused("denied", HANDED_BY_ITS_TOOLKIT), (by) => takeBackFrom(by, toolkit, tendy, part)),
    holds: (_tend, toolkit, tendy) => handedTo(tendy).filter((one) => one.toolkit === toolkit).map((one) => one.part),
    end: (tend, tendy, why) => end(tend.caller.who, tendy, tend.caller.kind === "supervisor" ? `${tend.caller.toolkit} ended it: ${why}` : why),
    rename: (tend, tendy, name) => rename(tend.caller.who, tendy, name),
    move: (tend, tendy, parent) => move(tend.caller.who, tendy, parent),
    repositories: async (tend) => asTendy(tend.caller, refused("denied", REPOSITORY_BY_A_TENDY), (tendy) => options.repositories(tendy)),
    chooseRepository: async (tend, garden, repository) =>
      asTendy(tend.caller, refused("denied", REPOSITORY_BY_A_TENDY), (tendy) => {
        const why = chooserRefusal(lookup.now(), tendy, garden)
        return why === null ? options.chooseRepository(garden, repository) : refused("denied", why)
      }),
    proposeDeletion: (tend, tendy, why) => proposeDeletion(tend.caller.who, tendy, why),
    archived: (tend) => {
      const own = actsFor(tend.caller)
      return archived().filter((one) => one.parent === own)
    },
    above: (tend, at) => above(actsFor(tend.caller), at),
    takeRole: async (tend, role) => asTendy(tend.caller, refused("denied", ROLE_TAKEN_BY_ITS_TENDY), (tendy) => givenRoleRefusal(registry(), roleNow(tendy), role) ?? takeRole(tendy, role, tend.caller.who, tend.madeBy)),
    changeRole: async (tend, tendy, role) => asTendy(tend.caller, refused("denied", ROLE_TAKEN_BY_ITS_TENDY), (by) => givenRoleRefusal(registry(), roleNow(by), role) ?? takeRole(tendy, role, tend.caller.who, tend.madeBy)),
    leaveResult: async (tend, outcome, words) => asTendy(tend.caller, refused("denied", RESULT_LEFT_BY_ITS_TENDY), (tendy) => leaveResult(tendy, outcome, words)),
    resultOf: (_tend, tendy) => resultOf(tendy),
    proposeName: async (tend, name) => asTendy(tend.caller, refused("denied", NAME_PROPOSED_BY_ITS_TENDY), (tendy) => proposeName(tendy, name)),
    stand: async (tend, line) => asTendy(tend.caller, refused("denied", STANDING_SET_BY_ITS_TENDY), (tendy) => stand(tendy, line)),
    compact: async (tend, keep) => asTendy(tend.caller, refused("denied", COMPACTED_BY_ITS_TENDY), (tendy) => compactItself(tendy, keep)),
    ask: (tend, raised) => ask(tend.caller.who, raised),
    revise: (tend, revision) => revise(tend.caller.who, revision),
    trouble: async (tend, toolkit, tendies, trouble) => asTendy(tend.caller, refused("denied", TROUBLE_SHOWN_BY_ITS_TOOLKIT), (owner) => owing.trouble(owner, toolkit, tendies, trouble)),
    withdraw: (tend, id, why) => withdraw(tend.caller.who, id, why),
    close: (tend, id, why, answeredElsewhere) => close(tend.caller.who, id, why, answeredElsewhere),
    mail: async (tend, to, body) => (tend.caller.kind === "person" && tend.madeBy.kind === "pressed" ? say(to, body, tend.madeBy.pressed) : (unheard(tend.caller, to) ?? mail(voiceOf(tend.caller.who, tend.madeBy), to, body))),
    fyi: async (tend, to, body) => unheard(tend.caller, to) ?? fyi(voiceOf(tend.caller.who, tend.madeBy), to, body),
    unfyi: async (tend, to, id) => {
      const parsed = SayId.parse(id)
      return parsed.kind === "id" ? unfyi(voiceOf(tend.caller.who, tend.madeBy), to, parsed.id) : refused("invalid", `${id} is not the id of an fyi: give the id messages.fyi answered`)
    },
    draw: async (tend, toolkit, region, view) => {
      const wrong = drawnRefusal(view, inputOf)
      if (wrong !== null) return refused("invalid", wrong)
      const drawer = drawerOf(tend.caller, tend.madeBy, toolkit)
      return drawer === null ? NOT_ITS_TENDY : draw(drawer.board, region, view, drawer.made)
    },
    page: async (tend, toolkit, region, id, body) => {
      const wrong = pageRefusal(body, inputOf)
      if (wrong !== null) return refused("invalid", wrong)
      const drawer = tend.caller.kind === "tendy" ? drawerOf(tend.caller, tend.madeBy, toolkit) : null
      return drawer === null ? NOT_ITS_TENDY : page(drawer.board, region, id, body, drawer.made)
    },
    propose: async (tend, edit) => asTendy(tend.caller, refused("denied", PROPOSED_BY_ITS_TENDY), (tendy) => propose(tendy, edit)),
    describe,
    described,
    reply: (tend, thread, body) => comments.reply(tend.caller.who, thread, body),
    resolve: (tend, thread, resolved) => comments.resolve(tend.caller.who, thread, resolved),
    threads: (tend) => asTendy(tend.caller, [], (tendy) => comments.threads(tendy)),
    board: (tend, tendy) => (reaches(lookup.now(), tend.caller.who, tendy) ? board(tendy) : { kind: "refused", why: unseenBoardWords(tendy) }),
    sources: () => sources(),
    code: () => code(),
    listen: (tend, source) => listen(tend.caller, source),
    unlisten: (tend, id) => unlisten(tend.caller, id),
    listeners: (tend) => asTendy(tend.caller, [], (tendy) => heldBy(writer.doc(), tendy, automations(tendy) === "on")),
    push: async (tend, push) => asTendy(tend.caller, noWorktree(tend.caller), (tendy) => worktree.push(tendy, push, tend.signal)),
    squash: async (tend, base, message) => asTendy(tend.caller, noWorktree(tend.caller), (tendy) => worktree.squash(tendy, base, message, tend.signal)),
    land: async (tend) => asTendy(tend.caller, refused("invalid", LANDED_BY_ITS_TENDY), (tendy) => worktree.land(tendy, tend.signal)),
    worktree: async (tend) => asTendy(tend.caller, { kind: "none", why: `a ${tend.caller.kind} has no worktree of its own` }, (tendy) => worktree.here(tendy)),
    fetched: (tend) => fetched(tend.caller.garden),
    moveWorktree: async (tend, tendy, to, leaving) => {
      if (tend.caller.kind === "toolkit") return to.kind === "off" ? worktree.move(tendy, to, leaving, tend.signal) : refused("invalid", TOOLKIT_MOVES_OFF)
      return asTendy(tend.caller, refused("invalid", `a ${tend.caller.kind} has no worktree of its own; only a Tendy moves its worktree, or the worktree of a Tendy one level below it`), (me) => {
        const moved = getTendy(lookup.now(), tendy)
        if (tendy === me || moved?.parent === me) return worktree.move(tendy, to, leaving, tend.signal)
        return refused("denied", `${moved?.name ?? tendy} is not you nor a Tendy one level below you: a worktree is moved by its own Tendy or the Tendy one level above it`)
      })
    },
    give: async (tend, path, label) => (tend.caller.kind === "tendy" && tend.madeBy.kind === "caller" ? give(tend.caller.who.tendy, path, label) : refused("denied", GIVEN_BY_A_TENDY)),
    step: (_tend, _name, work) => work(),
    setting: (tend, id) => setting(tend.caller.garden, id),
    items: (tend, id) => items(tend.caller.garden, id),
    roster: (tend) => seenBy(lookup.now(), tend.caller.who),
    startable: () => takeable(),
    opensRole: (tend) => asTendy(tend.caller, false, (tendy) => opensRole(tendy)),
    covered: (tend) => coveredFor(lookup.now(), tend.caller),
    told: (tendy) => told(tendy),
    refused: (tend) => refusedSeen(judged.refusals(), seenBy(lookup.now(), tend.caller.who)),
    supervises: (toolkit) => (registry().toolkit(toolkit)?.supervises ?? null) !== null,
    calls: (tend, tendy): CallsRead => {
      const entry = getTendy(lookup.now(), tendy)
      if (entry === null || !reaches(lookup.now(), tend.caller.who, tendy)) return { kind: "refused", why: unseenCallsWords(tendy) }
      if (entry.machine !== machine) return { kind: "refused", why: awayCallsWords(entry, machine) }
      return { kind: "calls", calls: recentCalls.of(tendy) }
    },
    troubles: () => troubles(),
    openAsks: () => openAsks(),
  }

  const boardOf = (board: Subject): TendyId | null => {
    if (board.kind === "tendy") return board.tendy
    return board.kind === "home" ? root() : null
  }

  const inputOf: InputOf = (tool) => {
    const parsed = CallName.parse(tool)
    return parsed.kind === "refused" ? null : (registry().tool(parsed.id)?.input ?? null)
  }

  const pressOn = async (board: Subject, sent: Sent, from: AbortSignal | null): Promise<Answer> => {
    const tendy = boardOf(board)
    if (tendy === null) return refused("invalid", `a press is made on a Tendy's board, and the ${board.kind} board ${board.kind === "home" ? "has no Home known to this daemon yet" : "holds none"}`)
    const held = pressHeld(tendy, sent, inputOf)
    if (held.kind === "refused") return held.answer
    const { label, tool } = held.press
    const input = held.input
    const pressed: Pressed = { label, tool, input, region: sent.region, drawnBy: held.drawnBy, at: nowAt(world.clock) }
    const answer = await called(personCaller(tendy), tool, input, { kind: "pressed", pressed }, from)
    const ended = pressEndedOf(answer)
    await keepPressed(tendy, { pressed, ended })
    if (ended.kind === "ran") judged.pressed(tendy)
    return answer
  }

  const tellOn = async (board: Subject, region: RegionId, words: string): Promise<Answer> => {
    const tendy = boardOf(board)
    if (tendy === null) return refused("invalid", `a page sends words to the Tendy whose board it is on, and the ${board.kind} board ${board.kind === "home" ? "has no Home known to this daemon yet" : "holds none"}`)
    const over = pageToldRefusal(words)
    return over === null ? pageTell(tendy, region, words) : refused("invalid", over)
  }

  const repositoryChosen = (garden: TendyId): boolean => repositoryOf(setting(garden, REPOSITORY)) !== ""

  const judgeOwn = async (tendy: TendyId, gated: Gated, from: AbortSignal | null): Promise<GateAnswer> => {
    const entry = getTendy(lookup.now(), tendy)
    if (entry === null) return { kind: "refuse", reason: notOnRoster(tendy) }
    const holdsNone = programToolRefusal(registry(), entry, gated, repositoryChosen)
    if (holdsNone !== null) return { kind: "refuse", reason: holdsNone }
    const caller = tendyCaller(entry)
    const check = CheckId.spelled(`check-${world.ids.mint()}`)
    const signal = AbortSignal.any(from === null ? [life.signal] : [life.signal, from])
    const call: GatedCall = { check, caller, gated, at: nowAt(world.clock), madeBy: { kind: "caller" } }
    const judgment = await judged.judge(call, signal).catch((error: unknown) => {
      if (signal.aborted) return null
      throw error
    })
    if (judgment === null) return { kind: "refuse", reason: `the call was cancelled before the gate decided: ${wordsOf(signal.reason)}` }
    if (judgment.kind === "allowed") return stillHeld(registry(), lookup.now(), tendy, gated, repositoryChosen)
    if (judgment.kind === "pending") return { kind: "refuse", reason: `the gate had not decided ${check} when it stopped waiting, so the call did not run` }
    return { kind: "refuse", reason: judgment.by === null ? judgment.reason : `${judgment.by} refused it: ${judgment.reason}` }
  }

  const readUnfinished = (): readonly Unfinished[] =>
    readList(unfinishedCodec, UNFINISHED, `the toolkits' ended hooks that did not finish, kept at ${UNFINISHED}, do not read, so this daemon runs none of them again`).map((one) => ({ ...one, by: one.by ?? endedBy(one.tendy) ?? TEND }))
  let unfinished = readUnfinished()
  const runningEnds = new Set<string>()
  const saidOfEnds = new Map<string, string>()

  const keptUnfinished = (next: readonly Unfinished[], words: string): Promise<void> => {
    unfinished = next
    return keepList(UNFINISHED, unfinished as unknown as readonly Json[], words)
  }

  const finished = async (one: Unfinished): Promise<void> => {
    if (!unfinished.some((kept) => sameEnding(kept, one))) return
    await keptUnfinished(unfinished.filter((kept) => !sameEnding(kept, one)), `${one.tool}.ended for ${one.tendy} finished, and this daemon's state document still keeps it to run again`)
  }

  const unfinishedAgain = async (one: Unfinished): Promise<void> => {
    if (unfinished.some((kept) => sameEnding(kept, one))) return
    const next = [...unfinished, one]
    const dropped = next.slice(0, Math.max(0, next.length - UNFINISHED_AT_MOST))
    dropped.forEach((old) => report(`${old.tool}.ended for ${old.tendy} is no longer run again: ${UNFINISHED_AT_MOST} ended hooks that did not finish are kept, as many as this daemon keeps`, new Error(`${one.tool}.ended for ${one.tendy} did not finish after it`)))
    await keptUnfinished(next.slice(dropped.length), `${one.tool}.ended for ${one.tendy} did not finish, and this daemon's state document did not keep it, so a restart does not run it again`)
  }

  const endOnce = async (one: Unfinished): Promise<void> => {
    const key = `${one.tool}/${one.tendy}`
    if (runningEnds.has(key)) return
    const toolkit = registry().toolkit(one.tool)
    if (toolkit === null) {
      report(`${one.tool}.ended for ${one.tendy} is not run again: no toolkit ${one.tool} is loaded`, new Error("its toolkit is no longer in the code"))
      await finished(one)
      return
    }
    runningEnds.add(key)
    const opened = openTend(toolkitHand(one.garden, one.tool, { kind: "caller" }))
    const over = new AbortController()
    const late = sleep(world.clock, TOOL_DEADLINE_MS, AbortSignal.any([over.signal, life.signal])).then(
      () => Promise.reject(new Error(`it was still running after ${TOOL_DEADLINE_MS / 1000} s`)),
      () => (life.signal.aborted ? Promise.reject(life.signal.reason) : new Promise<never>(() => {})),
    )
    const running = Promise.resolve().then(() => toolkit.ended(opened.tend, { tendy: one.tendy, by: one.by }))
    void running.finally(() => runningEnds.delete(key)).catch(() => undefined)
    try {
      await Promise.race([running, late])
      saidOfEnds.delete(key)
      await finished(one)
    } catch (error) {
      const why = String(error)
      if (saidOfEnds.get(key) !== why) report(`What ${toolkit.name} does when ${archived().find((left) => left.id === one.tendy)?.name ?? "a Tendy"} ends did not finish, and Tend runs it again when a link connects`, error)
      saidOfEnds.set(key, why)
      await unfinishedAgain(one)
    } finally {
      over.abort()
      opened.end()
    }
  }

  const tracked = (one: Unfinished): void => {
    const ran = endOnce(one)
    endings.add(ran)
    void ran.finally(() => endings.delete(ran)).catch(() => undefined)
  }

  const ending = (left: Known): void => {
    const code = registry()
    const by = endedBy(left.entry.id) ?? TEND
    new Set([...left.held, ...toolkitsInUse(code, holding, lookup.now().entries)]).forEach((id) => {
      if (code.toolkit(id) !== null) tracked({ tool: id, tendy: left.entry.id, garden: standsIn(left.entry), by })
    })
  }

  const endAllAgain = (): void => {
    unfinished.forEach(tracked)
  }

  let known = new Map<TendyId, Known>()
  lookup.watch((roster) => {
    const left = [...known.values()].filter((one) => getTendy(roster, one.entry.id) === null)
    known = new Map(roster.entries.map((entry) => [entry.id, { entry, held: holding.holds(entry).toolkits }]))
    left.filter((one) => one.entry.machine === machine).forEach(ending)
  }, life.signal)

  return {
    start: (by, made, claim, input) => startAs(by, made, claim, input, null),
    startKeyed,
    startBy: (tend, input) => startBy(tend, input, null),
    call: (tendy, call, input, signal) => {
      const entry = getTendy(lookup.now(), tendy)
      const claimed: Caller = entry === null ? { kind: "tendy", who: { kind: "tendy", tendy }, role: UNWORN, garden: tendy } : tendyCaller(entry)
      return called(claimed, call, input, { kind: "caller" }, signal)
    },
    press: (garden, call, input, signal) => {
      const roster = lookup.now()
      if (getTendy(roster, garden) === null) return Promise.resolve(refused({ kind: "unknown", closest: closest(garden, roster.entries.map((entry) => entry.id)) }, `no garden ${garden} is on the roster`))
      return called(personCaller(garden), call, input, { kind: "caller" }, signal)
    },
    pressOn,
    tellOn,
    fields: (tool) => {
      const schema = inputOf(tool)
      return schema === null ? null : fieldsTaken(schema)
    },
    run: ownRun,
    judge: judgeOwn,
    live: () => [...live.values()].map((one) => one.line),
    cancel: (check) => {
      const found = live.get(check)
      if (found === undefined) return false
      found.stop.abort(new Error(`${check} was cancelled by its id`))
      return true
    },
    journal: () => judged.journal(),
    outages: () => reviews.now((subject) => safety(subject) === "reviewing"),
    allowOnce: (check, by) => judged.allowOnce(check, by),
    dismiss: (check, by) => judged.dismiss(check, by),
    toolkitHand: toolkitHand,
    supervisorHand,
    handedHand,
    tendyHand: (entry, from, madeBy) => (from.kind === "toolkit" ? opening(tendyCaller(entry), madeBy, toolkitStore(from.toolkit), from.toolkit) : opening(tendyCaller(entry), madeBy, tendyStore(entry.id), null)),
    endAgain: async (connected, signal) => {
      connected(endAllAgain, signal)
      endAllAgain()
      while (!signal.aborted) {
        await sleep(world.clock, ASK_AGAIN_MS, signal).catch(() => undefined)
        if (!signal.aborted) endAllAgain()
      }
    },
    stop: async () => {
      life.abort(new Error("the daemon is stopping"))
      await Promise.allSettled([...[...live.values()].map((one) => one.settled), ...endings])
      await recentCalls.end()
    },
  }
}
