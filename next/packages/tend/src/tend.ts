import {
  askerOf,
  decodeWith,
  idRefusalWords,
  PageId,
  RegionId,
  RoleId,
  SettingId,
  type Answer,
  type Ask,
  type AskId,
  type Decoder,
  type IdKind,
  type Json,
  type PageBody,
  type Refusal,
  type TendyId,
  type ThreadId,
  type View,
} from "../../protocol/src/index"
import { sleep, type Branch, type Push, type World } from "../../world/src/index"
import { InputShapeRefused, validateActionInput } from "./action-schema"
import { refusal, refused, type Outcome } from "./answers"
import { CallName, ListenerId } from "./ids"
import type { Action } from "./declare"
import type { Allowed, Caller, MadeBy, Roster, RosterEntry, Ruling, Telling } from "./ports"
import type { ListenerSource, Work } from "./work"

export type Written = { readonly kind: "written" } | { readonly kind: "closed" }

export type Store = {
  get(key: string): Promise<Json | null>
  put(key: string, value: Json): Promise<Written>
  remove(key: string): Promise<Written>
  keys(): Promise<readonly string[]>
  update(key: string, change: (now: Json | null) => Json | null): Promise<Written>
}

export type SettingRead<T> = { readonly kind: "value"; readonly value: T } | { readonly kind: "refused"; readonly refusal: Refusal }

export type SettingValue = { readonly chosen: Json | null; readonly default: Json }

export type ListenerText = { readonly id: string; readonly every: number; readonly when: string; readonly then: string }

export type Tend = {
  readonly caller: Caller
  readonly madeBy: MadeBy
  readonly world: World
  readonly store: Store
  readonly signal: AbortSignal
  call(call: string, input: Json): Promise<Answer>
  handOff(to: string, work: Work): Promise<Answer>
  start(role: string, brief: string): Promise<Answer>
  startOnce(key: string, role: string, brief: string): Promise<Answer>
  end(tendy: TendyId, why: string): Promise<Answer>
  ask(ask: Ask): Promise<Answer>
  withdraw(ask: AskId, why: string): Promise<Answer>
  close(ask: AskId, why: string, answeredElsewhere: string | null): Promise<Answer>
  mail(to: TendyId, body: string): Promise<Answer>
  draw(region: string, view: View): Promise<Answer>
  page(region: string, page: string, body: PageBody): Promise<Answer>
  reply(thread: ThreadId, body: string): Promise<Answer>
  resolve(thread: ThreadId): Promise<Answer>
  setting<T>(id: string, as: Decoder<T>): SettingRead<T>
  listen(listener: ListenerText): Promise<Answer>
  unlisten(id: string): Promise<Answer>
  listeners(): readonly ListenerSource[]
  push(push: Push): Promise<Answer>
  squash(base: Branch, message: string): Promise<Answer>
  roster(): Roster
  covered(): readonly RosterEntry[]
  told(tendy: TendyId): Promise<Telling>
  step<T>(name: string, work: () => Promise<T>): Promise<T>
  checked(): readonly Allowed[]
}

export type Host = {
  call(tend: Tend, call: CallName, input: Json): Promise<Answer>
  handOff(tend: Tend, to: RoleId, work: Work): Promise<Answer>
  start(tend: Tend, role: RoleId, brief: string, once: string | null): Promise<Answer>
  end(tend: Tend, tendy: TendyId, why: string): Promise<Answer>
  ask(tend: Tend, ask: Ask): Promise<Answer>
  withdraw(tend: Tend, ask: AskId, why: string): Promise<Answer>
  close(tend: Tend, ask: AskId, why: string, answeredElsewhere: string | null): Promise<Answer>
  mail(tend: Tend, to: TendyId, body: string): Promise<Answer>
  draw(tend: Tend, region: RegionId, view: View): Promise<Answer>
  page(tend: Tend, region: RegionId, page: PageId, body: PageBody): Promise<Answer>
  reply(tend: Tend, thread: ThreadId, body: string): Promise<Answer>
  resolve(tend: Tend, thread: ThreadId): Promise<Answer>
  listen(tend: Tend, listener: ListenerSource): Promise<Answer>
  unlisten(tend: Tend, listener: ListenerId): Promise<Answer>
  listeners(tend: Tend): readonly ListenerSource[]
  push(tend: Tend, push: Push): Promise<Answer>
  squash(tend: Tend, base: Branch, message: string): Promise<Answer>
  step<T>(tend: Tend, name: string, work: () => Promise<T>): Promise<T>
  setting(tend: Tend, id: SettingId): SettingValue | null
  roster(tend: Tend): Roster
  covered(tend: Tend): readonly RosterEntry[]
  told(tendy: TendyId): Promise<Telling>
}

