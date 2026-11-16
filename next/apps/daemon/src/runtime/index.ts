import { CheckId, closest, isRecord, RoleId, startedBy, type Answer, type Ask, type AskId, type At, type BoardEdit, type GateAnswer, type Hand, type Json, type PageBody, type PageId, type RegionId, type SettingId, type TendyId, type View } from "../../../../packages/protocol/src/index"
import type { TurnEvents } from "../../../../packages/programs/src/index"
import type { Repo, RepoFault } from "../../../../packages/repo/src/index"
import { InputShapeRefused, validateActionInput } from "../../../../packages/tend/src/action-schema"
import { done, queued, refused } from "../../../../packages/tend/src/answers"
import type { Action } from "../../../../packages/tend/src/declare"
import { notAHelperWords } from "../../../../packages/tend/src/helpers"
import { CallName, toolOf, type ToolId } from "../../../../packages/tend/src/ids"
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
  type Picked,
  type Picks,
  type RosterEntry,
  type TendyLookup,
  type Telling,
} from "../../../../packages/tend/src/ports"
import { hear, openTend, PROPOSED_BY_ITS_TENDY, refusedBy, TOOL_DEADLINE_MS, withTend, wordsOf, type Host, type Opening, type SettingValue, type Store } from "../../../../packages/tend/src/tend"
import { branchRef, sleep, type Branch, type MachineId, type World } from "../../../../packages/world/src/index"
import type { Comments } from "../comments/index"
import type { Diagnostics } from "../diagnostics/index"
import { gate, type Check, type Safety } from "../gate/index"
import { toolsPicked, type Registry } from "../registry/index"
import type { Report } from "../scope/task"
import type { Writer } from "../state/index"
import { briefRefusal, type Work } from "../../../../packages/tend/src/work"
import { callsPicked } from "./ports"
import { partKey, storeOver } from "./stores"

export type RuntimeOptions = {
  readonly world: World
  readonly machine: MachineId
  readonly registry: () => Registry
  readonly lookup: TendyLookup
  readonly picks: () => Picks
  readonly admit: Admit
  readonly turns: TurnEvents
  readonly safety: (garden: TendyId) => Safety
  readonly writer: Writer
  readonly repo: Repo
  readonly report: Report
  readonly start: (by: Hand, parent: TendyId, role: RoleId, brief: string, helping: RoleId | null) => Promise<Answer>
  readonly end: (by: Hand, tendy: TendyId, why: string) => Promise<Answer>
  readonly setting: (garden: TendyId, id: SettingId) => SettingValue | null
  readonly mail: (from: Hand, to: TendyId, body: string) => Promise<Answer>
  readonly told: (tendy: TendyId) => Promise<Telling>
  readonly ask: (by: Hand, ask: Ask) => Promise<Answer>
  readonly withdraw: (by: Hand, ask: AskId, why: string) => Promise<Answer>
  readonly close: (by: Hand, ask: AskId, why: string, answeredElsewhere: string | null) => Promise<Answer>
  readonly draw: (tendy: TendyId, region: RegionId, view: View) => Promise<Answer>
  readonly page: (tendy: TendyId, region: RegionId, page: PageId, body: PageBody) => Promise<Answer>
  readonly propose: (tendy: TendyId, edit: BoardEdit) => Promise<Answer>
  readonly handOff: (caller: Caller, to: RoleId, work: Work) => Promise<Answer>
  readonly comments: Pick<Comments, "reply" | "resolve" | "threads">
  readonly held: Diagnostics["held"]
}

export type From = { readonly kind: "role"; readonly role: RoleId } | { readonly kind: "tool"; readonly tool: ToolId }

export type LiveCall = { readonly check: CheckId; readonly caller: Caller; readonly call: string; readonly since: At }

