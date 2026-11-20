import { CheckId, closest, decodeWith, isRecord, list, RoleId, startedBy, struct, TendyId as TendyIdCodec, text, type Answer, type Ask, type Automations, type AskId, type At, type BoardEdit, type GateAnswer, type Hand, type Json, type PageBody, type PageId, type RegionId, type SettingId, type TendyId, type View } from "../../../../packages/protocol/src/index"
import { InputShapeRefused, validateActionInput } from "../../../../packages/tend/src/action-schema"
import { done, doneAll, queued, refused } from "../../../../packages/tend/src/answers"
import type { Action } from "../../../../packages/tend/src/declare"
import { notAHelperWords } from "../../../../packages/tend/src/helpers"
import { CallName, toolOf, type ListenerId, type ToolId } from "../../../../packages/tend/src/ids"
import {
  coveredFor,
  getTendy,
  personCaller,
  seenBy,
  standsIn,
  supervisorCaller,
  supervisorsOver,
  tendyCaller,
  toolCaller,
  unheardWords,
  weigh,
  type Admit,
  type Allowed,
  type Caller,
  type Checker,
  type Gated,
  type GatedCall,
  type MadeBy,
  type Over,
  type RosterEntry,
  type ArchivedEntry,
  type TendyLookup,
  type Telling,
} from "../../../../packages/tend/src/ports"
import { GIVEN_BY_A_TENDY, hear, NAME_PROPOSED_BY_ITS_TENDY, openTend, parsePlace, PROPOSED_BY_ITS_TENDY, refusedBy, RESULT_LEFT_BY_ITS_TENDY, ROLE_TAKEN_BY_ITS_TENDY, TOOL_DEADLINE_MS, withTend, wordsOf, type Host, type Opening, type Place, type McpProxyAsk, type SettingValue, type Store } from "../../../../packages/tend/src/tend"
import { sleep, type MachineId, type World } from "../../../../packages/world/src/index"
import type { Comments } from "../comments/index"
import type { Diagnostics } from "../diagnostics/index"
import { gate, type Check, type GateTurns, type Safety } from "../gate/index"
import { toolsPicked, type Registry } from "../registry/index"
import type { Report } from "../scope/task"
import type { PartKey, Writer } from "../state/index"
import type { WorktreeActs } from "../worktrees/acts"
import { ASK_AGAIN_MS } from "../machines/waiting"
import { briefRefusal, type ListenerSource } from "../../../../packages/tend/src/work"
import { callsPicked } from "./ports"
import { partKey, storeOver } from "./stores"
import { LISTENERS_AT_MOST, LOOKS_AT_LEAST_MS, lookPart, tendyStoreScope, writtenBy, writtenPart } from "./written"

export type RuntimeOptions = {
  readonly world: World
  readonly machine: MachineId
  readonly registry: () => Registry
  readonly lookup: TendyLookup
  readonly admit: Admit
  readonly turns: GateTurns
  readonly safety: (garden: TendyId) => Safety
  readonly writer: Writer
  readonly worktree: WorktreeActs
  readonly report: Report
  readonly start: (by: Hand, parent: TendyId, role: RoleId, brief: string, helping: ToolId | null) => Promise<Answer>
  readonly end: (by: Hand, tendy: TendyId, why: string) => Promise<Answer>
  readonly rename: (by: Hand, tendy: TendyId, name: string) => Promise<Answer>
  readonly proposeDeletion: (by: Hand, tendy: TendyId, why: string) => Promise<Answer>
  readonly archived: () => readonly ArchivedEntry[]
  readonly takeRole: (tendy: TendyId, role: RoleId, madeBy: MadeBy) => Promise<Answer>
  readonly leaveResult: (tendy: TendyId, outcome: string, words: string) => Promise<Answer>
  readonly resultOf: (tendy: TendyId) => Promise<Answer>
  readonly proposeName: (tendy: TendyId, name: string) => Promise<Answer>
  readonly setting: (garden: TendyId, id: SettingId) => SettingValue | null
  readonly mail: (from: Hand, to: TendyId, body: string) => Promise<Answer>
  readonly told: (tendy: TendyId) => Promise<Telling>
  readonly ask: (by: Hand, ask: Ask) => Promise<Answer>
  readonly withdraw: (by: Hand, ask: AskId, why: string) => Promise<Answer>
  readonly close: (by: Hand, ask: AskId, why: string, answeredElsewhere: string | null) => Promise<Answer>
  readonly draw: (tendy: TendyId, region: RegionId, view: View) => Promise<Answer>
  readonly page: (tendy: TendyId, region: RegionId, page: PageId, body: PageBody) => Promise<Answer>
  readonly propose: (tendy: TendyId, edit: BoardEdit) => Promise<Answer>
  readonly comments: Pick<Comments, "reply" | "resolve" | "threads">
  readonly held: Diagnostics["held"]
  readonly listened: () => void
  readonly automations: (tendy: TendyId) => Automations
  readonly root: () => TendyId | null
  readonly onMachine: (machine: string, call: CallName, input: Json, signal: AbortSignal) => Promise<Answer>
  readonly give: (tendy: TendyId, path: string, label: string | null) => Promise<Answer>
  readonly mcpProxy: (asked: McpProxyAsk) => Promise<Answer>
}

