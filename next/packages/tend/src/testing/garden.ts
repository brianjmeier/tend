import {
  canWrite,
  closest,
  GARDENER,
  TendyId,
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
  type Setting,
  type SettingId,
  type SourceCatalogue,
  type ThreadId,
  type View,
} from "../../../protocol/src/index"
import { fakeWorld, FAKE_START, type FakeWorld, type ManualClock } from "../../../world/src/fake"
import { parseMachineId, type Branch, type MachineId, type Push } from "../../../world/src/index"
import { expandToJsonSchema, type ToolJsonSchema } from "../action-schema"
import { done, doneAll, queued, refused, type Outcome } from "../answers"
import { defineRole, type Action, type Listener, type Role, type Tool } from "../declare"
import { callName, sourceName, toolOf, type ActionName, type CallName, type ListenerId, type ToolId } from "../ids"
import {
  coveredBy,
  getTendy,
  seenBy,
  settledBy,
  standsIn,
  supervisorsOver,
  type Allowed,
  type Caller,
  type GatedCall,
  type MadeBy,
  type RoleBook,
  type RosterEntry,
  type Ruling,
  type Settle,
  type Verdict,
} from "../ports"
import { openRun, runAction, runRuling, runThen, runWhen, TOOL_DEADLINE_MS, type Host, type Opening, type Store, type Tend, type Written } from "../tend"
import { briefNames, type ListenerSource, type Work } from "../work"
import type { Acted, Looked } from "./contract"
import { fakeIsolate, fakeRoster, fakeWords, sameHand, type FakeIsolate, type FakeRoster, type FakeWords } from "./fakes"

export type Rendered = { readonly to: RoleId; readonly text: string }
export type Drawn = { readonly by: Hand; readonly region: RegionId; readonly view: View }
export type Paged = { readonly by: Hand; readonly region: RegionId; readonly page: PageId; readonly body: PageBody }
export type Replied = { readonly by: Hand; readonly thread: ThreadId; readonly body: string }
export type Resolved = { readonly by: Hand; readonly thread: ThreadId }
export type HandedOff = { readonly by: Hand; readonly to: RoleId; readonly reached: TendyId; readonly work: Work }
export type Mailed = { readonly by: Hand; readonly to: TendyId; readonly body: string }
export type Started = { readonly by: Hand; readonly tendy: TendyId; readonly role: RoleId; readonly brief: string; readonly once: string | null }
export type Ended = { readonly tendy: TendyId; readonly why: string }
export type Withdrawn = { readonly ask: AskId; readonly why: string }
export type Closed = { readonly ask: AskId; readonly why: string; readonly answeredElsewhere: string | null }
export type Pushed = { readonly by: Hand; readonly push: Push }
export type Squashed = { readonly by: Hand; readonly base: Branch; readonly message: string }
export type Listened = { readonly by: TendyId; readonly listener: ListenerSource }
export type Settled = { readonly check: CheckId; readonly verdict: Verdict }
export type Released = { readonly check: CheckId; readonly answer: Answer }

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
  readonly listens: readonly Listened[]
  readonly pushes: readonly Pushed[]
  readonly squashes: readonly Squashed[]
  readonly acts: readonly Acted[]
  readonly verdicts: readonly Settled[]
  readonly released: readonly Released[]
}

type Kept = { -readonly [Key in keyof Recorded]: Recorded[Key][number][] }

export type Garden = RoleBook & {
  readonly home: TendyId
  readonly fake: FakeWorld
  readonly clock: ManualClock
  readonly roster: FakeRoster
  readonly words: FakeWords
  readonly isolate: FakeIsolate
  wear(role: string): Tend
  tendOf(tendy: TendyId): Tend
  supervise(tendy: TendyId, role: string): void
  advance(ms: number): Promise<readonly Looked[]>
  acted(): Promise<readonly Acted[]>
  answer(ask: AskId, label: string): Promise<Answer>
  published(name: string): Json | null
  sources(): SourceCatalogue
  choose(id: string, value: Json): void
  write(field: Setting, value: Json): void
  leave(tendy: TendyId): Promise<void>
  swap(declaration: { readonly kind: "tool"; readonly tool: Tool } | { readonly kind: "role"; readonly role: Role }): void
  record(): Recorded
}

