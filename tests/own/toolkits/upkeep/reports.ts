import { decodeWith, list, nullable, parseCommitId, placeWordsOf, refused, sleep, struct, text, thrownWords, whole, type Answer, type Decoder, type Json, type Store, type Tend } from "tend"

import { lastRead } from "./backlog"
import { keptAll, type Kept } from "./facts"
import { waitsOn } from "./moves"
import { NO_WORK } from "./work"
import { crossing, crossingBefore, crossingUnbuilt, here, type After, type Crossing, type CrossingBefore, type Latest } from "./record"
import { pathTitle, titleOf } from "./shown"
import { writtenOf, type Read } from "./written"
import { newestKept } from "./shelf"
import { droppedRowWords, NO_TICKET, REPORTED, REPORTS_FROM, ticketRowWords, UNREAD } from "./words"

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export const FAR_READ_MS = 20_000

type Unread = { readonly since: string; readonly why: string }

type SeenOf<Row> = { readonly life: string | null; readonly newest: number; readonly rows: readonly Row[]; readonly unread: Unread | null }

type Seen = SeenOf<Crossing>

const seenWith = <Row>(row: Decoder<Row>): Decoder<SeenOf<Row>> => struct<SeenOf<Row>>({ life: nullable(text), newest: whole, rows: list(row), unread: nullable(struct<Unread>({ since: text, why: text })) })

const seen = seenWith(crossing)

const seenUnbuilt = seenWith(crossingUnbuilt)

const seenBefore = seenWith(crossingBefore)

const NOTHING_SEEN: Seen = { life: null, newest: 0, rows: [], unread: null }

const SEEN = "seen:"

const seenKey = (machine: string): string => `${SEEN}${machine}`

const readAgain = <Row extends CrossingBefore>(before: SeenOf<Row>, filled: (row: Row) => Crossing): Seen => ({ ...before, newest: 0, rows: before.rows.map(filled) })

const seenOf = (stored: Json | null): Seen => {
  if (stored === null) return NOTHING_SEEN
  const read = decodeWith(seen, stored)
  if (read.kind === "decoded") return read.value
  const unbuilt = decodeWith(seenUnbuilt, stored)
  if (unbuilt.kind === "decoded") return readAgain(unbuilt.value, (one) => ({ ...one, builtFrom: [] }))
  const before = decodeWith(seenBefore, stored)
  if (before.kind === "refused") throw new Error(`what Upkeep last read is unreadable: ${read.why}`)
  return readAgain(before.value, (one) => ({ ...one, reporters: [], builtFrom: [] }))
}

const merged = (before: readonly Crossing[], changed: readonly Crossing[]): readonly Crossing[] => newestKept([...before.filter((one) => !changed.some((other) => other.key === one.key)), ...changed])

const unreadSince = (before: Seen, why: string, at: string): Seen => ({ ...before, unread: { since: before.unread === null ? at : before.unread.since, why } })

const answered = (before: Seen, answer: Answer, at: string): Seen => {
  if (answer.kind === "refused") return unreadSince(before, answer.refusal.why, at)
  if (answer.kind === "queued") return unreadSince(before, `it waits on ${answer.condition.waitsFor}`, at)
  const read = decodeWith(here, answer.done["here"] ?? null)
  if (read.kind === "refused") return unreadSince(before, `it answered in a shape this Upkeep does not read, ${read.why}: update Upkeep there or here`, at)
  return { life: read.value.life, newest: read.value.newest, rows: merged(before.rows, read.value.rows), unread: null }
}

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

const machinesRead = async (tend: Tend): Promise<readonly string[]> => {
  const entries = tend.roster().entries
  const home = entries.find((entry) => entry.parent === null)
  if (home === undefined || home.machine !== tend.machine) return [tend.machine]
  const everRead = (await tend.store.keys()).filter((key) => key.startsWith(SEEN)).map((key) => key.slice(SEEN.length))
  return [...new Set([...entries.map((entry): string => entry.machine), ...everRead])].sort()
}

const askedFrom = async (tend: Tend, machine: string, before: Seen, at: string): Promise<Seen> => {
  const after = answered(before, await answerFrom(tend, machine, before.newest), at)
  if (after.life === before.life || before.newest === 0) return after
  return answered(NOTHING_SEEN, await answerFrom(tend, machine, 0), at)
}

const readOn = async (tend: Tend, machine: string, at: string): Promise<Machine> => {
  const before = seenOf(await tend.store.get(seenKey(machine)))
  const after = await askedFrom(tend, machine, before, at)
  await tend.store.put(seenKey(machine), after)
  return { machine, seen: after }
}

type Machine = { readonly machine: string; readonly seen: Seen }

export type Trouble = { readonly key: string; readonly title: string; readonly firstAt: string; readonly lastAt: string; readonly count: number; readonly machines: readonly string[]; readonly latest: Latest; readonly latestOn: string; readonly reporters: readonly string[]; readonly builtFrom: readonly string[] }

