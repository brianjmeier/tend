import {
  askerOf,
  decodeWith,
  gardenOfSession,
  idRefusalWords,
  PageId,
  RegionId,
  RoleId,
  RoleName,
  SettingId,
  type Answer,
  type Ask,
  type AskId,
  type Asker,
  type CheckId,
  type Decoder,
  type GardenId,
  type IdKind,
  type Json,
  type PageBody,
  type Refusal,
  type SessionId,
  type ThreadId,
  type View,
} from "../../protocol/src/index"
import { sleep, type Branch, type Push, type World } from "../../world/src/index"
import { InputShapeRefused, validateActionInput } from "./action-schema"
import { refusal, refused, type Outcome } from "./answers"
import { CallName, type MonitorId } from "./ids"
import type { Action, Rule } from "./declare"
import type { Allowed, Caller, Roster, Settle, Telling } from "./ports"
import type { Event, Monitored, MonitorSpec, Work } from "./work"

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

export type Cx = {
  readonly caller: Caller
  readonly world: World
  readonly store: Store
  readonly signal: AbortSignal
  call(call: string, input: Json): Promise<Answer>
  handOff(garden: GardenId, to: string, work: Work): Promise<Answer>
  start(role: string, brief: string): Promise<Answer>
  startIn(garden: GardenId, role: string, brief: string): Promise<Answer>
  startOnce(key: string, role: string, brief: string): Promise<Answer>
  end(session: SessionId, why: string): Promise<Answer>
  ask(ask: Ask): Promise<Answer>
  withdraw(ask: AskId, why: string): Promise<Answer>
  close(ask: AskId, why: string, answeredElsewhere: string | null): Promise<Answer>
  mail(to: SessionId, body: string): Promise<Answer>
  draw(region: string, view: View): Promise<Answer>
  page(region: string, page: string, body: PageBody): Promise<Answer>
  reply(thread: ThreadId, body: string): Promise<Answer>
  resolve(thread: ThreadId): Promise<Answer>
  setting<T>(id: string, as: Decoder<T>): SettingRead<T>
  monitor(spec: MonitorSpec): Promise<Answer>
  unmonitor(monitor: MonitorId): Promise<Answer>
  monitors(): readonly Monitored[]
  push(push: Push): Promise<Answer>
  squash(base: Branch, message: string): Promise<Answer>
  roster(): Roster
  told(session: SessionId): Promise<Telling>
  verdict(check: CheckId, settle: Settle): Promise<Answer>
  step<T>(name: string, work: () => Promise<T>): Promise<T>
  checked(): Allowed | null
  gardenWorked(): GardenId
}

export type Host = {
  call(cx: Cx, call: CallName, input: Json): Promise<Answer>
  handOff(cx: Cx, garden: GardenId, to: RoleName, work: Work): Promise<Answer>
  start(cx: Cx, role: RoleId, brief: string, once: string | null): Promise<Answer>
  startIn(cx: Cx, garden: GardenId, role: RoleId, brief: string): Promise<Answer>
  end(cx: Cx, session: SessionId, why: string): Promise<Answer>
  ask(cx: Cx, ask: Ask): Promise<Answer>
  withdraw(cx: Cx, ask: AskId, why: string): Promise<Answer>
  close(cx: Cx, ask: AskId, why: string, answeredElsewhere: string | null): Promise<Answer>
  mail(cx: Cx, to: SessionId, body: string): Promise<Answer>
  draw(cx: Cx, region: RegionId, view: View): Promise<Answer>
  page(cx: Cx, region: RegionId, page: PageId, body: PageBody): Promise<Answer>
  reply(cx: Cx, thread: ThreadId, body: string): Promise<Answer>
  resolve(cx: Cx, thread: ThreadId): Promise<Answer>
  monitor(cx: Cx, spec: MonitorSpec): Promise<Answer>
  unmonitor(cx: Cx, monitor: MonitorId): Promise<Answer>
  monitors(cx: Cx): readonly Monitored[]
  push(cx: Cx, push: Push): Promise<Answer>
  squash(cx: Cx, base: Branch, message: string): Promise<Answer>
  verdict(cx: Cx, check: CheckId, settle: Settle): Promise<Answer>
  step<T>(cx: Cx, name: string, work: () => Promise<T>): Promise<T>
  setting(cx: Cx, id: SettingId): SettingValue | null
  workedIn(garden: GardenId): GardenId
  roster(): Roster
  told(session: SessionId): Promise<Telling>
}