export type Planted = { readonly tools: readonly Tool[]; readonly roles: readonly Role[] }

export const LISTENER_LIMIT_MS = TOOL_DEADLINE_MS

const ASK_FOR_A_DAY_MS = 86_400_000

const HOST: MachineId = parseMachineId("mac") as MachineId

const HOME = TendyId.spelled("t-home")

const BARE_GARDENER = defineRole({ id: GARDENER, tools: [], listens: [], supervises: [], skills: [], settings: [], secrets: [], template: "home", helpers: [] })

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
  listens: [],
  pushes: [],
  squashes: [],
  acts: [],
  verdicts: [],
  released: [],
})

const unique = <T extends { readonly id: string }>(what: string, declared: readonly T[]): Map<T["id"], T> => {
  const byId = new Map<T["id"], T>()
  declared.forEach((one) => {
    if (byId.has(one.id)) throw new Error(`the garden was given two ${what}s called ${one.id}`)
    byId.set(one.id, one)
  })
  return byId
}

type Unit =
  | { readonly kind: "listener"; readonly key: string; readonly since: number; readonly every: number; readonly listener: ListenerId; readonly named: string; readonly opening: Opening; readonly when: (tend: Tend) => Promise<unknown>; readonly then: (tend: Tend, seen: unknown) => Promise<Outcome> }
  | { readonly kind: "publish"; readonly key: string; readonly since: number; readonly every: number; readonly name: string; readonly opening: Opening; readonly read: (tend: Tend) => Promise<Json> }

type Held = { readonly check: CheckId; readonly call: CallName; readonly action: Action; readonly input: Json; readonly caller: Caller; readonly madeBy: MadeBy; readonly allowed: Allowed[]; readonly waiting: Set<AskId> }

type Asked = { readonly held: Held; readonly by: RoleId; readonly options: readonly { readonly label: string; readonly settles: Settle }[] }

type Pending = { readonly by: Hand; readonly garden: TendyId; readonly to: RoleId; readonly work: Work }

const MICROTASKS = 50

const settledSoon = async (work: Promise<void>): Promise<void> => {
  let settled = false
  void work.then(() => {
    settled = true
  })
  for (let turn = 0; turn < MICROTASKS && !settled; turn += 1) await Promise.resolve()
}

