import {
  canWrite,
  closest,
  GardenId,
  gardenOfSession,
  sessionOfGarden,
  writeAt,
  type Answer,
  type Ask,
  type AskId,
  type CheckId,
  type Control,
  type Hand,
  type Json,
  type PageBody,
  type PageId,
  type RegionId,
  type RoleId,
  type RoleName,
  type SessionId,
  type Setting,
  type SettingId,
  type ThreadId,
  type View,
} from "../../../protocol/src/index"
import { fakeWorld, FAKE_START, type FakeWorld, type ManualClock } from "../../../world/src/fake"
import { parseMachineId, type Branch, type MachineId, type Push } from "../../../world/src/index"
import { expandToJsonSchema, type ToolJsonSchema } from "../action-schema"
import { done, doneAll, queued, refused } from "../answers"
import { openRun, runAction, runRule, startsIn, type Tend, type Host, type Opening, type Store, type Written } from "../tend"
import type { Role, Tool } from "../declare"
import { callName, MonitorId, toolOf, type ActionName, type CallName, type ToolId } from "../ids"
import { getSession, settledBy, VERDICT_CALL, type Allowed, type Caller, type Quoted, type RoleBook, type Verdict } from "../ports"
import { briefNames, type Event, type Monitored, type MonitorSpec, type Work } from "../work"
import type { Ran } from "./contract"
import { fakeRoster, fakeWords, sameHand, type FakeRoster, type FakeWords } from "./fakes"

export type Rendered = { readonly to: RoleId; readonly text: string }
export type Drawn = { readonly by: Hand; readonly region: RegionId; readonly view: View }
export type Paged = { readonly by: Hand; readonly region: RegionId; readonly page: PageId; readonly body: PageBody }
export type Replied = { readonly by: Hand; readonly thread: ThreadId; readonly body: string }
export type Resolved = { readonly by: Hand; readonly thread: ThreadId }
export type HandedOff = { readonly by: Hand; readonly garden: GardenId; readonly to: RoleName; readonly work: Work }
export type Mailed = { readonly by: Hand; readonly to: SessionId; readonly body: string }
export type Started = { readonly by: Hand; readonly session: SessionId; readonly role: RoleId; readonly brief: string; readonly once: string | null }
export type Ended = { readonly session: SessionId; readonly why: string }
export type Withdrawn = { readonly ask: AskId; readonly why: string }
export type Closed = { readonly ask: AskId; readonly why: string; readonly answeredElsewhere: string | null }
export type Pushed = { readonly by: Hand; readonly push: Push }
export type Squashed = { readonly by: Hand; readonly base: Branch; readonly message: string }
export type Settled = { readonly check: CheckId; readonly verdict: Verdict }

export type Recorded = {
  readonly briefs: readonly Rendered[]
  readonly asks: readonly Ask[]
  readonly withdrawals: readonly Withdrawn[]
  readonly closes: readonly Closed[]
  readonly mails: readonly Mailed[]
  readonly draws: readonly Drawn[]
  readonly pages: readonly Paged[]
  readonly replies: readonly Replied[]
  readonly resolves: readonly Resolved[]
  readonly handOffs: readonly HandedOff[]
  readonly starts: readonly Started[]
  readonly ends: readonly Ended[]
  readonly monitors: readonly Monitored[]
  readonly pushes: readonly Pushed[]
  readonly squashes: readonly Squashed[]
  readonly verdicts: readonly Settled[]
}

type Kept = { -readonly [Key in keyof Recorded]: Recorded[Key][number][] }

export type Garden = RoleBook & {
  readonly id: GardenId
  readonly fake: FakeWorld
  readonly clock: ManualClock
  readonly roster: FakeRoster
  readonly words: FakeWords
  wear(role: string): Tend
  wearAs(role: string, who: Hand): Tend
  wearHelper(role: string, planter: SessionId): Tend
  emit(tend: Tend, event: Event): Promise<readonly Ran[]>
  bind(garden: GardenId, role: string, wears: string): SessionId
  allow(reason: string, by: Hand, words: Quoted | null): void
  choose(id: string, value: Json): void
  write(field: Setting, value: Json): void
  leave(session: SessionId): Promise<void>
  swap(declaration: { readonly kind: "tool"; readonly tool: Tool } | { readonly kind: "role"; readonly role: Role }): void
  record(): Recorded
}

