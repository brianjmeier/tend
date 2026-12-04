import { actsFor, askedOn, decodeWith, defineToolkit, doneAll, flag, getTendy, list, refused, struct, succeeded, text, union, whole, type AskedFar, type Answer, type Json, type RosterEntry, type Tend, type TendyId } from "tend"

import { distanceOf } from "./focus"

export const ABOUT_AT_MOST = 120
export const WORDS_AT_MOST = 2000
export const PATHS_AT_MOST = 50
export const PATH_AT_MOST = 200
export const KEPT_AT_MOST = 100
export const IN_FULL = 12
export const LISTED_AT_MOST = 40
export const CHANGED_AT_MOST = 300

const SHOWN_EVERY_MS = 60_000

export type Memory = { readonly id: string; readonly garden: string; readonly by: string; readonly keeper: string; readonly about: string; readonly words: string; readonly paths: readonly string[]; readonly at: number }

const memory = struct<Memory>({ id: text, garden: text, by: text, keeper: text, about: text, words: text, paths: list(text), at: whole })

const kept = struct<{ readonly memories: readonly Memory[] }>({ memories: list(memory) })

const GARDEN = "garden "

const keyOf = (garden: string): string => `${GARDEN}${garden}`

const memoriesIn = (raw: Json | null): readonly Memory[] => {
  const read = decodeWith(kept, raw)
  return read.kind === "decoded" ? read.value.memories : []
}

const memoriesJson = (memories: readonly Memory[]): Json => ({ memories: memories.map((one) => ({ ...one, paths: [...one.paths] })) })

const newestKept = (memories: readonly Memory[]): readonly Memory[] => [...memories].sort((one, other) => one.at - other.at).slice(-KEPT_AT_MOST)

// A garden that ended keeps its memories under its own id; a mark says which garden it rose into, and a read follows the marks to the nearest garden still on the roster. Nothing moves when a Tendy ends, so ends that run together lose nothing, and a mark written on one machine is read with the memories of every other.
const ROSE = "rose "

export type Rose = { readonly garden: string; readonly into: string }

const rose = struct<Rose>({ garden: text, into: text })

const into = struct<{ readonly into: string }>({ into: text })

const roseHere = async (tend: Tend): Promise<readonly Rose[]> => {
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(ROSE))
  return (
    await Promise.all(
      keys.map(async (key): Promise<Rose[]> => {
        const read = decodeWith(into, await tend.store.get(key))
        return read.kind === "decoded" ? [{ garden: key.slice(ROSE.length), into: read.value.into }] : []
      }),
    )
  ).flat()
}

const allHere = async (tend: Tend): Promise<readonly Memory[]> => {
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(GARDEN))
  return (await Promise.all(keys.map(async (key) => memoriesIn(await tend.store.get(key))))).flat()
}

const lengthOf = (said: string): number => [...said].length

const oneLine = (said: string): boolean => !/[\r\n]/.test(said)

const KEPT_BY_A_TENDY = "a memory is kept by a Tendy, in its own garden: the person, a supervisor and a toolkit's own hand keep none"

const keepRefusal = (about: string, said: string, paths: readonly string[]): string | null => {
  if (about.trim() === "" || !oneLine(about) || lengthOf(about) > ABOUT_AT_MOST) return `about is what the memory is about, 1 to ${ABOUT_AT_MOST} characters on one line, read wherever the memory is too far to read whole`
  if (lengthOf(said) > WORDS_AT_MOST) return `words are at most ${WORDS_AT_MOST} characters, and these have ${lengthOf(said)}: keep what the next reader needs`
  if (paths.length > PATHS_AT_MOST) return `a memory names at most ${PATHS_AT_MOST} paths, and this one names ${paths.length}: name the folders instead`
  const wrong = paths.find((path) => path.trim() === "" || !oneLine(path) || lengthOf(path) > PATH_AT_MOST || path.startsWith("/"))
  return wrong === undefined ? null : `each path is a path in the repository, relative to its root, 1 to ${PATH_AT_MOST} characters on one line, and ${JSON.stringify(wrong)} is not one`
}