export const garden = (planted: Planted): Garden => {
  const fake = fakeWorld(FAKE_START)
  const tools = unique("tool", planted.tools) as Map<ToolId, Tool>
  const roles = unique("role", planted.roles) as Map<RoleId, Role>
  if (!roles.has(GARDENER)) roles.set(GARDENER, BARE_GARDENER)
  const declaredSettings = (): Map<SettingId, { readonly default: Json; readonly control: Control }> =>
    new Map(
      [...tools.values(), ...roles.values()].flatMap((owner) => [
        ...owner.settings.map((setting) => [setting.id, { default: setting.default, control: setting.control }] as const),
        ...owner.secrets.map((secret) => [secret.id, { default: null, control: { kind: "secret" } as Control }] as const),
      ]),
    )
  let settings = declaredSettings()
  const roster = fakeRoster([{ id: HOME, name: "home", role: GARDENER, parent: null, host: HOST, worktree: null, state: { kind: "idle" }, helping: null }])
  const picks = new Map<TendyId, readonly RoleId[]>()
  const words = fakeWords(roster)
  const isolate = fakeIsolate()
  const stores = new Map<string, Store>()
  const chosen = new Map<SettingId, Json>()
  const openAsks = new Map<AskId, Hand>()
  const asked = new Map<AskId, Asked>()
  const pending: Pending[] = []
  const sources = new Map<string, Listened>()
  const since = new Map<string, number>([[`tendy:${HOME}`, FAKE_START]])
  const lastLook = new Map<string, number>()
  const running = new Map<string, Promise<void>>()
  const published = new Map<string, Json>()
  const kept = emptyRecord()
  let minted = 0

  const now = (): number => fake.clock.now()
  const at = (): string => new Date(now()).toISOString()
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
  const roleOf = (role: string): Role => {
    const found = roles.get(role as RoleId)
    if (found === undefined) throw new Error(`no role is called ${role}; the closest are ${closest(role, roles.keys()).join(", ")}`)
    return found
  }
  const entryOf = (tendy: TendyId): RosterEntry => {
    const found = getTendy(roster.roster(), tendy)
    if (found === null) throw new Error(`no Tendy ${tendy} is on the roster`)
    return found
  }
  const callerOf = (entry: RosterEntry): Caller => ({ who: { kind: "tendy", tendy: entry.id }, role: entry.role, garden: standsIn(entry) })
  const tendHand = (role: RoleId | null, garden: TendyId): Caller => ({ who: { kind: "tend" }, role, garden })

  const briefFor = (to: RoleId, brief: string): Answer | null => {
    kept.briefs.push({ to, text: brief })
    const picks = roles.get(to)?.tools ?? []
    const foreign = calls().filter((call) => briefNames(brief, call) && !picks.includes(call))
    if (foreign.length === 0) return null
    return refused("invalid", `the brief names ${foreign.map((call) => `\`${call}\``).join(", ")}, which ${to} does not pick`)
  }

  const opening = (caller: Caller, madeBy: MadeBy, store: Store, allowed: readonly Allowed[]): Opening => ({ host, caller, madeBy, world: fake.world, store, allowed })

  const plant = (role: RoleId, parent: TendyId, helping: RoleId | null): TendyId => {
    const n = mint()
    const tendy = TendyId.spelled(`t-${n}`)
    roster.put({ id: tendy, name: `sprout ${n}`, role, parent, host: HOST, worktree: null, state: { kind: "idle" }, helping })
    since.set(`tendy:${tendy}`, now())
    pending
      .filter((waiting) => waiting.garden === parent && waiting.to === role)
      .forEach((waiting) => {
        pending.splice(pending.indexOf(waiting), 1)
        kept.handOffs.push({ by: waiting.by, to: waiting.to, reached: tendy, work: waiting.work })
      })
    return tendy
  }

  const startNow = (tend: Tend, role: RoleId, brief: string, once: string | null): Answer => {
    const by = tend.caller.who
    const first = once === null ? undefined : kept.starts.find((start) => sameHand(start.by, by) && start.once === once)
    if (first !== undefined) {
      if (first.role === role && first.brief === brief) return done("started", first.tendy)
      return refused("invalid", `${once} already started ${first.tendy} wearing ${first.role}; another role or brief takes another key`)
    }
    if (!roles.has(role)) return refused({ kind: "unknown", closest: closest(role, roles.keys()) }, `no role is called ${role}`)
    if (role === GARDENER) return refused("denied", "exactly one Tendy is the Gardener: the one with no parent")
    const briefed = briefFor(role, brief)
    if (briefed !== null) return briefed
    const parent = by.kind === "tendy" ? by.tendy : tend.caller.garden
    const helping = by.kind === "tend" ? tend.caller.role : null
    const tendy = plant(role, parent, helping)
    words.brief(tendy, brief)
    kept.starts.push({ by, tendy, role, brief, once })
    return done("started", tendy)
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

  const askPerson = (held: Held, by: RoleId, ruling: Extract<Ruling, { readonly kind: "ask" }>): AskId => {
    const id = `ask-${mint()}` as AskId
    const from = held.caller.who.kind === "tendy" ? held.caller.who.tendy : HOME
    kept.asks.push({
      id,
      from,
      context: ruling.context,
      questions: [{ question: ruling.question, options: ruling.options.map((option) => ({ label: option.label, consequence: option.consequence, lean: false, whole: null })) }],
      wait: { kind: "blocks" },
      raisedAt: at(),
      answerBy: new Date(now() + ASK_FOR_A_DAY_MS).toISOString(),
      field: { kind: "choice" },
    })
    openAsks.set(id, { kind: "tend" })
    asked.set(id, { held, by, options: ruling.options })
    held.waiting.add(id)
    return id
  }

  const release = (held: Held): Promise<Answer> => runAction(opening(held.caller, held.madeBy, toolStore(toolOf(held.call)), held.allowed), held.call, held.action, held.input)

  const supervised = async (tend: Tend, call: CallName, action: Action, input: Json): Promise<Answer> => {
    const who = tend.caller.who
    const check = `check-${mint()}` as CheckId
    const held: Held = { check, call, action, input, caller: tend.caller, madeBy: tend.madeBy, allowed: [], waiting: new Set() }
    if (who.kind !== "tendy") return release(held)
    const gated: GatedCall = { check, caller: tend.caller, gated: { kind: "tool", call, input, onlyReads: action.onlyReads }, at: at(), madeBy: tend.madeBy }
    const over = supervisorsOver(roster.roster(), picks, who.tendy)
    if (over.length === 0) return release(held)
    const rulings = await Promise.all(
      over.flatMap((picked) =>
        roleOf(picked.role).supervises.map(async (supervisor) => {
          const named = `${picked.role}.${supervisor.id}`
          const on = opening(tendHand(picked.role, picked.by), { kind: "caller" }, roleStore(picked.role), [])
          const look = await runWhen(on, named, (sup) => supervisor.when(sup, gated))
          if (look.kind === "nothing") return null
          if (look.kind === "crashed") return { by: picked.role, ruling: { kind: "refuse", reason: look.words } as Ruling }
          return { by: picked.role, ruling: await runRuling(on, named, (sup) => supervisor.then(sup, gated, look.seen)) }
        }),
      ),
    )
    const heard = rulings.filter((one): one is { readonly by: RoleId; readonly ruling: Ruling } => one !== null)
    heard.forEach(({ by, ruling }) => {
      if (ruling.kind !== "ask") kept.verdicts.push({ check, verdict: settledBy(ruling, by) })
    })
    const refusing = heard.find(({ ruling }) => ruling.kind === "refuse")
    if (refusing !== undefined && refusing.ruling.kind === "refuse") return refused("denied", `${refusing.by} refused ${call}: ${refusing.ruling.reason}`)
    heard.forEach(({ by, ruling }) => {
      if (ruling.kind === "allow") held.allowed.push({ reason: ruling.reason, by, words: ruling.words })
      if (ruling.kind === "ask") askPerson(held, by, ruling)
    })
    if (held.waiting.size > 0) return queued("the person to answer", { kind: "ask", ask: [...held.waiting][0]! })
    return release(held)
  }

  const supervisorOf = (tend: Tend, to: TendyId): RoleId | null => {
    const role = tend.caller.role
    if (tend.caller.who.kind !== "tend" || role === null) return null
    return supervisorsOver(roster.roster(), picks, to).some((picked) => picked.role === role) ? role : null
  }

  const host: Host = {
    call: async (tend, call, input) => {
      const role = tend.caller.role
      if (role !== null && !(roles.get(role)?.tools ?? []).includes(call)) return refused("denied", `${role} does not pick ${call}`)
      const tool = tools.get(toolOf(call))
      const action = tool === undefined ? undefined : tool.actions[call.slice(tool.id.length + 1)]
      if (tool === undefined || action === undefined) return refused({ kind: "unknown", closest: closest(call, calls()) }, `no tool action is called ${call}`)
      return supervised(tend, call, action, input)
    },
    handOff: async (tend, to, work) => {
      if (!roles.has(to)) return refused({ kind: "unknown", closest: closest(to, roles.keys()) }, `no role is called ${to}`)
      const briefed = briefFor(to, work.brief)
      if (briefed !== null) return briefed
      const garden = tend.caller.garden
      const holder = roster.roster().entries.find((entry) => entry.parent === garden && entry.role === to && entry.helping === null && !sameHand({ kind: "tendy", tendy: entry.id }, tend.caller.who))
      if (holder === undefined) {
        pending.push({ by: tend.caller.who, garden, to, work })
        return queued(`someone wearing ${to} in the garden of ${garden}`, "role")
      }
      kept.handOffs.push({ by: tend.caller.who, to, reached: holder.id, work })
      return doneAll({ handedTo: to, reached: holder.id })
    },
    start: async (tend, role, brief, once) => startNow(tend, role, brief, once),
    end: async (tend, tendy, why) => {
      const started = kept.starts.some((start) => start.tendy === tendy && sameHand(start.by, tend.caller.who))
      if (!started) return refused("denied", `${tendy} is its starter's to end`)
      if (getTendy(roster.roster(), tendy) === null) return refused("gone", `${tendy} has ended already`)
      roster.remove(tendy)
      kept.ends.push({ tendy, why })
      return done("ended", tendy)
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
      const another = raiser !== undefined && raiser.kind === "tendy" && who.kind === "tendy" && raiser.tendy !== who.tendy
      if (!another) return withdrawNow(tend, ask, why)
      openAsks.delete(ask)
      kept.closes.push({ ask, why, answeredElsewhere })
      return done("closed", ask)
    },
    mail: async (tend, to, body) => {
      const refusing = roster.live(to)
      if (refusing !== null) return { kind: "refused", refusal: refusing }
      const supervisor = supervisorOf(tend, to)
      if (supervisor !== null) return refused("denied", `${supervisor} supervises ${to}, and a Tendy never hears from its supervisor`)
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
    listen: async (tend, listener) => {
      const who = tend.caller.who
      if (who.kind !== "tendy") return refused("denied", "only a Tendy adds a listener; a tool or a role declares its own")
      const key = `${who.tendy}:${listener.id}`
      sources.set(key, { by: who.tendy, listener })
      since.set(`source:${key}`, now())
      lastLook.delete(`source:${key}`)
      kept.listens.push({ by: who.tendy, listener })
      return done("listening", listener.id)
    },
    unlisten: async (tend, listener) => {
      const who = tend.caller.who
      const own = [...sources.values()].filter((source) => who.kind === "tendy" && source.by === who.tendy)
      const found = own.find((source) => source.listener.id === listener)
      if (found === undefined) return refused({ kind: "unknown", closest: closest(listener, own.map((source) => source.listener.id)) }, `no listener of yours is called ${listener}`)
      sources.delete(`${found.by}:${listener}`)
      return done("unlistened", listener)
    },
    listeners: (tend) => {
      const who = tend.caller.who
      return [...sources.values()].filter((source) => who.kind === "tendy" && source.by === who.tendy).map((source) => source.listener)
    },
    push: async (tend, push) => {
      kept.pushes.push({ by: tend.caller.who, push })
      return done("pushed", push.to)
    },
    squash: async (tend, base, message) => {
      kept.squashes.push({ by: tend.caller.who, base, message })
      return done("squashed", mint().toString(16).padStart(40, "0"))
    },
    step: (_tend, _name, work) => work(),
    setting: (_tend, setting) => {
      const declared = settings.get(setting)
      if (declared === undefined) return null
      return { chosen: chosen.get(setting) ?? null, default: declared.default }
    },
    roster: (tend) => seenBy(roster.roster(), tend.caller.who),
    covered: (tend) => {
      const role = tend.caller.role
      const picked = picks.get(tend.caller.garden) ?? []
      if (tend.caller.who.kind !== "tend" || role === null || !picked.includes(role)) return []
      return coveredBy(roster.roster(), tend.caller.garden)
    },
    told: (tendy) => words.told(tendy),
  }

  const tendOf = (tendy: TendyId): Tend => {
    const entry = entryOf(tendy)
    return openRun(opening(callerOf(entry), { kind: "caller" }, roleStore(entry.role), [])).tend
  }

  const listenerUnit = (key: string, from: number, listener: Listener, named: string, on: Opening): Unit => ({
    kind: "listener",
    key,
    since: from,
    every: listener.every,
    listener: listener.id,
    named,
    opening: on,
    when: (tend) => listener.when(tend),
    then: (tend, seen) => listener.then(tend, seen),
  })

  const isolated = async (source: string, tend: Tend, args: readonly Json[]): Promise<Json> => {
    const ran = await isolate.run(source, tend, args, LISTENER_LIMIT_MS)
    if (ran.kind === "refused") throw new Error(ran.refusal.why)
    return ran.value
  }

  const sourceUnit = (key: string, source: Listened): Unit | null => {
    const entry = getTendy(roster.roster(), source.by)
    if (entry === null) return null
    const { id, every, when, then } = source.listener
    const on = opening(callerOf(entry), { kind: "listener", listener: id }, roleStore(entry.role), [])
    return {
      kind: "listener",
      key: `source:${key}`,
      since: since.get(`source:${key}`) ?? now(),
      every,
      listener: id,
      named: `${source.by}.${id}`,
      opening: on,
      when: (tend) => isolated(when, tend, []),
      then: async (tend, seen) => {
        await isolated(then, tend, [seen as Json])
        return { kind: "settled" }
      },
    }
  }

  const units = (): Unit[] => {
    const entries = roster.roster().entries
    const ofTools = [...tools.values()].flatMap((tool) => [
      ...tool.listens.map((listener) =>
        listenerUnit(`tool:${tool.id}:${listener.id}`, FAKE_START, listener, `${tool.id}.${listener.id}`, opening(tendHand(null, HOME), { kind: "listener", listener: listener.id }, toolStore(tool.id), [])),
      ),
      ...tool.publishes.map(
        (one): Unit => ({
          kind: "publish",
          key: `publish:${tool.id}:${one.name}`,
          since: FAKE_START,
          every: one.every,
          name: sourceName(tool.id, one.name),
          opening: opening(tendHand(null, HOME), { kind: "caller" }, toolStore(tool.id), []),
          read: (tend) => one.read(tend),
        }),
      ),
    ])
    const ofWearers = entries.flatMap((entry) =>
      (roles.get(entry.role)?.listens ?? []).map((listener) =>
        listenerUnit(`role:${entry.id}:${listener.id}`, since.get(`tendy:${entry.id}`) ?? FAKE_START, listener, `${entry.role}.${listener.id}`, opening(callerOf(entry), { kind: "listener", listener: listener.id }, roleStore(entry.role), [])),
      ),
    )
    const ofPickers = [...picks].flatMap(([picker, chosen]) =>
      chosen.flatMap((role) =>
        (roles.get(role)?.listens ?? []).map((listener) =>
          listenerUnit(`picked:${picker}:${role}:${listener.id}`, since.get(`picked:${picker}:${role}`) ?? FAKE_START, listener, `${role}.${listener.id}`, opening(tendHand(role, picker), { kind: "listener", listener: listener.id }, roleStore(role), [])),
        ),
      ),
    )
    const ofSources = [...sources].flatMap(([key, source]) => {
      const unit = sourceUnit(key, source)
      return unit === null ? [] : [unit]
    })
    return [...ofTools, ...ofWearers, ...ofPickers, ...ofSources]
  }

  const dueAt = (unit: Unit): number => (lastLook.get(unit.key) ?? unit.since) + unit.every

  const lookAt = async (unit: Unit): Promise<Looked | null> => {
    if (unit.kind === "publish") {
      const run = openRun(unit.opening)
      try {
        published.set(unit.name, await unit.read(run.tend))
      } finally {
        run.end()
      }
      return null
    }
    const by = unit.opening.caller.who
    if (running.has(unit.key)) return { listener: unit.listener, for: by, seen: "skipped" }
    const look = await runWhen(unit.opening, unit.named, unit.when)
    if (look.kind === "nothing") return { listener: unit.listener, for: by, seen: "nothing" }
    if (look.kind === "crashed") {
      kept.acts.push({ listener: unit.listener, for: by, outcome: { kind: "crashed", words: look.words } })
      return { listener: unit.listener, for: by, seen: "crashed" }
    }
    const acting = runThen(unit.opening, unit.named, (tend) => unit.then(tend, look.seen)).then((outcome) => {
      kept.acts.push({ listener: unit.listener, for: by, outcome })
      running.delete(unit.key)
    })
    running.set(unit.key, acting)
    await settledSoon(acting)
    return { listener: unit.listener, for: by, seen: "acting" }
  }

  const advance = async (ms: number): Promise<readonly Looked[]> => {
    const target = now() + ms
    const looked: Looked[] = []
    let due = units().filter((unit) => dueAt(unit) <= target)
    while (due.length > 0) {
      const next = Math.min(...due.map(dueAt))
      fake.clock.advance(next - now())
      for (const unit of due.filter((one) => dueAt(one) === next)) {
        lastLook.set(unit.key, next)
        const seen = await lookAt(unit)
        if (seen !== null) looked.push(seen)
      }
      due = units().filter((unit) => dueAt(unit) <= target)
    }
    fake.clock.advance(target - now())
    return looked
  }

  const acted = async (): Promise<readonly Acted[]> => {
    while (running.size > 0) await Promise.all(running.values())
    return structuredClone(kept.acts)
  }

  const answer = async (ask: AskId, label: string): Promise<Answer> => {
    if (!openAsks.has(ask)) return refused({ kind: "unknown", closest: closest(ask, openAsks.keys()) }, `no ask ${ask} is open`)
    const settling = asked.get(ask)
    openAsks.delete(ask)
    if (settling === undefined) return done("answered", ask)
    asked.delete(ask)
    const option = settling.options.find((one) => one.label === label)
    if (option === undefined) return refused("invalid", `${ask} offers ${settling.options.map((one) => one.label).join(", ")}, not ${label}`)
    const { held } = settling
    held.waiting.delete(ask)
    kept.verdicts.push({ check: held.check, verdict: settledBy(option.settles, settling.by) })
    if (option.settles.kind === "refuse") {
      held.waiting.forEach((other) => {
        openAsks.delete(other)
        asked.delete(other)
      })
      const answered = refused("denied", `${settling.by} refused ${held.call}: ${option.settles.reason}`)
      kept.released.push({ check: held.check, answer: answered })
      return answered
    }
    held.allowed.push({ reason: option.settles.reason, by: settling.by, words: option.settles.words })
    if (held.waiting.size > 0) return queued("the person to answer", { kind: "ask", ask: [...held.waiting][0]! })
    const released = await release(held)
    kept.released.push({ check: held.check, answer: released })
    return released
  }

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
    home: HOME,
    fake,
    clock: fake.clock,
    roster,
    words,
    isolate,
    wear: (role) => {
      const worn = roleOf(role)
      if (worn.id === GARDENER) throw new Error("exactly one Tendy is the Gardener, and the garden planted it")
      return tendOf(plant(worn.id, HOME, null))
    },
    tendOf,
    supervise: (tendy, role) => {
      const worn = roleOf(role)
      if (worn.supervises.length === 0 && worn.listens.length === 0) throw new Error(`${role} neither supervises nor listens, so picking it as a supervisor does nothing`)
      entryOf(tendy)
      const chosen = picks.get(tendy) ?? []
      if (chosen.includes(worn.id)) return
      picks.set(tendy, [...chosen, worn.id])
      since.set(`picked:${tendy}:${worn.id}`, now())
    },
    advance,
    acted,
    answer,
    published: (name) => published.get(name) ?? null,
    sources: () =>
      Object.fromEntries([...tools.values()].flatMap((tool) => tool.publishes.map((one) => [sourceName(tool.id, one.name), { shape: one.shape, params: [] }] as const))),
    choose,
    write: (field, value) => {
      const declared = settings.get(field.id)
      if (declared === undefined) throw new Error(`nothing declares the setting ${field.id}`)
      if (!canWrite(field.control, value)) throw new Error(`the field on ${field.id} at ${JSON.stringify(field.path)} is a ${field.control.kind} field, which cannot write ${JSON.stringify(value)}`)
      const written = writeAt(chosen.get(field.id) ?? declared.default, field.path, value)
      if (written === null) throw new Error(`the setting ${field.id} holds no place ${JSON.stringify(field.path)}`)
      choose(field.id, written)
    },
    leave: async (tendy) => {
      const left = getTendy(roster.roster(), tendy)
      if (left === null) return
      roster.remove(tendy)
      sources.forEach((source, key) => {
        if (source.by === tendy) sources.delete(key)
      })
      const caller = tendHand(null, standsIn(left))
      await Promise.all(
        [...tools.values()].map(async (tool) => {
          const run = openRun(opening(caller, { kind: "caller" }, toolStore(tool.id), []))
          try {
            await tool.ended(run.tend, tendy)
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
