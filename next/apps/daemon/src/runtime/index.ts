import { CheckId, closest, type Answer, type Json, type RoleId, type TendyId } from "../../../../packages/protocol/src/index"
import { refused } from "../../../../packages/tend/src/answers"
import { CallName, toolOf } from "../../../../packages/tend/src/ids"
import { getTendy, standsIn, supervisorsOver, type Allowed, type Caller, type GatedCall, type MadeBy, type Picks, type Roster, type Ruling } from "../../../../packages/tend/src/ports"
import { runAction, runRuling, runWhen, type Host, type Opening, type Store, type Written } from "../../../../packages/tend/src/tend"
import type { World } from "../../../../packages/world/src/index"
import type { Registry } from "../registry/index"

export type RuntimeOptions = {
  readonly world: World
  readonly registry: Registry
  readonly roster: () => Roster
  readonly picks: () => Picks
  readonly start: (by: TendyId, role: RoleId, brief: string) => Promise<Answer>
}

export type Runtime = {
  call(tendy: TendyId, call: string, input: Json): Promise<Answer>
}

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

const notWired = (verb: string): Answer => refused("unreachable", `${verb} is not wired in the daemon yet`)

type Ruled = { readonly by: RoleId; readonly ruling: Ruling }

export const runtime = (options: RuntimeOptions): Runtime => {
  const { world, registry, roster, picks, start } = options
  const stores = new Map<string, Store>()
  const storeOf = (scope: string): Store => {
    const found = stores.get(scope)
    if (found !== undefined) return found
    const made = memStore()
    stores.set(scope, made)
    return made
  }

  const opening = (caller: Caller, madeBy: MadeBy, store: Store, allowed: readonly Allowed[]): Opening => ({ host, caller, madeBy, world, store, allowed })

  const ruled = async (caller: Caller, tendy: TendyId, call: CallName, input: Json, onlyReads: boolean, madeBy: MadeBy): Promise<readonly Ruled[]> => {
    const over = supervisorsOver(roster(), picks(), tendy)
    const gated: GatedCall = { check: CheckId.spelled(`check-${world.ids.mint()}`), caller, gated: { kind: "tool", call, input, onlyReads }, at: new Date(world.clock.now()).toISOString(), madeBy }
    const rulings = await Promise.all(
      over.flatMap((picked) =>
        (registry.role(picked.role)?.supervises ?? []).map(async (supervisor): Promise<Ruled | null> => {
          const named = `${picked.role}.${supervisor.id}`
          const on = opening({ who: { kind: "tend" }, role: picked.role, garden: picked.by }, { kind: "caller" }, storeOf(`role:${picked.role}`), [])
          const look = await runWhen(on, named, (tend) => supervisor.when(tend, gated))
          if (look.kind === "nothing") return null
          if (look.kind === "crashed") return { by: picked.role, ruling: { kind: "refuse", reason: look.words } }
          return { by: picked.role, ruling: await runRuling(on, named, (tend) => supervisor.then(tend, gated, look.seen)) }
        }),
      ),
    )
    return rulings.filter((one): one is Ruled => one !== null)
  }

  const callAs = async (caller: Caller, tendy: TendyId, text: string, input: Json, madeBy: MadeBy): Promise<Answer> => {
    const parsed = CallName.parse(text)
    if (parsed.kind === "refused") return refused("invalid", `${text} is not a call: name it tool.action`)
    const call = parsed.id
    const entry = getTendy(roster(), tendy)
    if (entry === null) return refused("gone", `${tendy} is not on the roster`)
    const role = registry.role(entry.role)
    if (role === null || !role.tools.includes(call)) return refused("denied", `${entry.role} does not pick ${call}`)
    const action = registry.action(call)
    if (action === null) return refused({ kind: "unknown", closest: closest(call, role.tools) }, `no tool action is called ${call}`)
    const heard = await ruled(caller, tendy, call, input, action.onlyReads, madeBy)
    const refusing = heard.find((one) => one.ruling.kind === "refuse")
    if (refusing !== undefined && refusing.ruling.kind === "refuse") return refused("denied", `${refusing.by} refused ${call}: ${refusing.ruling.reason}`)
    const asking = heard.find((one) => one.ruling.kind === "ask")
    if (asking !== undefined) return refused("unreachable", `${asking.by} would ask the person about ${call}, and asking the person is not wired in the daemon yet`)
    const allowed = heard.flatMap((one): Allowed[] => (one.ruling.kind === "allow" ? [{ reason: one.ruling.reason, by: one.by, words: one.ruling.words }] : []))
    return runAction(opening(caller, madeBy, storeOf(`tool:${toolOf(call)}`), allowed), call, action, input)
  }

  const callerOf = (tendy: TendyId): Caller | null => {
    const entry = getTendy(roster(), tendy)
    return entry === null ? null : { who: { kind: "tendy", tendy }, role: entry.role, garden: standsIn(entry) }
  }

  const host: Host = {
    call: async (tend, call, input) => {
      const who = tend.caller.who
      if (who.kind !== "tendy") return notWired("a call made by anyone but a Tendy")
      return callAs(tend.caller, who.tendy, call, input, tend.madeBy)
    },
    handOff: async () => notWired("tend.handOff"),
    start: async (tend, role, brief, once) => {
      const who = tend.caller.who
      if (who.kind !== "tendy") return notWired("a start made by anyone but a Tendy")
      if (once !== null) return notWired("tend.startOnce")
      return start(who.tendy, role, brief)
    },
    end: async () => notWired("tend.end"),
    ask: async () => notWired("tend.ask"),
    withdraw: async () => notWired("tend.withdraw"),
    close: async () => notWired("tend.close"),
    mail: async () => notWired("tend.mail"),
    draw: async () => notWired("tend.draw"),
    page: async () => notWired("tend.page"),
    reply: async () => notWired("tend.reply"),
    resolve: async () => notWired("tend.resolve"),
    listen: async () => notWired("tend.listen"),
    unlisten: async () => notWired("tend.unlisten"),
    listeners: () => [],
    push: async () => notWired("tend.push"),
    squash: async () => notWired("tend.squash"),
    step: (_tend, _name, work) => work(),
    setting: () => null,
    roster: () => roster(),
    covered: () => [],
    told: async () => ({ kind: "refused", refusal: { kind: { kind: "unreachable" }, why: "tend.told is not wired in the daemon yet" } }),
  }

  return {
    call: async (tendy, call, input) => {
      const caller = callerOf(tendy)
      if (caller === null) return refused("gone", `${tendy} is not on the roster`)
      return callAs(caller, tendy, call, input, { kind: "caller" })
    },
  }
}