const keep = async (tend: Tend, about: string, said: string, paths: readonly string[]): Promise<Answer> => {
  const caller = tend.caller
  if (caller.kind !== "tendy") return refused("denied", KEPT_BY_A_TENDY)
  const wrong = keepRefusal(about, said, paths)
  if (wrong !== null) return refused("invalid", `${wrong}: nothing was kept`)
  const garden = caller.who.tendy
  const one: Memory = { id: tend.world.ids.mint(), garden, by: garden, keeper: getTendy(tend.roster(), garden)?.name ?? garden, about: about.trim(), words: said, paths: [...new Set(paths.map((path) => path.trim()))], at: tend.world.clock.now() }
  const fell = { count: 0 }
  const written = await tend.store.update(keyOf(garden), (raw) => {
    const was = memoriesIn(raw)
    const now = newestKept([...was, one])
    fell.count = was.length + 1 - now.length
    return memoriesJson(now)
  })
  if (written.kind !== "written") return refused("gone", "this call ended before the memory was kept: nothing was kept")
  return doneAll({ kept: one.id, fell: fell.count })
}

const forget = async (tend: Tend, id: string): Promise<Answer> => {
  const caller = tend.caller
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(GARDEN))
  const found = (await Promise.all(keys.map(async (key) => ({ key, one: memoriesIn(await tend.store.get(key)).find((memory) => memory.id === id) ?? null })))).find((at) => at.one !== null)
  if (found === undefined || found.one === null) return refused({ kind: "unknown", closest: [] }, `no memory ${id} is kept on ${tend.machine}, where this call ran: a Tendy's memories are kept where its own calls run, and nothing was forgotten`)
  const may = caller.kind === "person" || (caller.kind === "tendy" && caller.who.tendy === found.one.by)
  if (!may) return refused("denied", "a memory is forgotten by the Tendy that kept it, or by the person: nothing was forgotten")
  const written = await tend.store.update(found.key, (raw) => {
    const left = memoriesIn(raw).filter((memory) => memory.id !== id)
    return left.length === 0 ? null : memoriesJson(left)
  })
  return written.kind === "written" ? doneAll({ forgotten: id }) : refused("gone", "this call ended before the memory was forgotten")
}

const READ_HERE = "memory.readHere"

const READ_HERE_BY_TEND = `${READ_HERE} is run by memory.recall and memory.snapshot, in Tend's hand, on each machine that keeps memories: call those`

export type Work =
  | { readonly kind: "worktree"; readonly remote: string; readonly branch: string; readonly paths: readonly string[]; readonly cut: boolean }
  | { readonly kind: "none" }
  | { readonly kind: "unread"; readonly why: string }

type Working = { readonly tendy: string; readonly work: Work }

const work = union<Work>({ worktree: { remote: text, branch: text, paths: list(text), cut: flag }, none: {}, unread: { why: text } })

type ReadThere = { readonly memories: readonly Memory[]; readonly rose: readonly Rose[]; readonly working: readonly Working[] }

const readThere = struct<ReadThere>({ memories: list(memory), rose: list(rose), working: list(struct<Working>({ tendy: text, work })) })

const PASSED = ["PATH", "HOME"]

const lines = (bytes: Uint8Array): readonly string[] =>
  new TextDecoder()
    .decode(bytes)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")

const git = async (tend: Tend, folder: string, args: readonly string[]): Promise<{ readonly kind: "said"; readonly lines: readonly string[] } | { readonly kind: "failed"; readonly why: string }> => {
  const env = PASSED.flatMap((name) => {
    const value = tend.world.env.var(name)
    return value === null ? [] : [[name, value] as const]
  })
  const output = await tend.world.processes.run({ program: "git", args: ["-C", folder, ...args], cwd: folder, env, stdin: new Uint8Array() }, tend.signal)
  if (succeeded(output)) return { kind: "said", lines: lines(output.stdout) }
  return { kind: "failed", why: `git ${args[0]} in ${folder} failed: ${lines(output.stderr).join(" ") || "it said nothing"}` }
}