export type Opening = {
  readonly host: Host
  readonly caller: Caller
  readonly madeBy: MadeBy
  readonly world: World
  readonly store: Store
  readonly allowed: readonly Allowed[]
}

export type Run = { readonly tend: Tend; end(): void }

export const TOOL_DEADLINE_MS = 60_000

const closedStore = (store: Store, ended: AbortSignal): Store => {
  const closed: Promise<Written> = Promise.resolve({ kind: "closed" })
  return {
    get: (key) => store.get(key),
    keys: () => store.keys(),
    put: (key, value) => (ended.aborted ? closed : store.put(key, value)),
    remove: (key) => (ended.aborted ? closed : store.remove(key)),
    update: (key, change) => (ended.aborted ? closed : store.update(key, change)),
  }
}

const settingRead = <T>(id: SettingId, value: SettingValue, as: Decoder<T>): SettingRead<T> => {
  if (value.chosen === null) {
    const fallback = decodeWith(as, value.default)
    if (fallback.kind === "refused") throw new Error(`the setting ${id} is declared as another type: ${fallback.why}`)
    return { kind: "value", value: fallback.value }
  }
  const chosen = decodeWith(as, value.chosen)
  if (chosen.kind === "decoded") return { kind: "value", value: chosen.value }
  const detail = typeof value.chosen === "string" ? "" : ` (${chosen.why})`
  return { kind: "refused", refusal: refusal("invalid", `the value chosen for ${id} does not read as that setting${detail}; choose it again in settings`) }
}

export const openRun = (opening: Opening): Run => {
  const { host, caller, madeBy, world, allowed } = opening
  const ending = new AbortController()
  const store = closedStore(opening.store, ending.signal)
  const act = (verb: () => Promise<Answer>): Promise<Answer> =>
    ending.signal.aborted ? Promise.resolve(refused("gone", "the run this context was handed to has ended")) : verb()
  const spelled = <T>(kind: IdKind<T>, text: string, verb: (id: T) => Promise<Answer>): Promise<Answer> =>
    act(() => {
      const parsed = kind.parse(text)
      return parsed.kind === "id" ? verb(parsed.id) : Promise.resolve(refused("invalid", idRefusalWords(parsed.refusal)))
    })
  const listening = (listener: ListenerText): Promise<Answer> =>
    spelled(ListenerId, listener.id, (id) => {
      const often = Number.isInteger(listener.every) && listener.every > 0
      if (!often) return Promise.resolve(refused("invalid", `${id}: every must be a whole number of milliseconds above 0`))
      if (listener.when.trim() === "" || listener.then.trim() === "") return Promise.resolve(refused("invalid", `${id}: when and then must each hold the source of a function`))
      return host.listen(tend, { id, every: listener.every, when: listener.when, then: listener.then })
    })
  const tend: Tend = {
    caller,
    madeBy,
    world,
    store,
    signal: ending.signal,
    call: (call, input) => spelled(CallName, call, (name) => host.call(tend, name, input)),
    handOff: (to, work) => spelled(RoleId, to, (role) => host.handOff(tend, role, work)),
    start: (role, brief) => spelled(RoleId, role, (id) => host.start(tend, id, brief, null)),
    startOnce: (key, role, brief) => spelled(RoleId, role, (id) => host.start(tend, id, brief, key)),
    end: (tendy, why) => act(() => host.end(tend, tendy, why)),
    ask: (ask) =>
      askerOf(caller.who) === ask.from
        ? act(() => host.ask(tend, ask))
        : Promise.resolve(refused("denied", "an ask is its asker's own: from names the Tendy raising it")),
    withdraw: (ask, why) => act(() => host.withdraw(tend, ask, why)),
    close: (ask, why, answeredElsewhere) => act(() => host.close(tend, ask, why, answeredElsewhere)),
    mail: (to, body) => act(() => host.mail(tend, to, body)),
    draw: (region, view) => spelled(RegionId, region, (id) => host.draw(tend, id, view)),
    page: (region, page, body) => spelled(RegionId, region, (id) => spelled(PageId, page, (pageId) => host.page(tend, id, pageId, body))),
    reply: (thread, body) => act(() => host.reply(tend, thread, body)),
    resolve: (thread) => act(() => host.resolve(tend, thread)),
    setting: (id, as) => {
      const setting = SettingId.spelled(id)
      const value = host.setting(tend, setting)
      if (value === null) throw new Error(`nothing declares the setting ${id}`)
      return settingRead(setting, value, as)
    },
    listen: listening,
    unlisten: (id) => spelled(ListenerId, id, (listener) => host.unlisten(tend, listener)),
    listeners: () => host.listeners(tend),
    push: (push) => act(() => host.push(tend, push)),
    squash: (base, message) => act(() => host.squash(tend, base, message)),
    roster: () => host.roster(tend),
    covered: () => host.covered(tend),
    told: (tendy) => host.told(tendy),
    step: (name, work) => host.step(tend, name, work),
    checked: () => allowed,
  }
  return { tend, end: () => ending.abort(new Error("the run ended")) }
}

const wordsOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

export const runAction = async (opening: Opening, call: CallName, action: Action, input: Json): Promise<Answer> => {
  const decoded = ((): { readonly kind: "decoded"; readonly input: Json } | { readonly kind: "refused"; readonly answer: Answer } => {
    try {
      return { kind: "decoded", input: validateActionInput(action.input, input) as Json }
    } catch (error) {
      if (error instanceof InputShapeRefused) return { kind: "refused", answer: refused("invalid", `${call}: ${error.message}`) }
      throw error
    }
  })()
  if (decoded.kind === "refused") return decoded.answer
  const run = openRun(opening)
  const deadline = new AbortController()
  const late = sleep(opening.world.clock, TOOL_DEADLINE_MS, deadline.signal).then(
    () => refused("unreachable", `${call} did not answer within ${TOOL_DEADLINE_MS / 1000} s`),
    () => null,
  )
  const calling = (async (): Promise<Answer> => action.call(run.tend, decoded.input as never))().catch((error: unknown) =>
    refused("unreachable", `${call} failed: ${wordsOf(error)}`),
  )
  try {
    return (await Promise.race([calling, late])) ?? (await calling)
  } finally {
    deadline.abort()
    run.end()
  }
}

const inRun = async <T>(opening: Opening, work: (tend: Tend) => Promise<T>): Promise<T> => {
  const run = openRun(opening)
  try {
    return await work(run.tend)
  } finally {
    run.end()
  }
}

export type Look = { readonly kind: "nothing" } | { readonly kind: "seen"; readonly seen: unknown } | { readonly kind: "crashed"; readonly words: string }

export const runWhen = async (opening: Opening, named: string, when: (tend: Tend) => Promise<unknown>): Promise<Look> => {
  try {
    const seen = await inRun(opening, when)
    return seen === null || seen === false ? { kind: "nothing" } : { kind: "seen", seen }
  } catch (error) {
    return { kind: "crashed", words: `${named} crashed while it looked: ${wordsOf(error)}` }
  }
}

export const runThen = async (opening: Opening, named: string, then: (tend: Tend) => Promise<Outcome>): Promise<Outcome> => {
  try {
    return await inRun(opening, then)
  } catch (error) {
    return { kind: "crashed", words: `${named} crashed: ${wordsOf(error)}` }
  }
}

export const runRuling = async (opening: Opening, named: string, then: (tend: Tend) => Promise<Ruling>): Promise<Ruling> => {
  try {
    return await inRun(opening, then)
  } catch (error) {
    return { kind: "refuse", reason: `${named} crashed, so the call stays refused: ${wordsOf(error)}` }
  }
}