export type From = { readonly kind: "role"; readonly role: RoleId } | { readonly kind: "tool"; readonly tool: ToolId } | { readonly kind: "written" }

export type LiveCall = { readonly check: CheckId; readonly caller: Caller; readonly call: string; readonly since: At }

export type Runtime = {
  call(tendy: TendyId, call: string, input: Json, signal: AbortSignal | null): Promise<Answer>
  press(garden: TendyId, call: string, input: Json, signal: AbortSignal | null): Promise<Answer>
  run(call: string, input: Json, signal: AbortSignal | null): Promise<Answer>
  judge(tendy: TendyId, gated: Gated, signal: AbortSignal | null): Promise<GateAnswer>
  live(): readonly LiveCall[]
  cancel(check: CheckId): boolean
  journal(): readonly Check[]
  allowOnce(check: CheckId, by: Hand): Answer
  dismiss(check: CheckId, by: Hand): Answer
  toolHand(garden: TendyId, tool: ToolId, madeBy: MadeBy): Opening
  tendyHand(entry: RosterEntry, from: From, madeBy: MadeBy): Opening
  supervisorHand(over: Over, madeBy: MadeBy): Opening
  endAgain(connected: (heard: () => void, signal: AbortSignal) => void, signal: AbortSignal): Promise<void>
  stop(): Promise<void>
}

export const UNFINISHED = partKey(["endings", "unfinished"])

export const UNFINISHED_AT_MOST = 256

type Unfinished = { readonly tool: ToolId; readonly tendy: TendyId; readonly garden: TendyId }

const unfinishedCodec = list(struct<Unfinished>({ tool: { decode: (value, where, refuse) => text.decode(value, where, refuse) as ToolId }, tendy: TendyIdCodec, garden: TendyIdCodec }))

const sameEnding = (one: Unfinished, other: Unfinished): boolean => one.tool === other.tool && one.tendy === other.tendy

type Live = { readonly line: LiveCall; readonly stop: AbortController; readonly settled: Promise<Answer> }

type Kept = { readonly tendy: TendyId; readonly role: string; readonly brief: string; readonly place: Place }

const UNWORN = RoleId.spelled("unworn")

const TEND: Hand = { kind: "tend" }

const notWired = (verb: string): Answer => refused("unreachable", `${verb} is not wired in the daemon yet`)

const nobodyRuled = (over: readonly Over[], name: string): string => {
  if (over.length === 0) return `no tool supervises ${name}'s calls, so nobody judges what its program runs by itself: add a tool that supervises, and it can run`
  const tools = [...new Set(over.map((one) => one.tool))]
  return `${tools.join(", ")} ${tools.length === 1 ? "supervises" : "supervise"} ${name}, but ${tools.length === 1 ? "rules" : "rule"} on nothing its program runs by itself, so nobody judged this`
}

const NOT_ITS_TENDY = refused("denied", "a board is filled by its Tendy, in its own hand: the person, a supervisor and a tool's own hand fill none")