// What a Tendy works on is read from its worktree at the time of the read, never written by an agent: the branch, where it pushes, and the paths it changed since it left the default branch, uncommitted changes and files git does not track yet included.
const workOf = async (tend: Tend, entry: RosterEntry): Promise<Work> => {
  if (entry.worktree === null) return { kind: "none" }
  const [branch, remote, changed, untracked] = await Promise.all([
    git(tend, entry.worktree, ["rev-parse", "--abbrev-ref", "HEAD"]),
    git(tend, entry.worktree, ["remote", "get-url", "origin"]),
    git(tend, entry.worktree, ["diff", "--name-only", "--merge-base", "origin/HEAD"]),
    git(tend, entry.worktree, ["ls-files", "--others", "--exclude-standard"]),
  ])
  const failed = [branch, remote, changed, untracked].find((one) => one.kind === "failed")
  if (failed?.kind === "failed") return { kind: "unread", why: failed.why }
  if (branch.kind !== "said" || remote.kind !== "said" || changed.kind !== "said" || untracked.kind !== "said") return { kind: "unread", why: "git said nothing" }
  const paths = [...new Set([...changed.lines, ...untracked.lines])]
  return { kind: "worktree", remote: remote.lines[0] ?? "", branch: branch.lines[0] ?? "", paths: paths.slice(0, CHANGED_AT_MOST), cut: paths.length > CHANGED_AT_MOST }
}

const hostedHere = (tend: Tend, ids: readonly string[]): readonly RosterEntry[] => tend.roster().entries.filter((entry) => ids.includes(entry.id) && entry.machine === tend.machine)

const workingHere = (tend: Tend, ids: readonly string[]): Promise<readonly Working[]> => Promise.all(hostedHere(tend, ids).map(async (entry) => ({ tendy: entry.id, work: await workOf(tend, entry) })))

const workJson = (one: Work): Json => (one.kind === "worktree" ? { ...one, paths: [...one.paths] } : { ...one })

const PARTS = ["memories", "snapshot"] as const

type Part = (typeof PARTS)[number]

const readHere = async (tend: Tend, part: Part, tendies: readonly string[]): Promise<Answer> => {
  if (tend.caller.kind !== "toolkit") return refused("denied", READ_HERE_BY_TEND)
  const memories = part === "memories" ? await allHere(tend) : []
  const risen = part === "memories" ? await roseHere(tend) : []
  const working = part === "snapshot" ? await workingHere(tend, tendies) : []
  return doneAll({ memories: (memoriesJson(memories) as { readonly memories: Json }).memories, rose: risen.map((one): Json => ({ ...one })), working: working.map((one): Json => ({ tendy: one.tendy, work: workJson(one.work) })) })
}

type Unread = { readonly machine: string; readonly why: string }

type Gathered = { readonly memories: readonly Memory[]; readonly rising: Rising; readonly working: readonly Working[]; readonly unread: readonly Unread[] }

// A machine keeps the memories of its Tendies after the last of them ends and leaves the roster, so each machine remembers every machine it saw on the roster, and asks it for memories until it answers that it keeps none.
const MACHINES = "machines"

const machineList = struct<{ readonly machines: readonly string[] }>({ machines: list(text) })

const rosterMachines = (tend: Tend): readonly string[] => [...new Set(tend.roster().entries.map((entry) => String(entry.machine)))]

const rememberedMachines = async (tend: Tend): Promise<readonly string[]> => {
  const read = decodeWith(machineList, await tend.store.get(MACHINES))
  const was = read.kind === "decoded" ? read.value.machines : []
  const seen = rosterMachines(tend).filter((machine) => machine !== tend.machine)
  const isNew = seen.some((machine) => !was.includes(machine))
  if (isNew) await tend.store.update(MACHINES, (raw) => {
    const now = decodeWith(machineList, raw)
    return { machines: [...new Set([...(now.kind === "decoded" ? now.value.machines : []), ...seen])].sort() }
  })
  return [...new Set([...was, ...seen])]
}

