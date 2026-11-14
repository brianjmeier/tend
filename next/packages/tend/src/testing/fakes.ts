import { closest, type Answer, type CheckId, type Hand, type Json, type Refusal, type SessionId } from "../../../protocol/src/index"
import { refusal, refused } from "../answers"
import type { CallName } from "../ids"
import {
  findSession,
  getSession,
  ambiguousSession,
  type Admission,
  type Admit,
  type Call,
  type Caller,
  type Checker,
  type GatedCall,
  type Judge,
  type Judgment,
  type McpTools,
  type Repeat,
  type Roster,
  type RosterEntry,
  type Said,
  type SessionLookup,
  type SessionRef,
  type Telling,
  type Told,
  type ToolListing,
  type Verb,
  type Verbs,
  type Verdict,
  type Words,
} from "../ports"
import type { Monitored } from "../work"

export const handKey = (hand: Hand): string => {
  if (hand.kind === "session") return `session:${hand.session}`
  if (hand.kind === "tendy") return `tendy:${hand.tendy}`
  if (hand.kind === "machine") return `machine:${hand.machine}`
  return hand.kind
}

export const sameHand = (a: Hand, b: Hand): boolean => handKey(a) === handKey(b)

export type FakeRoster = {
  put(entry: RosterEntry): void
  remove(id: SessionId): void
  roster(): Roster
  ended(): Roster
  watch(seen: (roster: Roster) => void, signal: AbortSignal): void
  live(session: SessionId): Refusal | null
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
    live: (session) => {
      if (getSession(now, session) !== null) return null
      if (getSession(gone, session) !== null) return refusal("gone", `${session} has ended`)
      return refusal({ kind: "unknown", closest: closest(session, now.entries.map((entry) => entry.id)) }, `no session ${session} is on the roster`)
    },
  }
}

export type FakeLookup = SessionLookup & { asked(): readonly SessionRef[] }

export const fakeLookup = (roster: FakeRoster): FakeLookup => {
  const asked: SessionRef[] = []
  return {
    find: (ref) => {
      asked.push(ref)
      return findSession(roster.roster(), ref)
    },
    get: (id) => getSession(roster.roster(), id),
    ended: (ref) => {
      asked.push(ref)
      return findSession(roster.roster(), ref) === null && findSession(roster.ended(), ref) !== null
    },
    ambiguous: (ref) => ambiguousSession(roster.roster(), ref),
    now: () => roster.roster(),
    watch: (seen, signal) => roster.watch(seen, signal),
    asked: () => [...asked],
  }
}

export type FakeWords = Words & {
  say(session: SessionId, said: Said): void
  brief(session: SessionId, brief: string): void
}

export const fakeWords = (roster: FakeRoster): FakeWords => {
  const told = new Map<SessionId, Told>()
  const of = (session: SessionId): Told => told.get(session) ?? { brief: null, said: [] }
  return {
    say: (session, said) => {
      const now = of(session)
      told.set(session, { brief: now.brief, said: [...now.said, said] })
    },
    brief: (session, brief) => told.set(session, { brief, said: of(session).said }),
    told: async (session): Promise<Telling> => {
      const refused = roster.live(session)
      return refused === null ? { kind: "told", told: of(session) } : { kind: "refused", refusal: refused }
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

type Answerer<T> = {
  answer(call: GatedCall): Promise<T>
  settle(check: CheckId, answer: T): boolean
  asked(): readonly GatedCall[]
}

const answerer = <T>(answering: Answering<T>): Answerer<T> => {
  const asked: GatedCall[] = []
  const held = new Map<CheckId, (answer: T) => void>()
  return {
    answer: (call) => {
      asked.push(call)
      if (answering.kind === "every") return Promise.resolve(answering.answer)
      if (answering.kind === "never") return new Promise<T>(() => {})
      return new Promise<T>((resolve) => held.set(call.check, resolve))
    },
    settle: (check, answer) => {
      const waiting = held.get(check)
      if (waiting === undefined) return false
      held.delete(check)
      waiting(answer)
      return true
    },
    asked: () => [...asked],
  }
}

export type FakeJudge = Judge & {
  answer(check: CheckId, judgment: Judgment): boolean
  asked(): readonly GatedCall[]
}

const judgeOf = (answering: Answering<Judgment>, late: Verdict | null): FakeJudge => {
  const verdicts = answerer(answering)
  return {
    judge: (call) => verdicts.answer(call),
    late: async (check) => (late !== null && verdicts.asked().some((call) => call.check === check) ? late : null),
    answer: (check, judgment) => verdicts.settle(check, judgment),
    asked: () => verdicts.asked(),
  }
}

export const fakeJudge = {
  answering: (judgment: Judgment): FakeJudge => judgeOf({ kind: "every", answer: judgment }, null),
  silent: (): FakeJudge => judgeOf({ kind: "never" }, null),
  held: (): FakeJudge => judgeOf({ kind: "held" }, null),
  late: (verdict: Verdict): FakeJudge => judgeOf({ kind: "never" }, verdict),
}

export type FakeChecker = Checker & {
  answer(check: CheckId, verdict: Verdict): boolean
  asked(): readonly GatedCall[]
}

const checkerOf = (answering: Answering<Verdict>): FakeChecker => {
  const verdicts = answerer(answering)
  return {
    check: (call) => verdicts.answer(call),
    answer: (check, verdict) => verdicts.settle(check, verdict),
    asked: () => verdicts.asked(),
  }
}

export const fakeChecker = {
  answering: (verdict: Verdict): FakeChecker => checkerOf({ kind: "every", answer: verdict }),
  silent: (): FakeChecker => checkerOf({ kind: "never" }),
  held: (): FakeChecker => checkerOf({ kind: "held" }),
}

export type McpCall = { readonly caller: SessionId; readonly call: CallName; readonly input: Json }

export type FakeMcpTools = McpTools & {
  answer(call: CallName, answer: Answer): void
  listed(): readonly SessionId[]
  called(): readonly McpCall[]
  repeated(): readonly Repeat[]
}

export const fakeMcpTools = (tools: ToolListing): FakeMcpTools => {
  const answers = new Map<CallName, Answer>()
  const listed: SessionId[] = []
  const called: McpCall[] = []
  const repeated: Repeat[] = []
  const call = async (caller: SessionId, name: CallName, input: Json): Promise<Answer> => {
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
  lists(who: Hand, monitors: readonly Monitored[]): void
}

export const fakeVerbs = {
  answering: (answer: Answer): FakeVerbs => {
    const asked: { readonly caller: Caller; readonly verb: Verb }[] = []
    const monitors = new Map<string, readonly Monitored[]>()
    return {
      act: async (caller, verb) => {
        asked.push({ caller, verb })
        return answer
      },
      monitors: (caller) => monitors.get(handKey(caller.who)) ?? [],
      asked: () => [...asked],
      lists: (who, listed) => monitors.set(handKey(who), listed),
    }
  },
}
