import { closest, type Answer, type CheckId, type Hand, type Json, type Refusal, type TendyId } from "../../../protocol/src/index"
import { sleep } from "../../../world/src/index"
import { refusal, refused } from "../answers"
import type { CallName } from "../ids"
import {
  ambiguousTendy,
  findTendy,
  getTendy,
  type Admission,
  type Admit,
  type Call,
  type Caller,
  type Checked,
  type Checker,
  type GatedCall,
  type Isolate,
  type Isolated,
  type McpTools,
  type Repeat,
  type Roster,
  type RosterEntry,
  type Said,
  type TendyLookup,
  type TendyRef,
  type Telling,
  type Told,
  type ToolListing,
  type Verb,
  type Verbs,
  type Words,
} from "../ports"
import type { Tend } from "../tend"
import type { ListenerSource } from "../work"

export const handKey = (hand: Hand): string => {
  if (hand.kind === "tendy") return `tendy:${hand.tendy}`
  if (hand.kind === "machine") return `machine:${hand.machine}`
  return hand.kind
}

export const sameHand = (a: Hand, b: Hand): boolean => handKey(a) === handKey(b)

export type FakeRoster = {
  put(entry: RosterEntry): void
  remove(id: TendyId): void
  roster(): Roster
  ended(): Roster
  watch(seen: (roster: Roster) => void, signal: AbortSignal): void
  live(tendy: TendyId): Refusal | null
}

export const fakeRoster = (entries: readonly RosterEntry[]): FakeRoster => {
  let now: Roster = { entries: [...entries] }
  let gone: Roster = { entries: [] }
  const watchers = new Set<(roster: Roster) => void>()
  const changed = (next: Roster): void => {
    now = next
    watchers.forEach((seen) => seen(now))
  }
  return {
    put: (entry) => changed({ entries: [...now.entries.filter((kept) => kept.id !== entry.id), entry] }),
    remove: (id) => {
      gone = { entries: [...gone.entries, ...now.entries.filter((kept) => kept.id === id)] }
      changed({ entries: now.entries.filter((kept) => kept.id !== id) })
    },
    roster: () => now,
    ended: () => gone,
    watch: (seen, signal) => {
      if (signal.aborted) return
      watchers.add(seen)
      seen(now)
      signal.addEventListener("abort", () => watchers.delete(seen), { once: true })
    },
    live: (tendy) => {
      if (getTendy(now, tendy) !== null) return null
      if (getTendy(gone, tendy) !== null) return refusal("gone", `${tendy} has ended`)
      return refusal({ kind: "unknown", closest: closest(tendy, now.entries.map((entry) => entry.id)) }, `no Tendy ${tendy} is on the roster`)
    },
  }
}

export type FakeLookup = TendyLookup & { asked(): readonly TendyRef[] }

export const fakeLookup = (roster: FakeRoster): FakeLookup => {
  const asked: TendyRef[] = []
  return {
    find: (ref) => {
      asked.push(ref)
      return findTendy(roster.roster(), ref)
    },
    get: (id) => getTendy(roster.roster(), id),
    ended: (ref) => {
      asked.push(ref)
      return findTendy(roster.roster(), ref) === null && findTendy(roster.ended(), ref) !== null
    },
    ambiguous: (ref) => ambiguousTendy(roster.roster(), ref),
    now: () => roster.roster(),
    watch: (seen, signal) => roster.watch(seen, signal),
    asked: () => [...asked],
  }
}

export type FakeWords = Words & {
  say(tendy: TendyId, said: Said): void
  brief(tendy: TendyId, brief: string): void
}

export const fakeWords = (roster: FakeRoster): FakeWords => {
  const told = new Map<TendyId, Told>()
  const of = (tendy: TendyId): Told => told.get(tendy) ?? { brief: null, said: [] }
  return {
    say: (tendy, said) => {
      const now = of(tendy)
      told.set(tendy, { brief: now.brief, said: [...now.said, said] })
    },
    brief: (tendy, brief) => told.set(tendy, { brief, said: of(tendy).said }),
    told: async (tendy): Promise<Telling> => {
      const refused = roster.live(tendy)
      return refused === null ? { kind: "told", told: of(tendy) } : { kind: "refused", refusal: refused }
    },
  }
}

export type FakeAdmit = Admit & {
  refuse(call: CallName, refusal: Refusal): void
  wears(caller: Caller): void
  asked(): readonly Call[]
}

export const fakeAdmit = (): FakeAdmit => {
  const refusals = new Map<CallName, Refusal>()
  const wearing = new Map<string, Caller>()
  const asked: Call[] = []
  return {
    refuse: (call, refused) => refusals.set(call, refused),
    wears: (caller) => wearing.set(handKey(caller.who), caller),
    asked: () => [...asked],
    admit: (call): Admission => {
      asked.push(call)
      const refused = refusals.get(call.call)
      if (refused !== undefined) return { kind: "refused", refusal: refused }
      return { kind: "admitted", admitted: { caller: wearing.get(handKey(call.caller.who)) ?? call.caller } }
    },
  }
}