const forgetMachines = async (tend: Tend, gone: readonly string[]): Promise<void> => {
  if (gone.length > 0) await tend.store.update(MACHINES, (raw) => {
    const now = decodeWith(machineList, raw)
    return { machines: (now.kind === "decoded" ? now.value.machines : []).filter((machine) => !gone.includes(machine)) }
  })
}

const whatOf = (part: Part): string => (part === "memories" ? "memories" : "what its Tendies work on")

export type Rising = ReadonlyMap<string, string>

const gathered = async (tend: Tend, part: Part): Promise<Gathered> => {
  const away = part === "memories" ? await rememberedMachines(tend) : rosterMachines(tend).filter((machine) => machine !== tend.machine)
  const idsOn = (machine: string): readonly string[] => tend.roster().entries.filter((entry) => entry.machine === machine).map((entry) => entry.id)
  const [here, roseNear, workingNear, far] = await Promise.all([
    part === "memories" ? allHere(tend) : Promise.resolve([]),
    part === "memories" ? roseHere(tend) : Promise.resolve([]),
    part === "snapshot" ? workingHere(tend, tend.roster().entries.map((entry) => entry.id)) : Promise.resolve([]),
    Promise.all(away.map(async (machine) => ({ machine, asked: (await askedOn(tend, machine, READ_HERE, { part, tendies: [...idsOn(machine)] }, whatOf(part), readThere)) as AskedFar<ReadThere> }))),
  ])
  const onRoster = rosterMachines(tend)
  await forgetMachines(tend, part === "memories" ? far.filter((one) => one.asked.kind === "read" && one.asked.there.memories.length === 0 && one.asked.there.rose.length === 0 && !onRoster.includes(one.machine)).map((one) => one.machine) : [])
  return {
    memories: [...here, ...far.flatMap((one) => (one.asked.kind === "read" ? one.asked.there.memories : []))],
    rising: new Map([...roseNear, ...far.flatMap((one) => (one.asked.kind === "read" ? one.asked.there.rose : []))].map((one) => [one.garden, one.into])),
    working: [...workingNear, ...far.flatMap((one) => (one.asked.kind === "read" ? one.asked.there.working : []))],
    unread: far.flatMap((one) => (one.asked.kind === "unread" ? [{ machine: one.machine, why: one.asked.why }] : [])),
  }
}

const wordsOf = (about: string): readonly string[] =>
  about
    .toLowerCase()
    .split(/[^\p{L}\p{N}_./-]+/u)
    .filter((word) => word.length >= 2)

