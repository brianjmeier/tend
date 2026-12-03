import { decodeWith, list, nullable, placeWordsOf, refused, sleep, struct, text, thrownWords, versionOfBuild, whole, type Answer, type Json, type Tend } from "tend"

import { foldedOn } from "./fold"
import { here, kept, type Filing, type Kept } from "./record"
import { REPORTED, REPORTS_FROM, UNREAD } from "./words"

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export const FAR_READ_MS = 20_000

type Unread = { readonly since: string; readonly why: string }

type Seen = { readonly newest: number; readonly rows: readonly Kept[]; readonly unread: Unread | null }

const seen = struct<Seen>({ newest: whole, rows: list(kept), unread: nullable(struct<Unread>({ since: text, why: text })) })

const NOTHING_SEEN: Seen = { newest: 0, rows: [], unread: null }

const seenKey = (machine: string): string => `seen:${machine}`

const seenOf = (stored: Json | null): Seen => {
  if (stored === null) return NOTHING_SEEN
  const read = decodeWith(seen, stored)
  if (read.kind === "refused") throw new Error(`what Upkeep last read is unreadable: ${read.why}`)
  return read.value
}

const merged = (before: readonly Kept[], changed: readonly Kept[]): readonly Kept[] => [...before.filter((one) => !changed.some((other) => other.number === one.number)), ...changed].sort((one, other) => one.number - other.number)

const unreadSince = (before: Seen, why: string, at: string): Seen => ({ ...before, unread: { since: before.unread?.since ?? at, why } })

const answered = (before: Seen, answer: Answer, at: string): Seen => {
  if (answer.kind === "refused") return unreadSince(before, answer.refusal.why, at)
  if (answer.kind === "queued") return unreadSince(before, `it waits on ${answer.condition.waitsFor}`, at)
  const read = decodeWith(here, answer.done["here"] ?? null)
  if (read.kind === "refused") return unreadSince(before, `it answered in a shape this Upkeep does not read, ${read.why}: update Upkeep there or here`, at)
  return { newest: read.value.newest, rows: merged(before.rows, read.value.rows), unread: null }
}

type Machine = { readonly machine: string; readonly seen: Seen }

const LATE_WORDS = `it did not answer within ${FAR_READ_MS / 1000} s`

const answerFrom = async (tend: Tend, machine: string, newest: number): Promise<Answer> => {
  const over = new AbortController()
  const late = sleep(tend.world.clock, FAR_READ_MS, AbortSignal.any([tend.signal, over.signal])).then(
    (): Answer => refused("unreachable", LATE_WORDS),
    () => new Promise<Answer>(() => {}),
  )
  const asked = tend.onMachine(machine, "upkeep.here", { since: newest }).then(
    (answer) => answer,
    (error: unknown): Answer => refused("unreachable", `it did not answer: ${thrownWords(error)}`),
  )
  try {
    return await Promise.race([asked, late])
  } finally {
    over.abort()
  }
}

const machinesRead = (tend: Tend): readonly string[] => {
  const entries = tend.roster().entries
  const home = entries.find((entry) => entry.parent === null)
  if (home === undefined || home.machine !== tend.machine) return [tend.machine]
  return [...new Set(entries.map((entry): string => entry.machine))].sort()
}

const readOn = async (tend: Tend, machine: string, at: string): Promise<Machine> => {
  const before = seenOf(await tend.store.get(seenKey(machine)))
  const answer = await answerFrom(tend, machine, before.newest)
  const after = answered(before, answer, at)
  await tend.store.put(seenKey(machine), after as unknown as Json)
  return { machine, seen: after }
}

type Trouble = { readonly fold: string; readonly title: string; readonly firstAt: string; readonly lastAt: string; readonly count: number; readonly machines: readonly string[]; readonly latest: Filing | null }

const later = (one: Filing | null, other: Filing | null): Filing | null => {
  if (one === null) return other
  if (other === null) return one
  return other.at > one.at ? other : one
}

const joined = (trouble: Trouble, machine: string, one: Kept): Trouble => ({
  fold: trouble.fold,
  title: one.firstAt < trouble.firstAt ? one.title : trouble.title,
  firstAt: one.firstAt < trouble.firstAt ? one.firstAt : trouble.firstAt,
  lastAt: one.lastAt > trouble.lastAt ? one.lastAt : trouble.lastAt,
  count: trouble.count + one.count,
  machines: [...new Set([...trouble.machines, machine])].sort(),
  latest: later(trouble.latest, one.filings.at(-1) ?? null),
})