const cancelled = (signal: AbortSignal): Answer => refused("gone", `the call was cancelled: ${wordsOf(signal.reason)}`)

const AUTOMATIONS_OFF = "not until the person turns automations on in this garden's settings"

const ONLY_A_TENDY_LISTENS = "only a Tendy adds a listener, for itself: a tool and a role declare their own in listens"

const noWorktree = (caller: Caller): Answer => refused("invalid", `a ${caller.kind} has no worktree of its own; only a Tendy pushes or squashes, from its worktree`)

const keptOf = (part: Json | null): Kept | null => {
  if (!isRecord(part) || typeof part.tendy !== "string" || typeof part.role !== "string" || typeof part.brief !== "string" || typeof part.place !== "string") return null
  const place = parsePlace(part.place)
  return place === null ? null : { tendy: part.tendy as TendyId, role: part.role, brief: part.brief, place }
}

export const runtime = (options: RuntimeOptions): Runtime => {
  const { world, machine, registry, lookup, admit, turns, safety, writer, worktree, report, start, end, rename, proposeDeletion, archived, takeRole, leaveResult, resultOf, proposeName, setting, mail, told, ask, withdraw, close, draw, page, propose, comments, held, listened, automations, root, onMachine, give, mcpProxy } = options
  const life = new AbortController()
  const live = new Map<CheckId, Live>()
  const endings = new Set<Promise<void>>()
  const starting = new Map<string, Promise<Answer>>()
  const at = (): At => new Date(world.clock.now()).toISOString()

  const toolStore = (tool: ToolId): Store => storeOver(writer, ["tools", tool])
  const tendyStore = (tendy: TendyId): Store => storeOver(writer, tendyStoreScope(tendy))
  const opening = (caller: Caller, madeBy: MadeBy, store: Store, allowed: readonly Allowed[], tool: ToolId | null): Opening => ({ host, caller, madeBy, world, store, allowed, tool })
  const toolHand = (garden: TendyId, tool: ToolId, madeBy: MadeBy): Opening => opening(toolCaller(garden), madeBy, toolStore(tool), [], tool)
  const supervisorHand = (over: Over, madeBy: MadeBy): Opening => opening(supervisorCaller(lookup.now(), over), madeBy, toolStore(over.tool), [], over.tool)

  const checker: Checker = {
    check: async (gated) => {
      const who = gated.caller.who
      if (who.kind !== "tendy") return { kind: "allowed", allowed: [] }
      const subject = who.tendy
      const code = registry()
      const over = supervisorsOver(lookup.now(), code.supervising(), subject)
      const heard = await hear(over, gated, (tool) => code.tool(tool)?.supervises?.supervisors ?? [], (one) => supervisorHand(one, { kind: "caller" }))
      if (gated.gated.kind !== "tool" && heard.length === 0) return { kind: "refused", reason: nobodyRuled(over, getTendy(lookup.now(), subject)?.name ?? subject), by: null }
      return weigh(heard)
    },
  }
  const judged = gate(checker, safety, lookup, turns, world, life.signal)

  const runTool = async (on: Opening, call: CallName, action: Action, input: Json, signal: AbortSignal): Promise<Answer> => {
    const decoded = ((): { readonly kind: "decoded"; readonly input: unknown } | { readonly kind: "refused"; readonly answer: Answer } => {
      try {
        return { kind: "decoded", input: validateActionInput(action.input, input) }
      } catch (error) {
        if (error instanceof InputShapeRefused) return { kind: "refused", answer: refused("invalid", `${call}: ${error.message}`) }
        throw error
      }
    })()
    if (decoded.kind === "refused") return decoded.answer
    if (signal.aborted) return cancelled(signal)
    const opened = openTend(on)
    const over = new AbortController()
    const stopped = Promise.withResolvers<Answer>()
    const stop = (): void => stopped.resolve(cancelled(signal))
    signal.addEventListener("abort", stop, { once: true })
    const late = sleep(world.clock, TOOL_DEADLINE_MS, over.signal).then(
      () => {
        const why = `${call} did not answer within ${TOOL_DEADLINE_MS / 1000} s, so it was cancelled`
        report(`${call} ran past its deadline`, new Error(why))
        return refused("unreachable", why)
      },
      () => new Promise<Answer>(() => {}),
    )
    const calling = Promise.resolve()
      .then(() => held(call, () => action.call(opened.tend, decoded.input as never)))
      .catch((error: unknown) => {
        if (!opened.tend.signal.aborted) report(`${call} crashed`, error)
        return refused("unreachable", `${call} failed: ${wordsOf(error)}`)
      })
    try {
      return await Promise.race([calling, stopped.promise, late])
    } finally {
      signal.removeEventListener("abort", stop)
      over.abort()
      opened.end()
    }
  }

  const through = async (check: CheckId, claimed: Caller, name: string, input: Json, madeBy: MadeBy, signal: AbortSignal): Promise<Answer> => {
    if (signal.aborted) return cancelled(signal)
    const parsed = CallName.parse(name)
    if (parsed.kind === "refused") return refused("invalid", `${name} is not a call: name it tool.action`)
    const call = parsed.id
    const admission = admit.admit({ caller: claimed, call, input })
    if (admission.kind === "refused") return { kind: "refused", refusal: admission.refusal }
    if (signal.aborted) return cancelled(signal)
    const caller = admission.admitted.caller
    const code = registry()
    const action = code.action(call)
    if (action === null) return refused({ kind: "unknown", closest: closest(call, caller.role === null ? [] : (code.role(caller.role)?.tools ?? [])) }, `no tool action is called ${call}`)
    if (caller.kind === "person") return runTool(opening(caller, madeBy, toolStore(toolOf(call)), [], toolOf(call)), call, action, input, signal)
    const gated: GatedCall = { check, caller, gated: { kind: "tool", call, input, onlyReads: action.onlyReads }, at: at(), madeBy }
    const judgment = await judged.judge(gated, signal).catch((error: unknown) => {
      if (signal.aborted) return null
      throw error
    })
    if (judgment === null || signal.aborted) return cancelled(signal)
    if (judgment.kind === "pending") return queued(`the gate to decide ${check}`, "gate")
    if (judgment.kind === "refused") return judgment.by === null ? refused("denied", `${call} was refused: ${judgment.reason}`) : refusedBy(judgment.by, call, judgment.reason)
    return runTool(opening(caller, madeBy, toolStore(toolOf(call)), judgment.allowed, toolOf(call)), call, action, input, signal)
  }

  const called = async (caller: Caller, name: string, input: Json, madeBy: MadeBy, from: AbortSignal | null): Promise<Answer> => {
    const check = CheckId.spelled(`check-${world.ids.mint()}`)
    const stop = new AbortController()
    const signal = AbortSignal.any(from === null ? [life.signal, stop.signal] : [life.signal, stop.signal, from])
    const settled = through(check, caller, name, input, madeBy, signal).catch((error: unknown) => {
      report(`${name} failed in the runtime`, error)
      return refused("unreachable", `${name} failed: ${wordsOf(error)}`)
    })
    live.set(check, { line: { check, caller, call: name, since: at() }, stop, settled })
    try {
      return await settled
    } finally {
      live.delete(check)
    }
  }

  const startKept = async (scope: readonly string[], by: Hand, parent: TendyId, role: RoleId, brief: string, place: Place, key: string, helping: ToolId | null): Promise<Answer> => {
    const part = partKey(["starts", ...scope, key])
    const first = keptOf(writer.doc().part(part))
    if (first !== null && first.role === role && first.brief === brief && first.place === place) return done("started", first.tendy)
    if (first !== null) return refused("invalid", `${key} already started ${first.tendy} wearing ${first.role} ${first.place}; another role, brief or place takes another key`)
    const answer = await start(by, parent, role, brief, helping)
    const tendy = startedBy(answer)
    if (tendy !== null) await writer.commit(() => new Map([[part, { tendy, role, brief, place }]]))
    return answer
  }

  const startOnce = (scope: readonly string[], by: Hand, parent: TendyId, role: RoleId, brief: string, place: Place, key: string, helping: ToolId | null): Promise<Answer> => {
    const named = [...scope, key].join(" ")
    const kept = (): Promise<Answer> => startKept(scope, by, parent, role, brief, place, key, helping)
    const before = starting.get(named)
    const next = before === undefined ? kept() : before.then(kept, kept)
    starting.set(named, next)
    void next.finally(() => {
      if (starting.get(named) === next) starting.delete(named)
    }).catch(() => undefined)
    return next
  }

  const startHelper = async (supervisor: ToolId, under: TendyId, role: RoleId, brief: string, once: string | null): Promise<Answer> => {
    const own = registry().tool(supervisor)
    if (own === null) return refused({ kind: "unknown", closest: [] }, `no tool is called ${supervisor}`)
    if (own.supervises?.helpers.includes(role) !== true) return refused("denied", notAHelperWords(own, role))
    if (once === null) return start(TEND, under, role, brief, supervisor)
    return startOnce(["supervisor", under, supervisor], TEND, under, role, brief, "inside", once, supervisor)
  }

  const briefed = (role: RoleId, brief: string): Answer | null => {
    const code = registry()
    const worn = code.role(role)
    return worn === null ? null : briefRefusal(callsPicked(code), worn.tools, role, brief)
  }

  const unheard = (caller: Caller, to: TendyId): Answer | null => {
    if (caller.kind !== "supervisor") return null
    const roster = lookup.now()
    if (getTendy(roster, to)?.helping === caller.tool) return null
    if (!supervisorsOver(roster, registry().supervising(), to).some((one) => one.tool === caller.tool)) return null
    return refused("denied", unheardWords(roster, caller.tool, to))
  }

  const listen = async (caller: Caller, source: ListenerSource): Promise<Answer> => {
    if (caller.kind !== "tendy") return refused("denied", ONLY_A_TENDY_LISTENS)
    const tendy = caller.who.tendy
    if (source.every < LOOKS_AT_LEAST_MS) return refused("invalid", `${source.id}: every is at least ${LOOKS_AT_LEAST_MS} ms, the shortest a listener may wait between looks, and this one is ${source.every} ms`)
    let answer = automations(tendy) === "on" ? done("listening", source.id) : doneAll({ kept: source.id, looks: AUTOMATIONS_OFF })
    await writer.commit((doc) => {
      const own = writtenBy(doc, tendy)
      if (own.length < LISTENERS_AT_MOST || own.some((one) => one.id === source.id)) return new Map<PartKey, Json | null>([[writtenPart(tendy, source.id), { every: source.every, when: source.when, then: source.then }], [lookPart(tendy, source.id), null]])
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
    if (parsed.kind === "refused") return refused("invalid", `${name} is not a call: name it tool.action`)
    const call = parsed.id
    const over = root()
    if (over === null) return refused({ kind: "unknown", closest: [] }, `${call} is run over the root's garden, and no Home is known to this daemon yet: start Home, or ask again once the machine it runs on has listed it`)
    const action = registry().action(call)
    if (action === null) return refused({ kind: "unknown", closest: closest(call, Object.keys(registry().tool(toolOf(call))?.actions ?? {}).map((one) => `${toolOf(call)}.${one}`)) }, `no tool action is called ${call}`)
    const signal = AbortSignal.any(from === null ? [life.signal] : [life.signal, from])
    return runTool(toolHand(over, toolOf(call), { kind: "caller" }), call, action, input, signal)
  }

  const host: Host = {
    call: (tend, call, input) => called(tend.caller, call, input, tend.madeBy, tend.signal),
    onMachine: (tend, machine, call, input) => onMachine(machine, call, input, tend.signal),
    start: async (tend, role, brief, place, once) => {
      const caller = tend.caller
      const refusing = briefed(role, brief)
      if (refusing !== null) return refusing
      if (caller.kind === "supervisor") return startHelper(caller.tool, caller.owner, role, brief, once)
      if (caller.kind === "person") return once === null ? start(caller.who, caller.garden, role, brief, null) : startOnce(["person", caller.garden], caller.who, caller.garden, role, brief, place, once, null)
      if (caller.who.kind !== "tendy") return notWired("a start made by anyone but a Tendy, a supervisor or the person")
      const parent = place === "beside" ? caller.garden : caller.who.tendy
      if (once === null) return start(caller.who, parent, role, brief, null)
      return startOnce([caller.who.tendy], caller.who, parent, role, brief, place, once, null)
    },
    end: (tend, tendy, why) => end(tend.caller.who, tendy, tend.caller.kind === "supervisor" ? `${tend.caller.tool} ended it: ${why}` : why),
    rename: (tend, tendy, name) => rename(tend.caller.who, tendy, name),
    proposeDeletion: (tend, tendy, why) => proposeDeletion(tend.caller.who, tendy, why),
    archived: (tend) => {
      const own = tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : tend.caller.garden
      return archived().filter((one) => one.parent === own)
    },
    takeRole: async (tend, role) => (tend.caller.kind === "tendy" ? takeRole(tend.caller.who.tendy, role, tend.madeBy) : refused("denied", ROLE_TAKEN_BY_ITS_TENDY)),
    leaveResult: async (tend, outcome, words) => (tend.caller.kind === "tendy" ? leaveResult(tend.caller.who.tendy, outcome, words) : refused("denied", RESULT_LEFT_BY_ITS_TENDY)),
    resultOf: (_tend, tendy) => resultOf(tendy),
    proposeName: async (tend, name) => (tend.caller.kind === "tendy" ? proposeName(tend.caller.who.tendy, name) : refused("denied", NAME_PROPOSED_BY_ITS_TENDY)),
    ask: (tend, raised) => ask(tend.caller.who, raised),
    withdraw: (tend, id, why) => withdraw(tend.caller.who, id, why),
    close: (tend, id, why, answeredElsewhere) => close(tend.caller.who, id, why, answeredElsewhere),
    mail: async (tend, to, body) => unheard(tend.caller, to) ?? mail(tend.caller.who, to, body),
    draw: async (tend, region, view) => (tend.caller.kind === "tendy" ? draw(tend.caller.who.tendy, region, view) : NOT_ITS_TENDY),
    page: async (tend, region, id, body) => (tend.caller.kind === "tendy" ? page(tend.caller.who.tendy, region, id, body) : NOT_ITS_TENDY),
    propose: async (tend, edit) => (tend.caller.kind === "tendy" ? propose(tend.caller.who.tendy, edit) : refused("denied", PROPOSED_BY_ITS_TENDY)),
    reply: (tend, thread, body) => comments.reply(tend.caller.who, thread, body),
    resolve: (tend, thread, resolved) => comments.resolve(tend.caller.who, thread, resolved),
    threads: (tend) => (tend.caller.kind === "tendy" ? comments.threads(tend.caller.who.tendy) : []),
    listen: (tend, source) => listen(tend.caller, source),
    unlisten: (tend, id) => unlisten(tend.caller, id),
    listeners: (tend) => (tend.caller.kind === "tendy" ? writtenBy(writer.doc(), tend.caller.who.tendy) : []),
    push: async (tend, push) => (tend.caller.who.kind === "tendy" ? worktree.push(tend.caller.who.tendy, push, tend.signal) : noWorktree(tend.caller)),
    squash: async (tend, base, message) => (tend.caller.who.kind === "tendy" ? worktree.squash(tend.caller.who.tendy, base, message, tend.signal) : noWorktree(tend.caller)),
    give: async (tend, path, label) => (tend.caller.kind === "tendy" && tend.madeBy.kind === "caller" ? give(tend.caller.who.tendy, path, label) : refused("denied", GIVEN_BY_A_TENDY)),
    mcpProxy: (_tend, asked) => mcpProxy(asked),
    step: (_tend, _name, work) => work(),
    setting: (tend, id) => setting(tend.caller.garden, id),
    roster: (tend) => seenBy(lookup.now(), tend.caller.who),
    covered: (tend) => coveredFor(lookup.now(), tend.caller),
    told: (tendy) => told(tendy),
  }

  const judgeOwn = async (tendy: TendyId, gated: Gated, from: AbortSignal | null): Promise<GateAnswer> => {
    const entry = getTendy(lookup.now(), tendy)
    if (entry === null) return { kind: "refuse", reason: `no Tendy ${tendy} is on the roster, so nobody may make this call` }
    const caller = tendyCaller(entry)
    const check = CheckId.spelled(`check-${world.ids.mint()}`)
    const signal = AbortSignal.any(from === null ? [life.signal] : [life.signal, from])
    const call: GatedCall = { check, caller, gated, at: at(), madeBy: { kind: "caller" } }
    const judgment = await judged.judge(call, signal).catch((error: unknown) => {
      if (signal.aborted) return null
      throw error
    })
    if (judgment === null) return { kind: "refuse", reason: `the call was cancelled before the gate decided: ${wordsOf(signal.reason)}` }
    if (judgment.kind === "allowed") return { kind: "allow" }
    if (judgment.kind === "pending") return { kind: "refuse", reason: `the gate had not decided ${check} when it stopped waiting, so the call did not run` }
    return { kind: "refuse", reason: judgment.by === null ? judgment.reason : `${judgment.by} refused it: ${judgment.reason}` }
  }

  const readUnfinished = (): readonly Unfinished[] => {
    const read = decodeWith(unfinishedCodec, writer.doc().part(UNFINISHED) ?? [])
    if (read.kind === "decoded") return read.value
    report(`the tools' ended hooks that did not finish, kept at ${UNFINISHED}, do not read, so this daemon runs none of them again`, new Error(read.why))
    return []
  }
  let unfinished = readUnfinished()
  const runningEnds = new Set<string>()
  const saidOfEnds = new Map<string, string>()

  const keptUnfinished = (next: readonly Unfinished[], words: string): Promise<void> => {
    unfinished = next
    return writer
      .commit(() => new Map<PartKey, Json | null>([[UNFINISHED, unfinished.length === 0 ? null : (unfinished as unknown as Json)]]))
      .then(() => undefined, (error: unknown) => report(words, error))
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
    const tool = registry().tool(one.tool)
    if (tool === null) {
      report(`${one.tool}.ended for ${one.tendy} is not run again: no tool ${one.tool} is loaded`, new Error("its tool is no longer in the code"))
      await finished(one)
      return
    }
    runningEnds.add(key)
    try {
      await withTend(toolHand(one.garden, one.tool, { kind: "caller" }), (tend) => tool.ended(tend, one.tendy))
      saidOfEnds.delete(key)
      await finished(one)
    } catch (error) {
      const why = String(error)
      if (saidOfEnds.get(key) !== why) report(`${one.tool}.ended did not finish for ${one.tendy}, and Tend runs it again when a link connects`, error)
      saidOfEnds.set(key, why)
      await unfinishedAgain(one)
    } finally {
      runningEnds.delete(key)
    }
  }

  const tracked = (one: Unfinished): void => {
    const ran = endOnce(one)
    endings.add(ran)
    void ran.finally(() => endings.delete(ran)).catch(() => undefined)
  }

  const ending = (left: RosterEntry): void => {
    const code = registry()
    toolsPicked(code).forEach((id) => {
      if (code.tool(id) !== null) tracked({ tool: id, tendy: left.id, garden: standsIn(left) })
    })
  }

  const endAllAgain = (): void => {
    unfinished.forEach(tracked)
  }

  let known = new Map<TendyId, RosterEntry>()
  lookup.watch((roster) => {
    const left = [...known.values()].filter((entry) => getTendy(roster, entry.id) === null)
    known = new Map(roster.entries.map((entry) => [entry.id, entry]))
    left.filter((entry) => entry.machine === machine).forEach(ending)
  }, life.signal)

  return {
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
    allowOnce: (check, by) => judged.allowOnce(check, by),
    dismiss: (check, by) => judged.dismiss(check, by),
    toolHand,
    supervisorHand,
    tendyHand: (entry, from, madeBy) => (from.kind === "tool" ? opening(tendyCaller(entry), madeBy, toolStore(from.tool), [], from.tool) : opening(tendyCaller(entry), madeBy, tendyStore(entry.id), [], null)),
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
    },
  }
}