const sameOrUnder = (one: string, other: string): boolean => {
  const trimmed = (path: string): string => path.replace(/\/+$/, "")
  const [a, b] = [trimmed(one), trimmed(other)]
  return a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`)
}

export const touches = (one: Memory, paths: readonly string[]): boolean => paths.length === 0 || one.paths.some((path) => paths.some((other) => sameOrUnder(path, other)))

const isAbout = (one: Memory, about: readonly string[]): boolean => {
  const said = [one.about, one.words, ...one.paths].join("\n").toLowerCase()
  return about.every((word) => said.includes(word))
}

export const livingOf = (tend: Tend, rising: Rising, garden: string): TendyId | null => {
  const walk = (at: string, seen: ReadonlySet<string>): TendyId | null => {
    if (getTendy(tend.roster(), at as TendyId) !== null) return at as TendyId
    const next = rising.get(at)
    return next === undefined || seen.has(next) ? null : walk(next, new Set([...seen, next]))
  }
  return walk(garden, new Set([garden]))
}

export type Placed = Memory & { readonly living: TendyId; readonly distance: number }

export const inFocus = (tend: Tend, reader: TendyId, memories: readonly Memory[], rising: Rising): readonly Placed[] =>
  memories
    .flatMap((one): Placed[] => {
      const living = livingOf(tend, rising, one.garden)
      const distance = living === null ? null : distanceOf(tend.roster(), reader, living)
      return living === null || distance === null ? [] : [{ ...one, living, distance }]
    })
    .sort((one, other) => one.distance - other.distance || other.at - one.at)

export type Counted = { readonly garden: TendyId; readonly name: string; readonly distance: number; readonly count: number }

export const countedByGarden = (tend: Tend, placed: readonly Placed[]): readonly Counted[] =>
  [...new Set(placed.map((one) => one.living))]
    .map((garden): Counted => ({ garden, name: gardenName(tend, garden), distance: placed.find((one) => one.living === garden)?.distance ?? 0, count: placed.filter((one) => one.living === garden).length }))
    .sort((one, other) => one.distance - other.distance || one.name.localeCompare(other.name))

const gardenName = (tend: Tend, garden: string): string => getTendy(tend.roster(), garden as TendyId)?.name ?? garden

const whenOf = (at: number): string => new Date(at).toISOString().slice(0, 16).replace("T", " ")

const recall = async (tend: Tend, about: string, touching: readonly string[]): Promise<Answer> => {
  const read = await gathered(tend, "memories")
  const asked = wordsOf(about)
  const placed = inFocus(tend, actsFor(tend.caller), read.memories, read.rising).filter((one) => isAbout(one, asked) && touches(one, touching))
  return doneAll({
    inFull: placed.slice(0, IN_FULL).map((one): Json => ({ id: one.id, garden: gardenName(tend, one.living), distance: one.distance, by: one.keeper, at: whenOf(one.at), about: one.about, words: one.words, paths: [...one.paths] })),
    listed: placed.slice(IN_FULL, IN_FULL + LISTED_AT_MOST).map((one): Json => ({ id: one.id, garden: gardenName(tend, one.living), distance: one.distance, at: whenOf(one.at), about: one.about })),
    beyond: Math.max(0, placed.length - IN_FULL - LISTED_AT_MOST),
    byGarden: countedByGarden(tend, placed).map((one): Json => ({ ...one })),
    unread: read.unread.map((one): Json => ({ ...one })),
  })
}

export type Seen = { readonly tendy: string; readonly name: string; readonly role: string; readonly garden: string; readonly distance: number; readonly machine: string; readonly state: string; readonly work: Work }

export const snapshotOf = (tend: Tend, reader: TendyId, working: readonly Working[]): readonly Seen[] =>
  tend
    .roster()
    .entries.filter((entry) => entry.helping === null)
    .flatMap((entry): Seen[] => {
      const distance = distanceOf(tend.roster(), reader, entry.id)
      const found = working.find((one) => one.tendy === entry.id)?.work ?? { kind: "unread", why: `${entry.machine} said nothing of ${entry.name}` }
      return distance === null ? [] : [{ tendy: entry.id, name: entry.name, role: entry.role, garden: entry.parent ?? entry.id, distance, machine: entry.machine, state: entry.state.kind, work: found }]
    })
    .sort((one, other) => one.distance - other.distance || one.name.localeCompare(other.name))

const snapshot = async (tend: Tend): Promise<Answer> => {
  const read = await gathered(tend, "snapshot")
  return doneAll({
    tendies: snapshotOf(tend, actsFor(tend.caller), read.working).map((one): Json => ({ ...one, garden: gardenName(tend, one.garden), work: workJson(one.work) })),
    unread: read.unread.map((one): Json => ({ ...one })),
  })
}

const ringWords = (distance: number): string => {
  if (distance === 0) return "Here"
  return distance === 1 ? "One step away" : `${distance} steps away`
}

const near = async (tend: Tend): Promise<Json> => {
  const read = await gathered(tend, "memories")
  const placed = inFocus(tend, tend.caller.garden, read.memories, read.rising).slice(0, LISTED_AT_MOST)
  const rings = [...new Set(placed.map((one) => ringWords(one.distance)))]
  return {
    from: "memory",
    groups: rings.map((name) => ({ name, waits: false })),
    items: placed.map((one) => ({ id: one.id, title: one.about, end: `${gardenName(tend, one.living)} · ${whenOf(one.at)}`, word: null, tone: "plain", group: ringWords(one.distance), tags: [], progress: null })),
  }
}

const aboveOf = (tend: Tend, tendy: TendyId): TendyId | null => tend.archived().find((one) => one.id === tendy)?.parent ?? getTendy(tend.roster(), tendy)?.parent ?? null

// What a garden knew outlives it: when its Tendy ends, a mark says which garden it stood in, and its memories are read as that garden's from then on.
const rise = async (tend: Tend, tendy: TendyId): Promise<void> => {
  const above = aboveOf(tend, tendy)
  if (above !== null) await tend.store.put(`${ROSE}${tendy}`, { into: above })
}

export default defineToolkit({
  id: "memory",
  name: "Memory",
  settings: [],
  secrets: [],
  tools: {
    keep: {
      says: `Keeps a memory in your own garden, for whoever works near it later: a decision and its why, a lesson, a trap, what was tried. about is one line of at most ${ABOUT_AT_MOST} characters; words at most ${WORDS_AT_MOST}; paths the repository paths it is about (at most ${PATHS_AT_MOST}), or []. Those nearest your garden read it first. When you end, your garden's memories rise into the garden you stand in. A garden keeps its newest ${KEPT_AT_MOST}. Keep what is not in the code or its history; what is, the next reader finds there.`,
      input: { about: "string", words: "string", paths: { type: "array", items: "string" } },
      onlyReads: false,
      call: async (tend, input) => keep(tend, input.about, input.words, input.paths),
    },
    recall: {
      says: `Before you start on something, read what was kept about it: a decision, a trap, what was tried. Reads the memories kept in every garden, nearest yours first: your own garden, then the garden you stand in and your own Tendies' gardens, then those beside you, and so on; Home's reaches every garden. The nearest ${IN_FULL} come whole; the next ${LISTED_AT_MOST} as their about line, with their id; beyond counts the rest; byGarden counts every memory that matches by the garden it is read as, nearest first. about narrows to the memories that say every word of it ("" for all); touching narrows to those about any of these paths or the folders around them ([] for all). A machine that did not answer is listed as unread.`,
      input: { about: "string", touching: { type: "array", items: "string" } },
      onlyReads: true,
      call: async (tend, input) => recall(tend, input.about, input.touching),
    },
    snapshot: {
      says: "Who works on what now, nearest your garden first: each Tendy's role, the garden it stands in, its state, and, read from its worktree now, where its worktree pushes, its branch and the paths it changed since the default branch. Nobody writes it, so it is never stale.",
      input: {},
      onlyReads: true,
      call: async (tend) => snapshot(tend),
    },
    forget: {
      says: "Forgets a memory you kept, by the id memory.keep or memory.recall answered. The person forgets any.",
      input: { id: "string" },
      onlyReads: false,
      call: async (tend, input) => forget(tend, input.id),
    },
    readHere: {
      says: "Answers, on the machine it runs on, the memories it keeps or what the Tendies named that it hosts work on. memory.recall and memory.snapshot run it in Tend's hand; a Tendy calls those instead, and is refused this.",
      input: { part: { type: "string", enum: [...PARTS] }, tendies: { type: "array", items: "string" } },
      onlyReads: true,
      call: async (tend, input) => readHere(tend, input.part as Part, input.tendies),
    },
  },
  listens: [],
  publishes: { near: { shape: "list", every: SHOWN_EVERY_MS, params: [], read: near } },
  base: true,
  supervises: null,
  parts: {},
  skills: [],
  components: {
    near: [{ id: "memory", title: "Memory, nearest first", area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "bound-list", source: { name: "memory.near", params: {} } }],
  },
  ended: async (tend, { tendy }) => rise(tend, tendy),
})