type Answering<T> = { readonly kind: "every"; readonly answer: T } | { readonly kind: "never" } | { readonly kind: "held" }

export type FakeChecker = Checker & {
  answer(check: CheckId, checked: Checked): boolean
  asked(): readonly GatedCall[]
}

const checkerOf = (answering: Answering<Checked>): FakeChecker => {
  const asked: GatedCall[] = []
  const held = new Map<CheckId, (checked: Checked) => void>()
  return {
    check: (call) => {
      asked.push(call)
      if (answering.kind === "every") return Promise.resolve(answering.answer)
      if (answering.kind === "never") return new Promise<Checked>(() => {})
      return new Promise<Checked>((resolve) => held.set(call.check, resolve))
    },
    answer: (check, checked) => {
      const waiting = held.get(check)
      if (waiting === undefined) return false
      held.delete(check)
      waiting(checked)
      return true
    },
    asked: () => [...asked],
  }
}

export const fakeChecker = {
  answering: (checked: Checked): FakeChecker => checkerOf({ kind: "every", answer: checked }),
  silent: (): FakeChecker => checkerOf({ kind: "never" }),
  held: (): FakeChecker => checkerOf({ kind: "held" }),
}

export type McpCall = { readonly caller: TendyId; readonly call: CallName; readonly input: Json }

export type FakeMcpTools = McpTools & {
  answer(call: CallName, answer: Answer): void
  listed(): readonly TendyId[]
  called(): readonly McpCall[]
  repeated(): readonly Repeat[]
}

export const fakeMcpTools = (tools: ToolListing): FakeMcpTools => {
  const answers = new Map<CallName, Answer>()
  const listed: TendyId[] = []
  const called: McpCall[] = []
  const repeated: Repeat[] = []
  const call = async (caller: TendyId, name: CallName, input: Json): Promise<Answer> => {
    called.push({ caller, call: name, input })
    const answer = answers.get(name)
    if (answer !== undefined) return answer
    if (tools.tools.some((tool) => tool.call === name)) return refused("unreachable", `nothing answers ${name} yet`)
    return refused({ kind: "unknown", closest: closest(name, tools.tools.map((tool) => tool.call)) }, `no tool is called ${name}`)
  }
  return {
    list: (caller) => {
      listed.push(caller)
      return tools
    },
    call,
    check: (caller, repeat, name, input) => {
      repeated.push(repeat)
      return call(caller, name, input)
    },
    answer: (name, answer) => answers.set(name, answer),
    listed: () => [...listed],
    called: () => [...called],
    repeated: () => [...repeated],
  }
}

export type FakeVerbs = Verbs & {
  asked(): readonly { readonly caller: Caller; readonly verb: Verb }[]
  lists(who: Hand, listeners: readonly ListenerSource[]): void
}

export const fakeVerbs = {
  answering: (answer: Answer): FakeVerbs => {
    const asked: { readonly caller: Caller; readonly verb: Verb }[] = []
    const listening = new Map<string, readonly ListenerSource[]>()
    return {
      act: async (caller, verb) => {
        asked.push({ caller, verb })
        return answer
      },
      listeners: (caller) => listening.get(handKey(caller.who)) ?? [],
      asked: () => [...asked],
      lists: (who, listed) => listening.set(handKey(who), listed),
    }
  },
}

export type Taught = (tend: Tend, args: readonly Json[]) => Promise<Json>

export type IsolateRun = { readonly source: string; readonly by: Hand; readonly args: readonly Json[] }

export type FakeIsolate = Isolate & {
  teach(source: string, runs: Taught): void
  ran(): readonly IsolateRun[]
}

const wordsOf = (error: unknown): string => (error instanceof Error ? error.message : String(error))

export const fakeIsolate = (): FakeIsolate => {
  const taught = new Map<string, Taught>()
  const ran: IsolateRun[] = []
  return {
    teach: (source, runs) => taught.set(source, runs),
    ran: () => [...ran],
    run: async (source, tend, args, limitMs): Promise<Isolated> => {
      const runs = taught.get(source)
      if (runs === undefined) return { kind: "refused", refusal: refusal("invalid", "the isolate does not read this source") }
      ran.push({ source, by: tend.caller.who, args })
      const stop = new AbortController()
      const late = sleep(tend.world.clock, limitMs, stop.signal).then(
        (): Isolated => ({ kind: "refused", refusal: refusal("unreachable", `the source did not answer within ${limitMs / 1000} s`) }),
        () => null,
      )
      const running = runs(tend, args).then(
        (value): Isolated => ({ kind: "answered", value }),
        (error: unknown): Isolated => ({ kind: "refused", refusal: refusal("unreachable", `the source failed: ${wordsOf(error)}`) }),
      )
      try {
        return (await Promise.race([running, late])) ?? (await running)
      } finally {
        stop.abort()
      }
    },
  }
}