export type Runtime = {
  call(tendy: TendyId, call: string, input: Json, signal: AbortSignal | null): Promise<Answer>
  press(garden: TendyId, call: string, input: Json, signal: AbortSignal | null): Promise<Answer>
  judge(tendy: TendyId, gated: Gated, signal: AbortSignal | null): Promise<GateAnswer>
  live(): readonly LiveCall[]
  cancel(check: CheckId): boolean
  journal(): readonly Check[]
  allowOnce(check: CheckId, by: Hand): Answer
  dismiss(check: CheckId, by: Hand): Answer
  toolHand(garden: TendyId, tool: ToolId, madeBy: MadeBy): Opening
  tendyHand(entry: RosterEntry, from: From, madeBy: MadeBy): Opening
  supervisorHand(picked: Picked, madeBy: MadeBy): Opening
  stop(): Promise<void>
}

type Live = { readonly line: LiveCall; readonly stop: AbortController; readonly settled: Promise<Answer> }

type Worktree = { readonly kind: "worktree"; readonly at: string; readonly branch: Branch } | { readonly kind: "refused"; readonly answer: Answer }

type Kept = { readonly tendy: TendyId; readonly role: string; readonly brief: string }

const UNWORN = RoleId.spelled("unworn")

const TEND: Hand = { kind: "tend" }

const notWired = (verb: string): Answer => refused("unreachable", `${verb} is not wired in the daemon yet`)

const nobodyRuled = (over: readonly { readonly role: RoleId }[], name: string): string => {
  if (over.length === 0) return `no supervisor is picked over ${name}, so nobody judges what its program runs by itself: pick one over its garden, and it can run`
  const roles = [...new Set(over.map((picked) => picked.role))]
  return `${roles.join(", ")} ${roles.length === 1 ? "is" : "are"} picked over ${name}, but ${roles.length === 1 ? "rules" : "rule"} on nothing its program runs by itself, so nobody judged this: pick a supervisor that does, and it can run`
}

const NOT_ITS_TENDY = refused("denied", "a board is filled by its Tendy, in its own hand: the person, a supervisor and a tool's own hand fill none")

const cancelled = (signal: AbortSignal): Answer => refused("gone", `the call was cancelled: ${wordsOf(signal.reason)}`)

const faulted = (fault: RepoFault): Answer => {
  if (fault.kind === "unreachable") return refused("unreachable", fault.why)
  if (fault.kind === "missing") return refused("gone", `${fault.path} is not there`)
  if (fault.kind === "taken") return refused("invalid", `${fault.branch} is checked out at ${fault.at}`)
  if (fault.kind === "rejected") return refused("invalid", `${fault.to} was rejected: ${fault.why}`)
  if (fault.kind === "dirty") return refused("invalid", `${fault.path} has changes that are not committed`)
  return refused("denied", fault.why)
}

const keptOf = (part: Json | null): Kept | null =>
  isRecord(part) && typeof part.tendy === "string" && typeof part.role === "string" && typeof part.brief === "string" ? { tendy: part.tendy as TendyId, role: part.role, brief: part.brief } : null