export type Opening = {
  readonly host: Host
  readonly caller: Caller
  readonly world: World
  readonly store: Store
  readonly allowed: Allowed | null
}

export type Run = { readonly cx: Cx; end(): void }

export const TOOL_DEADLINE_MS = 60_000

export const startsIn = (caller: Caller): GardenId => (caller.who.kind === "session" ? gardenOfSession(caller.who.session) : caller.garden)

const sameAsker = (a: Asker | null, b: Asker): boolean => {
  if (a === null || a.kind !== b.kind) return false
  if (a.kind === "session" && b.kind === "session") return a.session === b.session
  return a.kind === "tendy" && b.kind === "tendy" && a.tendy === b.tendy
}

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
  const { host, caller, world, allowed } = opening
  const ending = new AbortController()
  const store = closedStore(opening.store, ending.signal)
  const act = (verb: () => Promise<Answer>): Promise<Answer> =>
    ending.signal.aborted ? Promise.resolve(refused("gone", "the run this context was handed to has ended")) : verb()
  const spelled = <T>(kind: IdKind<T>, text: string, verb: (id: T) => Promise<Answer>): Promise<Answer> =>
    act(() => {
      const parsed = kind.parse(text)
      return parsed.kind === "id" ? verb(parsed.id) : Promise.resolve(refused("invalid", idRefusalWords(parsed.refusal)))
    })
  const cx: Cx = {
    caller,
    world,
    store,
    signal: ending.signal,
    call: (call, input) => spelled(CallName, call, (name) => host.call(cx, name, input)),
    handOff: (garden, to, work) => spelled(RoleName, to, (role) => host.handOff(cx, garden, role, work)),
    start: (role, brief) => spelled(RoleId, role, (id) => host.start(cx, id, brief, null)),
    startIn: (garden, role, brief) => spelled(RoleId, role, (id) => host.startIn(cx, garden, id, brief)),
    startOnce: (key, role, brief) => spelled(RoleId, role, (id) => host.start(cx, id, brief, key)),
    end: (session, why) => act(() => host.end(cx, session, why)),
    ask: (ask) =>
      sameAsker(askerOf(caller.who), ask.from)
        ? act(() => host.ask(cx, ask))
        : Promise.resolve(refused("denied", "an ask is its asker's own: from names the session or code Tendy raising it")),
    withdraw: (ask, why) => act(() => host.withdraw(cx, ask, why)),
    close: (ask, why, answeredElsewhere) => act(() => host.close(cx, ask, why, answeredElsewhere)),
    mail: (to, body) => act(() => host.mail(cx, to, body)),
    draw: (region, view) => spelled(RegionId, region, (id) => host.draw(cx, id, view)),
    page: (region, page, body) => spelled(RegionId, region, (id) => spelled(PageId, page, (pageId) => host.page(cx, id, pageId, body))),
    reply: (thread, body) => act(() => host.reply(cx, thread, body)),
    resolve: (thread) => act(() => host.resolve(cx, thread)),
    setting: (id, as) => {
      const setting = SettingId.spelled(id)
      const value = host.setting(cx, setting)
      if (value === null) throw new Error(`nothing declares the setting ${id}`)
      return settingRead(setting, value, as)
    },
    monitor: (spec) => act(() => host.monitor(cx, spec)),
    unmonitor: (monitor) => act(() => host.unmonitor(cx, monitor)),
    monitors: () => host.monitors(cx),
    push: (push) => act(() => host.push(cx, push)),
    squash: (base, message) => act(() => host.squash(cx, base, message)),
    roster: () => host.roster(),
    told: (session) => host.told(session),
    verdict: (check, settle) => act(() => host.verdict(cx, check, settle)),
    step: (name, work) => host.step(cx, name, work),
    checked: () => allowed,
    gardenWorked: () => host.workedIn(caller.garden),
  }
  return { cx, end: () => ending.abort(new Error("the run ended")) }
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
  const calling = (async (): Promise<Answer> => action.call(run.cx, decoded.input as never))().catch((error: unknown) =>
    refused("unreachable", `${call} failed: ${wordsOf(error)}`),
  )
  try {
    return (await Promise.race([calling, late])) ?? (await calling)
  } finally {
    deadline.abort()
    run.end()
  }
}

export const runRule = async (opening: Opening, rule: Rule, event: Event): Promise<Outcome> => {
  const run = openRun(opening)
  try {
    return await rule.run(run.cx, event)
  } catch (error) {
    return { kind: "crashed", words: `${opening.caller.role}.${rule.id} crashed: ${wordsOf(error)}` }
  } finally {
    run.end()
  }
}