const joined = (trouble: Trouble, machine: string, one: Crossing): Trouble => {
  const newer = one.lastAt > trouble.lastAt
  return {
    key: trouble.key,
    title: one.firstAt < trouble.firstAt ? one.title : trouble.title,
    firstAt: one.firstAt < trouble.firstAt ? one.firstAt : trouble.firstAt,
    lastAt: newer ? one.lastAt : trouble.lastAt,
    count: trouble.count + one.count,
    machines: [...new Set([...trouble.machines, machine])].sort(),
    latest: newer ? one.latest : trouble.latest,
    latestOn: newer ? machine : trouble.latestOn,
    reporters: [...new Set([...trouble.reporters, ...one.reporters])],
    builtFrom: [...new Set([...trouble.builtFrom, ...commitsIn(one.builtFrom)])],
  }
}

const commitsIn = (named: readonly string[]): readonly string[] => named.flatMap((one) => (typeof parseCommitId(one) === "string" ? [one] : []))

const firstOf = (machine: string, one: Crossing): Trouble => ({ key: one.key, title: one.title, firstAt: one.firstAt, lastAt: one.lastAt, count: one.count, machines: [machine], latest: one.latest, latestOn: machine, reporters: one.reporters, builtFrom: commitsIn(one.builtFrom) })

const troublesIn = (machines: readonly Machine[]): readonly Trouble[] => {
  const byKey = new Map<string, Trouble>()
  machines.forEach(({ machine, seen: read }) =>
    read.rows.forEach((one) => {
      const before = byKey.get(one.key)
      byKey.set(one.key, before === undefined ? firstOf(machine, one) : joined(before, machine, one))
    }),
  )
  return [...byKey.values()].sort((one, other) => other.lastAt.localeCompare(one.lastAt))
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

const runsWords = (latest: Latest): readonly string[] => {
  const runs = latest.runs
  if (runs === null) return []
  return [runs.model === null ? `runs ${runs.program}` : `runs ${runs.program} with ${runs.model}`]
}

const endedWords = (after: After): string => (after.outcome === "failed" ? "failed" : "was refused")

const afterWords = (latest: Latest): readonly string[] => (latest.after === null ? [] : [`after ${latest.after.call} ${endedWords(latest.after)}`])

const buildWords = (trouble: Trouble): string => {
  const running = `running Tend ${trouble.latest.version}`
  return trouble.machines.length === 1 ? running : `on ${placeWordsOf(trouble.latestOn)}, ${running}`
}

const tagsOf = (trouble: Trouble): readonly string[] => [`filed last by ${trouble.latest.name} in ${trouble.latest.garden}`, buildWords(trouble), ...runsWords(trouble.latest), ...afterWords(trouble.latest)]

type OnMain = ReadonlyMap<string, { readonly title: string; readonly read: Read }>

type Worded = { readonly word: string; readonly tone: "plain" | "ok" }

const linkedWord = (path: string, main: OnMain): Worded => {
  const found = main.get(path)
  if (found === undefined) return { word: ticketRowWords(pathTitle(path), "open"), tone: "plain" }
  if (waitsOn(found.read, "not readable", NO_WORK) !== "closed") return { word: ticketRowWords(found.title, "open"), tone: "plain" }
  return { word: ticketRowWords(found.title, found.read.kind === "written" && found.read.written === "wontfix" ? "dropped" : "done"), tone: "ok" }
}

const ticketWord = (trouble: Trouble, kept: readonly Kept[], main: OnMain): Worded => {
  const fact = kept.find((one) => one.key === trouble.key)?.fact
  if (fact === undefined) return { word: NO_TICKET, tone: "plain" }
  return fact.kind === "ticket" ? linkedWord(fact.path, main) : { word: droppedRowWords(fact.why), tone: "plain" }
}

const rowOf = (trouble: Trouble, now: number, kept: readonly Kept[], main: OnMain): Json => ({
  id: trouble.key,
  reference: null,
  title: trouble.title,
  end: `${timesWords(trouble.count)} on ${listWords(trouble.machines.map(placeWordsOf))}, last ${agoWords(now - Date.parse(trouble.lastAt))}`,
  ...ticketWord(trouble, kept, main),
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
  const machines = await Promise.all((await machinesRead(tend)).map((machine) => readOn(tend, machine, at)))
  const unread = unreadRows(machines, now)
  const groups = unread.length === 0 ? [REPORTED] : [REPORTED, UNREAD]
  const kept = await keptAll(tend.store)
  const main = kept.some((one) => one.fact.kind === "ticket") ? await onMain(tend) : new Map()
  return { from: REPORTS_FROM, groups: groups.map((name) => ({ name, waits: false })), items: [...troublesIn(machines).map((trouble) => rowOf(trouble, now, kept, main)), ...unread] }
}

const onMain = async (tend: Tend): Promise<OnMain> => new Map((await lastRead(tend)).map((one) => [one.path, { title: titleOf(one), read: writtenOf(one.header.status) }]))

export const troublesKept = async (store: Store): Promise<readonly Trouble[]> => {
  const keys = (await store.keys()).filter((key) => key.startsWith(SEEN))
  return troublesIn(await Promise.all(keys.map(async (key): Promise<Machine> => ({ machine: key.slice(SEEN.length), seen: seenOf(await store.get(key)) }))))
}