export const runtime = (options: RuntimeOptions): Runtime => {
  const { world, machine, registry, lookup, picks, admit, turns, safety, writer, repo, report, start, end, setting, mail, told, ask, withdraw, close, draw, page, propose, handOff, comments, held } = options
  const life = new AbortController()
  const live = new Map<CheckId, Live>()
  const endings = new Set<Promise<void>>()
  const starting = new Map<string, Promise<Answer>>()
  const at = (): At => new Date(world.clock.now()).toISOString()

  const toolStore = (tool: ToolId): Store => storeOver(writer, ["tools", tool])
  const roleStore = (garden: TendyId, role: RoleId): Store => storeOver(writer, ["roles", garden, role])
  const opening = (caller: Caller, madeBy: MadeBy, store: Store, allowed: readonly Allowed[]): Opening => ({ host, caller, madeBy, world, store, allowed })
  const supervisorHand = (picked: Picked, madeBy: MadeBy): Opening => opening(supervisorCaller(picked), madeBy, roleStore(picked.by, picked.role), [])

  const checker: Checker = {
    check: async (gated) => {
      const who = gated.caller.who
      if (who.kind !== "tendy") return { kind: "allowed", allowed: [] }
      const subject = who.tendy
      const code = registry()
      const over = supervisorsOver(lookup.now(), picks(), subject)
      const heard = await hear(over, gated, (role) => code.role(role)?.supervises ?? [], (picked) => supervisorHand(picked, { kind: "caller" }))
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
    if (caller.kind === "person") return runTool(opening(caller, madeBy, toolStore(toolOf(call)), []), call, action, input, signal)
    const gated: GatedCall = { check, caller, gated: { kind: "tool", call, input, onlyReads: action.onlyReads }, at: at(), madeBy }
    const judgment = await judged.judge(gated, signal).catch((error: unknown) => {
      if (signal.aborted) return null
      throw error
    })
    if (judgment === null || signal.aborted) return cancelled(signal)
    if (judgment.kind === "pending") return queued(`the gate to decide ${check}`, "gate")
    if (judgment.kind === "refused") return judgment.by === null ? refused("denied", `${call} was refused: ${judgment.reason}`) : refusedBy(judgment.by, call, judgment.reason)
    return runTool(opening(caller, madeBy, toolStore(toolOf(call)), judgment.allowed), call, action, input, signal)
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

  const worktreeOf = async (caller: Caller): Promise<Worktree> => {
    const no = (answer: Answer): Worktree => ({ kind: "refused", answer })
    if (caller.who.kind !== "tendy") return no(refused("invalid", `a ${caller.kind} has no worktree of its own; only a Tendy pushes or squashes, from its worktree`))
    const entry = getTendy(lookup.now(), caller.who.tendy)
    if (entry === null) return no(refused({ kind: "unknown", closest: [] }, `no Tendy ${caller.who.tendy} is on the roster`))
    if (entry.machine !== machine) return no(refused("unreachable", `pushing and squashing from a worktree is not built for a Tendy on another machine: ${entry.name} runs on ${entry.machine}`))
    if (entry.worktree === null) return no(refused("invalid", `${entry.name} has no worktree`))
    const clones = await repo.clones()
    if (clones.kind !== "clones") return no(faulted(clones))
    for (const clone of clones.clones) {
      const listed = await repo.worktrees(clone.dir)
      if (listed.kind !== "worktrees") return no(faulted(listed))
      const found = listed.worktrees.find((one) => one.at === entry.worktree)
      if (found !== undefined) return { kind: "worktree", at: found.at, branch: found.branch }
    }
    return no(refused("gone", `the repository lists no worktree at ${entry.worktree}, where ${entry.name}'s should be`))
  }

  const startKept = async (scope: readonly string[], by: Hand, parent: TendyId, role: RoleId, brief: string, key: string, helping: RoleId | null): Promise<Answer> => {
    const part = partKey(["starts", ...scope, key])
    const first = keptOf(writer.doc().part(part))
    if (first !== null && first.role === role && first.brief === brief) return done("started", first.tendy)
    if (first !== null) return refused("invalid", `${key} already started ${first.tendy} wearing ${first.role}; another role or brief takes another key`)
    const answer = await start(by, parent, role, brief, helping)
    const tendy = startedBy(answer)
    if (tendy !== null) await writer.commit(() => new Map([[part, { tendy, role, brief }]]))
    return answer
  }

  const startOnce = (scope: readonly string[], by: Hand, parent: TendyId, role: RoleId, brief: string, key: string, helping: RoleId | null): Promise<Answer> => {
    const named = [...scope, key].join(" ")
    const kept = (): Promise<Answer> => startKept(scope, by, parent, role, brief, key, helping)
    const before = starting.get(named)
    const next = before === undefined ? kept() : before.then(kept, kept)
    starting.set(named, next)
    void next.finally(() => {
      if (starting.get(named) === next) starting.delete(named)
    }).catch(() => undefined)
    return next
  }

  const startHelper = async (supervisor: RoleId, garden: TendyId, role: RoleId, brief: string, once: string | null): Promise<Answer> => {
    const own = registry().role(supervisor)
    if (own === null) return refused({ kind: "unknown", closest: [] }, `no role is called ${supervisor}`)
    if (!own.helpers.includes(role)) return refused("denied", notAHelperWords(own, role))
    if (once === null) return start(TEND, garden, role, brief, supervisor)
    return startOnce(["supervisor", garden, supervisor], TEND, garden, role, brief, once, supervisor)
  }

  const briefed = (role: RoleId, brief: string): Answer | null => {
    const code = registry()
    const worn = code.role(role)
    return worn === null ? null : briefRefusal(callsPicked(code), worn.tools, role, brief)
  }

  const unheard = (caller: Caller, to: TendyId): Answer | null => {
    if (caller.kind !== "supervisor") return null
    const roster = lookup.now()
    if (getTendy(roster, to)?.helping === caller.role) return null
    if (!supervisorsOver(roster, picks(), to).some((picked) => picked.role === caller.role)) return null
    return refused("denied", unheardWords(roster, caller.role, to))
  }

  const host: Host = {
    call: (tend, call, input) => called(tend.caller, call, input, tend.madeBy, tend.signal),
    handOff: (tend, to, work) => handOff(tend.caller, to, work),
    start: async (tend, role, brief, once) => {
      const caller = tend.caller
      const refusing = briefed(role, brief)
      if (refusing !== null) return refusing
      if (caller.kind === "supervisor") return startHelper(caller.role, caller.garden, role, brief, once)
      if (caller.kind === "person") return once === null ? start(caller.who, caller.garden, role, brief, null) : startOnce(["person", caller.garden], caller.who, caller.garden, role, brief, once, null)
      if (caller.who.kind !== "tendy") return notWired("a start made by anyone but a Tendy, a supervisor or the person")
      if (once === null) return start(caller.who, caller.who.tendy, role, brief, null)
      return startOnce([caller.who.tendy], caller.who, caller.who.tendy, role, brief, once, null)
    },
    end: (tend, tendy, why) => end(tend.caller.who, tendy, tend.caller.kind === "supervisor" ? `${tend.caller.role} ended it: ${why}` : why),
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
    listen: async () => notWired("tend.listen"),
    unlisten: async () => notWired("tend.unlisten"),
    listeners: () => [],
    push: async (tend, push) => {
      const from = await worktreeOf(tend.caller)
      if (from.kind === "refused") return from.answer
      const own = branchRef(from.branch)
      if (push.to !== own) return refused("denied", `this worktree may push only ${own}, the branch it holds, not ${push.to}`)
      const pushed = await repo.push(from.at, push, tend.signal)
      return pushed.kind === "pushed" ? done("pushed", push.to) : faulted(pushed)
    },
    squash: async (tend, base, message) => {
      const from = await worktreeOf(tend.caller)
      if (from.kind === "refused") return from.answer
      const squashed = await repo.squash(from.at, base, message)
      return squashed.kind === "squashed" ? done("squashed", squashed.commit) : faulted(squashed)
    },
    step: (_tend, _name, work) => work(),
    setting: (tend, id) => setting(tend.caller.garden, id),
    roster: (tend) => seenBy(lookup.now(), tend.caller.who),
    covered: (tend) => coveredFor(lookup.now(), picks(), tend.caller),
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

  const ending = (left: RosterEntry): void => {
    const code = registry()
    toolsPicked(code).forEach((id) => {
      const tool = code.tool(id)
      if (tool === null) return
      const ran = withTend(opening(toolCaller(standsIn(left)), { kind: "caller" }, toolStore(id), []), (tend) => tool.ended(tend, left.id)).catch((error: unknown) =>
        report(`${id}.ended crashed for ${left.id}`, error),
      )
      endings.add(ran)
      void ran.finally(() => endings.delete(ran)).catch(() => undefined)
    })
  }

  let known = new Map<TendyId, RosterEntry>()
  lookup.watch((roster) => {
    const left = [...known.values()].filter((entry) => getTendy(roster, entry.id) === null)
    known = new Map(roster.entries.map((entry) => [entry.id, entry]))
    left.forEach(ending)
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
    toolHand: (garden, tool, madeBy) => opening(toolCaller(garden), madeBy, toolStore(tool), []),
    supervisorHand,
    tendyHand: (entry, from, madeBy) => opening(tendyCaller(entry), madeBy, from.kind === "role" ? roleStore(standsIn(entry), from.role) : toolStore(from.tool), []),
    stop: async () => {
      life.abort(new Error("the daemon is stopping"))
      await Promise.allSettled([...[...live.values()].map((one) => one.settled), ...endings])
    },
  }
}