export type Planted = { readonly tools: readonly Tool[]; readonly roles: readonly Role[] }

const HOST: MachineId = parseMachineId("mac") as MachineId

const memStore = (): Store => {
  const values = new Map<string, Json>()
  const written: Written = { kind: "written" }
  return {
    get: async (key) => values.get(key) ?? null,
    put: async (key, value) => {
      values.set(key, value)
      return written
    },
    remove: async (key) => {
      values.delete(key)
      return written
    },
    keys: async () => [...values.keys()].sort(),
    update: async (key, change) => {
      const next = change(values.get(key) ?? null)
      if (next === null) values.delete(key)
      else values.set(key, next)
      return written
    },
  }
}

const emptyRecord = (): Kept => ({
  briefs: [],
  asks: [],
  withdrawals: [],
  closes: [],
  mails: [],
  draws: [],
  pages: [],
  replies: [],
  resolves: [],
  handOffs: [],
  starts: [],
  ends: [],
  monitors: [],
  pushes: [],
  squashes: [],
  verdicts: [],
})

const unique = <T extends { readonly id: string }>(what: string, declared: readonly T[]): Map<T["id"], T> => {
  const byId = new Map<T["id"], T>()
  declared.forEach((one) => {
    if (byId.has(one.id)) throw new Error(`the garden was given two ${what}s called ${one.id}`)
    byId.set(one.id, one)
  })
  return byId
}