const firstOf = (machine: string, one: Kept): Trouble => ({ fold: one.fold, title: one.title, firstAt: one.firstAt, lastAt: one.lastAt, count: one.count, machines: [machine], latest: one.filings.at(-1) ?? null })

const troublesIn = (machines: readonly Machine[]): readonly Trouble[] => {
  const byFold = new Map<string, Trouble>()
  machines.forEach(({ machine, seen: read }) =>
    read.rows.forEach((one) => {
      const before = byFold.get(one.fold)
      byFold.set(one.fold, before === undefined ? firstOf(machine, one) : joined(before, machine, one))
    }),
  )
  return [...byFold.values()].sort((one, other) => other.lastAt.localeCompare(one.lastAt))
}

const timesWords = (count: number): string => {
  if (count === 1) return "once"
  if (count === 2) return "twice"
  return `${count} times`
}

const unitWords = (count: number, one: string, many: string): string => (count === 1 ? one : `${count} ${many}`)

export const agoWords = (ms: number): string => {
  if (ms < MINUTE) return "just now"
  if (ms < HOUR) return `${unitWords(Math.floor(ms / MINUTE), "a minute", "minutes")} ago`
  if (ms < DAY) return `${unitWords(Math.floor(ms / HOUR), "an hour", "hours")} ago`
  return `${unitWords(Math.floor(ms / DAY), "a day", "days")} ago`
}

const listWords = (names: readonly string[]): string => (names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`)

const runsWords = (filing: Filing): readonly string[] => {
  const runs = filing.facts.runsOn
  if (runs === null) return []
  return [runs.model === null ? `runs ${runs.program}` : `runs ${runs.program} with ${runs.model}`]
}

const afterWords = (filing: Filing): readonly string[] => {
  const call = foldedOn(filing, filing.facts.calls)
  return call === null ? [] : [`after ${call.call} was ${call.outcome}`]
}

const buildWords = (trouble: Trouble, facts: Filing["facts"]): string => {
  const running = `running Tend ${versionOfBuild(facts.build)}`
  return trouble.machines.length === 1 ? running : `on ${placeWordsOf(facts.machine)}, ${running}`
}

const tagsOf = (trouble: Trouble): readonly string[] => {
  const filing = trouble.latest
  if (filing === null) return []
  const facts = filing.facts
  return [`filed last by ${facts.name} in ${facts.gardenName}'s garden`, buildWords(trouble, facts), ...runsWords(filing), ...afterWords(filing)]
}

const rowOf = (trouble: Trouble, now: number): Json => ({
  id: trouble.fold,
  reference: null,
  title: trouble.title,
  end: `${timesWords(trouble.count)} on ${listWords(trouble.machines.map(placeWordsOf))}, last ${agoWords(now - Date.parse(trouble.lastAt))}`,
  word: null,
  tone: "plain",
  press: null,
  also: null,
  address: null,
  opens: null,
  asks: null,
  group: REPORTED,
  tags: tagsOf(trouble).map((word) => ({ word, tone: "plain" })),
  progress: null,
})

const unreadRow = (machine: string, unread: Unread, now: number): Json => ({
  id: `unread:${machine}`,
  reference: null,
  title: `${placeWordsOf(machine)} could not be read`,
  end: `since ${agoWords(now - Date.parse(unread.since))}: ${unread.why}`,
  word: null,
  tone: "warn",
  press: null,
  also: null,
  address: null,
  opens: null,
  asks: null,
  group: UNREAD,
  tags: [],
  progress: null,
})

const unreadRows = (machines: readonly Machine[], now: number): readonly Json[] => machines.flatMap(({ machine, seen: read }) => (read.unread === null ? [] : [unreadRow(machine, read.unread, now)]))

export const reportsOf = async (tend: Tend): Promise<Json> => {
  const now = tend.world.clock.now()
  const at = new Date(now).toISOString()
  const machines = await Promise.all(machinesRead(tend).map((machine) => readOn(tend, machine, at)))
  const unread = unreadRows(machines, now)
  const groups = unread.length === 0 ? [REPORTED] : [REPORTED, UNREAD]
  return { from: REPORTS_FROM, groups: groups.map((name) => ({ name, waits: false })), items: [...troublesIn(machines).map((trouble) => rowOf(trouble, now)), ...unread] }
}