export const garden = (planted: Planted): Garden => {
  const fake = fakeWorld(FAKE_START)
  const id = GardenId.spelled("garden")
  const tools = unique("tool", planted.tools) as Map<ToolId, Tool>
  const roles = unique("role", planted.roles) as Map<RoleId, Role>
  const declaredSettings = (): Map<SettingId, { readonly default: Json; readonly control: Control }> =>
    new Map(
      [...tools.values(), ...roles.values()].flatMap((owner) => [
        ...owner.settings.map((setting) => [setting.id, { default: setting.default, control: setting.control }] as const),
        ...owner.secrets.map((secret) => [secret.id, { default: null, control: { kind: "secret" } as Control }] as const),
      ]),
    )
  let settings = declaredSettings()
  const roster = fakeRoster([])
  const words = fakeWords(roster)
  const stores = new Map<string, Store>()
  const bound = new Map<GardenId, Map<RoleName, { readonly role: RoleId; readonly session: SessionId }>>()
  const chosen = new Map<SettingId, Json>()
  const waiting = new Set<CheckId>()
  const openAsks = new Map<AskId, Hand>()
  const monitored = new Map<MonitorId, Hand>()
  const kept = emptyRecord()
  let allowed: Allowed | null = null
  let minted = 0

  const mint = (): number => {
    minted += 1
    return minted
  }
  const storeOf = (scope: string): Store => {
    const found = stores.get(scope)
    if (found !== undefined) return found
    const made = memStore()
    stores.set(scope, made)
    return made
  }
  const toolStore = (tool: ToolId): Store => storeOf(`tool:${tool}`)
  const roleStore = (role: RoleId): Store => storeOf(`role:${role}`)
  const calls = (): CallName[] => [...tools.values()].flatMap((tool) => Object.keys(tool.actions).map((action) => callName(tool.id, action as ActionName)))
  const unknownRole = (role: string): Error => new Error(`no role is called ${role}; the closest are ${closest(role, roles.keys()).join(", ")}`)
  const roleOf = (role: string): Role => {
    const found = roles.get(role as RoleId)
    if (found === undefined) throw unknownRole(role)
    return found
  }

  const briefFor = (to: RoleId, brief: string): Answer | null => {
    kept.briefs.push({ to, text: brief })
    const picks = roles.get(to)?.tools ?? []
    const foreign = calls().filter((call) => briefNames(brief, call) && !picks.includes(call))
    if (foreign.length === 0) return null
    return refused("invalid", `the brief names ${foreign.map((call) => `\`${call}\``).join(", ")}, which ${to} does not pick`)
  }

  const startNow = (tend: Tend, standsIn: GardenId, role: RoleId, brief: string, once: string | null): Answer => {
    const by = tend.caller.who
    const first = once === null ? undefined : kept.starts.find((start) => sameHand(start.by, by) && start.once === once)
    if (first !== undefined) {
      if (first.role === role && first.brief === brief) return done("started", first.session)
      return refused("invalid", `${once} already started ${first.session} wearing ${first.role}; another role or brief takes another key`)
    }
    if (!roles.has(role)) return refused({ kind: "unknown", closest: closest(role, roles.keys()) }, `no role is called ${role}`)
    const briefed = briefFor(role, brief)
    if (briefed !== null) return briefed
    const n = mint()
    const session = `s-${n}` as SessionId
    roster.put({
      id: session,
      callsign: `sprout ${n}`,
      role,
      garden: standsIn,
      host: HOST,
      worktree: null,
      state: { kind: "idle" },
      parent: by.kind === "session" ? by.session : null,
    })
    words.brief(session, brief)
    kept.starts.push({ by, session, role, brief, once })
    return done("started", session)
  }

  const withdrawNow = (tend: Tend, ask: AskId, why: string): Answer => {
    const raiser = openAsks.get(ask)
    if (raiser !== undefined && sameHand(raiser, tend.caller.who)) {
      openAsks.delete(ask)
      kept.withdrawals.push({ ask, why })
      return done("withdrawn", ask)
    }
    if (raiser !== undefined) return refused("denied", `${ask} is its raiser's to withdraw`)
    if (kept.asks.some((raised) => raised.id === ask)) return refused("gone", `${ask} is already answered or withdrawn`)
    return refused({ kind: "unknown", closest: closest(ask, openAsks.keys()) }, `no ask ${ask} is open`)
  }

  const opening = (caller: Caller, store: Store, under: Allowed | null): Opening => ({ host, caller, world: fake.world, store, allowed: under })

  const host: Host = {
    call: async (tend, call, input) => {
      const role = tend.caller.role
      if (!(roles.get(role)?.tools ?? []).includes(call)) return refused("denied", `${role} does not pick ${call}`)
      const tool = tools.get(toolOf(call))
      const action = tool === undefined ? undefined : tool.actions[call.slice(tool.id.length + 1)]
      if (tool === undefined || action === undefined) return refused({ kind: "unknown", closest: closest(call, calls()) }, `no tool action is called ${call}`)
      return runAction(opening(tend.caller, toolStore(tool.id), allowed), call, action, input)
    },
    handOff: async (tend, to, role, work) => {
      const holder = bound.get(to)?.get(role)
      if (holder === undefined) return queued(`someone to hold the ${role} role in ${to}`, "role")
      const briefed = briefFor(holder.role, work.brief)
      if (briefed !== null) return briefed
      kept.handOffs.push({ by: tend.caller.who, garden: to, to: role, work })
      return doneAll({ handedTo: role, reached: holder.session })
    },
    start: async (tend, role, brief, once) => startNow(tend, startsIn(tend.caller), role, brief, once),
    startIn: async (tend, standsIn, role, brief) => startNow(tend, standsIn, role, brief, null),
    end: async (tend, session, why) => {
      const started = kept.starts.some((start) => start.session === session && sameHand(start.by, tend.caller.who))
      if (!started) return refused("denied", `${session} is its starter's to end`)
      if (getSession(roster.roster(), session) === null) return refused("gone", `${session} has ended already`)
      roster.remove(session)
      kept.ends.push({ session, why })
      return done("ended", session)
    },
    ask: async (tend, ask) => {
      openAsks.set(ask.id, tend.caller.who)
      kept.asks.push(ask)
      return queued("the person to answer", { kind: "ask", ask: ask.id })
    },
    withdraw: async (tend, ask, why) => withdrawNow(tend, ask, why),
    close: async (tend, ask, why, answeredElsewhere) => {
      const raiser = openAsks.get(ask)
      const who = tend.caller.who
      const another = raiser !== undefined && raiser.kind === "session" && who.kind === "session" && raiser.session !== who.session
      if (!another) return withdrawNow(tend, ask, why)
      openAsks.delete(ask)
      kept.closes.push({ ask, why, answeredElsewhere })
      return done("closed", ask)
    },
    mail: async (tend, to, body) => {
      const refusing = roster.live(to)
      if (refusing !== null) return { kind: "refused", refusal: refusing }
      kept.mails.push({ by: tend.caller.who, to, body })
      return done("mailed", to)
    },
    draw: async (tend, region, view) => {
      kept.draws.push({ by: tend.caller.who, region, view })
      return done("drawn", region)
    },
    page: async (tend, region, page, body) => {
      kept.pages.push({ by: tend.caller.who, region, page, body })
      return doneAll({ drawn: page, region })
    },
    reply: async (tend, thread, body) => {
      kept.replies.push({ by: tend.caller.who, thread, body })
      return done("replied", thread)
    },
    resolve: async (tend, thread) => {
      kept.resolves.push({ by: tend.caller.who, thread })
      return done("resolved", thread)
    },
    monitor: async (tend, spec: MonitorSpec) => {
      const monitor = MonitorId.spelled(`monitor-${mint()}`)
      monitored.set(monitor, tend.caller.who)
      kept.monitors.push({ id: monitor, spec })
      return done("monitor", monitor)
    },
    unmonitor: async (tend, monitor) => {
      const by = monitored.get(monitor)
      if (by !== undefined && sameHand(by, tend.caller.who)) {
        monitored.delete(monitor)
        return done("removed", monitor)
      }
      const own = [...monitored].filter(([, hand]) => sameHand(hand, tend.caller.who)).map(([mine]) => mine)
      return refused({ kind: "unknown", closest: closest(monitor, own) }, `no monitor of yours is called ${monitor}`)
    },
    monitors: (tend) => kept.monitors.filter((one) => {
      const by = monitored.get(one.id)
      return by !== undefined && sameHand(by, tend.caller.who)
    }),
    push: async (tend, push) => {
      kept.pushes.push({ by: tend.caller.who, push })
      return done("pushed", push.to)
    },
    squash: async (tend, base, message) => {
      kept.squashes.push({ by: tend.caller.who, base, message })
      return done("squashed", mint().toString(16).padStart(40, "0"))
    },
    verdict: async (tend, check, settle) => {
      const role = tend.caller.role
      if (!(roles.get(role)?.tools ?? []).includes(VERDICT_CALL)) return refused("denied", `${role} settles no check: it does not pick ${VERDICT_CALL}`)
      if (waiting.delete(check)) {
        kept.verdicts.push({ check, verdict: settledBy(settle, tend.caller.who) })
        return done("settled", check)
      }
      if (kept.verdicts.some((settled) => settled.check === check)) return refused("gone", `check ${check} is already settled`)
      return refused({ kind: "unknown", closest: closest(check, waiting) }, `no check ${check} waits for a verdict`)
    },
    step: (_cx, _name, work) => work(),
    setting: (_cx, setting) => {
      const declared = settings.get(setting)
      if (declared === undefined) return null
      return { chosen: chosen.get(setting) ?? null, default: declared.default }
    },
    workedIn: (stands) => (sessionOfGarden(stands) === null ? stands : id),
    roster: () => roster.roster(),
    told: (session) => words.told(session),
  }

  const wearAs = (role: string, who: Hand): Tend => {
    const worn = roleOf(role)
    return openRun(opening({ who, role: worn.id, garden: id }, roleStore(worn.id), null)).tend
  }

  const wear = (role: string): Tend => wearAs(role, { kind: "session", session: `s-${mint()}` as SessionId })

  const choose = (setting: string, value: Json): void => {
    const declared = settings.get(setting as SettingId)
    if (declared === undefined) throw new Error(`nothing declares the setting ${setting}`)
    if (value === null) {
      chosen.delete(setting as SettingId)
      return
    }
    if (!canWrite(declared.control, value)) throw new Error(`the setting ${setting} is edited with a ${declared.control.kind} field, which cannot write ${JSON.stringify(value)}`)
    chosen.set(setting as SettingId, value)
  }

  return {
    id,
    fake,
    clock: fake.clock,
    roster,
    words,
    wear,
    wearAs,
    wearHelper: (role, planter) => {
      const worn = roleOf(role)
      const caller: Caller = { who: { kind: "session", session: `s-${mint()}` as SessionId }, role: worn.id, garden: gardenOfSession(planter) }
      return openRun(opening(caller, roleStore(worn.id), null)).tend
    },
    emit: async (tend, event) => {
      if (event.kind === "judge") waiting.add(event.call.check)
      if (event.kind === "answered") openAsks.delete(event.answered.ask)
      const worn = roles.get(tend.caller.role)
      const waking = (worn?.rules ?? []).filter((rule) => rule.wakesOn.includes(event.kind))
      const runs = [...waking].reverse().map(async (rule): Promise<Ran> => ({
        rule: rule.id,
        outcome: await runRule(opening(tend.caller, roleStore(tend.caller.role), null), rule, event),
      }))
      return (await Promise.all(runs)).reverse()
    },
    bind: (to, role, wears) => {
      const worn = roleOf(wears)
      if (worn.runs === "code") throw new Error(`${wears} runs code and no program, and a role is held only by a session: no code Tendy holds ${role}`)
      const session = `s-${mint()}` as SessionId
      const roleName = role as RoleName
      const held = bound.get(to) ?? new Map()
      held.set(roleName, { role: worn.id, session })
      bound.set(to, held)
      return session
    },
    allow: (reason, by, quoted) => {
      allowed = { reason, by, words: quoted }
    },
    choose,
    write: (field, value) => {
      const declared = settings.get(field.id)
      if (declared === undefined) throw new Error(`nothing declares the setting ${field.id}`)
      if (!canWrite(field.control, value)) throw new Error(`the field on ${field.id} at ${JSON.stringify(field.path)} is a ${field.control.kind} field, which cannot write ${JSON.stringify(value)}`)
      const written = writeAt(chosen.get(field.id) ?? declared.default, field.path, value)
      if (written === null) throw new Error(`the setting ${field.id} holds no place ${JSON.stringify(field.path)}`)
      choose(field.id, written)
    },
    leave: async (session) => {
      const left = getSession(roster.roster(), session)
      if (left === null) return
      roster.remove(session)
      const tend: Caller = { who: { kind: "tend" }, role: left.role, garden: left.garden }
      await Promise.all(
        [...tools.values()].map(async (tool) => {
          const run = openRun(opening(tend, toolStore(tool.id), null))
          try {
            await tool.ended(run.tend, session)
          } finally {
            run.end()
          }
        }),
      )
    },
    swap: (declaration) => {
      if (declaration.kind === "tool") {
        if (!tools.has(declaration.tool.id)) throw new Error(`the garden holds no tool ${declaration.tool.id} to swap`)
        tools.set(declaration.tool.id, declaration.tool)
      }
      if (declaration.kind === "role") {
        if (!roles.has(declaration.role.id)) throw new Error(`the garden holds no role ${declaration.role.id} to swap`)
        roles.set(declaration.role.id, declaration.role)
      }
      settings = declaredSettings()
    },
    record: () => structuredClone(kept),
    role: (role) => roles.get(role) ?? null,
    roles: () => [...roles.keys()].sort(),
    input: (call): ToolJsonSchema | null => {
      const tool = tools.get(toolOf(call))
      const action = tool === undefined ? undefined : tool.actions[call.slice(tool.id.length + 1)]
      return action === undefined ? null : expandToJsonSchema(action.input)
    },
  }
}

