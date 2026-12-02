import { decodeWith, json, list, struct, text, whole, words, type Decoder, type Json, type Tend } from "tend"

import { client } from "../github/client"
import { callerOf, holderOf, linkOf, nameOf } from "./holder"
import { moveRules, namesOf, startedBy, thePerson, type Moved } from "./landing"
import { handOf } from "./progress"
import { fresh, type PrRef, type Refused } from "./reads"
import { decodeRecord, keyOf, readRecord, RECORD_PREFIX, refOfKey } from "./record"
import { named, wrote, type Wrote } from "./send"

export const TRAIN_PREFIX = "train:"

export const MOST_MEMBERS = 40

export const MOST_EDGES = 80

export const MOST_STEPS = 4

export const RELEASING = ["pr.merge", "pr.autoMerge", "pr.ready", "pr.liftGate", "pr.mergeRules", "pr.keepRules", "pr.ruleMet", "pr.trainUnedge", "pr.trainOff", "pr.dismiss", "pr.resolve"] as const

export const MOST_INPUT_CHARS = 2_000

export type Merges = { readonly kind: "waitsForPerson" }

export type Member = { readonly pull: PrRef; readonly by: string; readonly at: number; readonly merges: Merges }

export type Step = { readonly call: string; readonly input: Json }

export type EdgeKind = "after" | "stacked"

export type Edge = { readonly from: PrRef; readonly to: PrRef; readonly kind: EdgeKind; readonly steps: readonly Step[]; readonly by: string; readonly at: number }

export type Train = { readonly members: readonly Member[]; readonly edges: readonly Edge[] }

const EMPTY_TRAIN: Train = { members: [], edges: [] }

const prRef: Decoder<PrRef> = struct<PrRef>({ owner: text, repo: text, number: whole })

const train: Decoder<Train> = struct<Train>({
  members: list(struct<Member>({ pull: prRef, by: text, at: whole, merges: struct<Merges>({ kind: words(["waitsForPerson"]) }) })),
  edges: list(struct<Edge>({ from: prRef, to: prRef, kind: words<EdgeKind>(["after", "stacked"]), steps: list(struct<Step>({ call: text, input: json })), by: text, at: whole })),
})

export const trainGarden = (tend: Tend): string => {
  const me = callerOf(tend)
  const heads = me !== null && tend.roster().entries.some((entry) => entry.parent === me && entry.helping === null)
  return heads ? me : tend.caller.garden
}

const trainKey = (tend: Tend): string => `${TRAIN_PREFIX}${trainGarden(tend)}`

const denied = (why: string): Refused => ({ kind: "refused", refusing: "denied", why })

const refusedWith = (why: string): Refused => ({ kind: "refused", refusing: "invalid", why })

type Read = { readonly kind: "train"; readonly train: Train } | Refused

const unreadable = (key: string, why: string): Refused => refusedWith(`what pr keeps under ${key} does not read as this version's train (${why}), so it is left as it is`)

export const readTrain = async (tend: Tend): Promise<Read> => {
  const key = trainKey(tend)
  const kept = await tend.store.get(key)
  if (kept === null) return { kind: "train", train: EMPTY_TRAIN }
  const read = decodeWith(train, kept)
  return read.kind === "decoded" ? { kind: "train", train: read.value } : unreadable(key, read.why)
}

const changeTrainAt = async (tend: Tend, key: string, move: (now: Train) => Train | string): Promise<Refused | null> => {
  const outcome: { refused: Refused | null } = { refused: null }
  const written = await tend.store.update(key, (now) => {
    const read = now === null ? { kind: "decoded" as const, value: EMPTY_TRAIN } : decodeWith(train, now)
    if (read.kind === "refused") {
      outcome.refused = unreadable(key, read.why)
      return now
    }
    const moved = move(read.value)
    if (typeof moved === "string") {
      outcome.refused = refusedWith(moved)
      return now
    }
    return moved.members.length === 0 && moved.edges.length === 0 ? null : (moved as unknown as Json)
  })
  if (written.kind === "closed") return { kind: "refused", refusing: "unreachable", why: "the call ended before pr could keep the train; nothing was kept" }
  return outcome.refused
}

const changeTrain = (tend: Tend, move: (now: Train) => Train | string): Promise<Refused | null> => changeTrainAt(tend, trainKey(tend), move)

const same = (one: PrRef, other: PrRef): boolean => keyOf(one) === keyOf(other)

const sameRepository = (one: PrRef, other: PrRef): boolean => one.owner.toLowerCase() === other.owner.toLowerCase() && one.repo.toLowerCase() === other.repo.toLowerCase()

const isMember = (now: Train, ref: PrRef): boolean => now.members.some((one) => same(one.pull, ref))

const arrow = (edge: { readonly from: PrRef; readonly to: PrRef }): string => `${named(edge.from)}→${named(edge.to)}`

const MERGES_WORDS: { readonly [K in Merges["kind"]]: string } = { waitsForPerson: "waits for you" }

export const trainView = (tend: Tend, now: Train) => {
  const names = namesOf(tend)
  return {
    members: now.members.map((one) => ({ pull: named(one.pull), link: linkOf(one.pull), addedBy: names(one.by), merges: MERGES_WORDS[one.merges.kind] })),
    edges: now.edges.map((one) => ({ from: named(one.from), to: named(one.to), kind: one.kind, steps: one.steps as unknown as Json, drawnBy: names(one.by) })),
  }
}

const answer = async (tend: Tend): Promise<Wrote> => {
  const read = await readTrain(tend)
  return read.kind === "train" ? wrote(trainView(tend, read.train)) : read
}

const actorRefusal = (tend: Tend): Refused | null => (tend.caller.kind === "person" || tend.caller.kind === "tendy" ? null : denied("only the person or a Tendy changes the train"))

const speaksFor = (tend: Tend, by: string): boolean => thePerson(tend) || by === handOf(tend.caller) || startedBy(tend).includes(by)

export const trainRead = (tend: Tend): Promise<Wrote> => answer(tend)

const gardenName = (tend: Tend, garden: string): string => tend.roster().entries.find((entry) => entry.id === garden)?.name ?? garden

const heldRefusal = async (tend: Tend, ref: PrRef): Promise<string | null> => {
  const kept = await readRecord(tend, ref)
  if (kept.kind === "refused") return kept.why
  const holder = holderOf(tend, kept.record.holding)
  if (holder === null) return `${named(ref)} is held by nobody: a Tendy of this garden takes it with pr.take first`
  if (holder === callerOf(tend) || kept.record.holding?.garden === trainGarden(tend)) return null
  return `${named(ref)} is held by ${nameOf(tend, holder)}, in another garden: a train takes only pull requests held in its own garden`
}

const trainsHolding = async (tend: Tend, ref: PrRef): Promise<readonly string[]> => {
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(TRAIN_PREFIX)).sort()
  const holding: string[] = []
  for (const key of keys) {
    const read = decodeWith(train, await tend.store.get(key))
    if (read.kind === "decoded" && isMember(read.value, ref)) holding.push(key)
  }
  return holding
}

const elsewhereRefusal = async (tend: Tend, ref: PrRef): Promise<string | null> => {
  const other = (await trainsHolding(tend, ref)).find((key) => key !== trainKey(tend))
  return other === undefined ? null : `${named(ref)} is on the train of ${gardenName(tend, other.slice(TRAIN_PREFIX.length))}'s garden: a pull request rides one train`
}

export const trainAdd = async (tend: Tend, ref: PrRef): Promise<Wrote> => {
  const actor = actorRefusal(tend)
  if (actor !== null) return actor
  const read = await readTrain(tend)
  if (read.kind === "refused") return read
  if (isMember(read.train, ref)) return refusedWith(`${named(ref)} is on this garden's train already`)
  if (read.train.members.length >= MOST_MEMBERS) return refusedWith(`the train holds ${MOST_MEMBERS} pull requests, the most a graph draws`)
  const placing = (await heldRefusal(tend, ref)) ?? (await elsewhereRefusal(tend, ref))
  if (placing !== null) return refusedWith(placing)
  const found = await fresh(client(tend), ref)
  if (found.kind === "refused") return found
  if (found.facts.state !== "open") return { kind: "refused", refusing: "gone", why: `${named(ref)} is ${found.facts.state}` }
  const member: Member = { pull: ref, by: handOf(tend.caller), at: tend.world.clock.now(), merges: { kind: "waitsForPerson" } }
  const changed = await changeTrain(tend, (now) => {
    if (isMember(now, ref)) return `${named(ref)} is on this garden's train already`
    if (now.members.length >= MOST_MEMBERS) return `the train holds ${MOST_MEMBERS} pull requests, the most a graph draws`
    return { ...now, members: [...now.members, member] }
  })
  return changed ?? answer(tend)
}

const pathFrom = (edges: readonly Wait[], at: PrRef, goal: PrRef, seen: readonly string[]): readonly PrRef[] | null => {
  if (same(at, goal)) return [at]
  const next = edges.filter((one) => same(one.from, at) && !seen.includes(keyOf(one.to)))
  return next.reduce<readonly PrRef[] | null>((found, one) => found ?? prepend(at, pathFrom(edges, one.to, goal, [...seen, keyOf(at)])), null)
}

const prepend = (at: PrRef, rest: readonly PrRef[] | null): readonly PrRef[] | null => (rest === null ? null : [at, ...rest])

const loopWords = (edge: { readonly from: PrRef; readonly to: PrRef }, path: readonly PrRef[]): string => {
  const through = path.slice(1, -1)
  if (through.length === 0) return `${arrow(edge)} would close a loop: ${named(edge.from)} already waits on ${named(edge.to)}`
  return `${arrow(edge)} would close a loop through ${through.map(named).join(", ")}`
}

const RELEASING_WORDS = `a step merges or releases a merge: ${RELEASING.slice(0, -1).join(", ")} and ${RELEASING.at(-1)} are not steps`

const stepsRefusal = (steps: readonly Step[]): string | null => {
  if (steps.length > MOST_STEPS) return `an edge carries ${MOST_STEPS} steps at most`
  if (steps.some((step) => RELEASING.some((call) => call.toLowerCase() === step.call.toLowerCase()))) return RELEASING_WORDS
  const long = steps.find((step) => JSON.stringify(step.input).length > MOST_INPUT_CHARS)
  if (long !== undefined) return `a step's input is at most ${MOST_INPUT_CHARS} characters of JSON, and ${long.call}'s is ${JSON.stringify(long.input).length}`
  const bad = steps.find((step) => !/^[a-z][\w-]*\.[a-zA-Z]\w*$/.test(step.call))
  if (bad !== undefined) return `"${bad.call}" names no call: a step is one call such as pr.view`
  return null
}

type Wait = { readonly from: PrRef; readonly to: PrRef }

const drawRefusal = (now: Train, edge: Wait, ruled: readonly Wait[]): string | null => {
  if (same(edge.from, edge.to)) return `an edge from ${named(edge.from)} to ${named(edge.to)} waits on itself`
  const missingOne = [edge.from, edge.to].find((one) => !isMember(now, one))
  if (missingOne !== undefined) return `${named(missingOne)} is not on this garden's train: add it with pr.trainAdd first`
  if (!sameRepository(edge.from, edge.to)) return `an edge joins pull requests of one repository: ${named(edge.from)} and ${named(edge.to)} are not`
  if (now.edges.some((one) => same(one.from, edge.from) && same(one.to, edge.to))) return `${arrow(edge)} is drawn already`
  const loop = pathFrom([...now.edges, ...ruled], edge.to, edge.from, [])
  if (loop !== null) return loopWords(edge, loop)
  if (now.edges.length >= MOST_EDGES) return `the train holds ${MOST_EDGES} edges, the most a graph draws`
  return null
}

const githubRefusal = async (tend: Tend, from: PrRef, to: PrRef, kind: EdgeKind, steps: readonly Step[]): Promise<Refused | null> => {
  if (kind === "after" && steps.length === 0) return null
  const github = client(tend)
  const source = await fresh(github, from)
  if (source.kind === "refused") return source
  if (steps.length > 0 && source.facts.state === "merged") return refusedWith(`${named(from)} merged already: its steps would never run`)
  if (kind === "after") return null
  const waiting = await fresh(github, to)
  if (waiting.kind === "refused") return waiting
  return waiting.facts.baseRef === source.facts.headRef ? null : refusedWith(`stacked: ${named(to)}'s base is not ${named(from)}'s branch`)
}

const withAfter = (tend: Tend, from: PrRef, to: PrRef): Promise<Moved> => moveRules(tend, to, (book) => [...book.rules.map((set) => set.rule), { kind: "after", pr: from.number }])

const withoutAfter = (tend: Tend, from: PrRef, to: PrRef): Promise<Moved> =>
  moveRules(tend, to, (book) => book.rules.map((set) => set.rule).filter((rule) => !(rule.kind === "after" && rule.pr === from.number)))

const aftersIn = (key: string, value: Json | null): readonly number[] => {
  const kept = decodeRecord(key, value)
  return kept.kind === "kept" ? (kept.record.rules?.rules ?? []).flatMap((set) => (set.rule.kind === "after" ? [set.rule.pr] : [])) : []
}

const ruledWaits = async (tend: Tend): Promise<readonly Wait[]> => {
  const waits: Wait[] = []
  for (const key of (await tend.store.keys()).filter((one) => one.startsWith(RECORD_PREFIX)).sort()) {
    const pull = refOfKey(key)
    if (pull !== null) waits.push(...aftersIn(key, await tend.store.get(key)).map((number) => ({ from: { ...pull, number }, to: pull })))
  }
  return waits
}

export const edgesFollowRules = async (tend: Tend, to: PrRef): Promise<Refused | null> => {
  const afters = aftersIn(keyOf(to), await tend.store.get(keyOf(to)))
  const unruled = (one: Edge): boolean => one.kind === "after" && same(one.to, to) && !afters.includes(one.from.number)
  for (const key of await trainsHolding(tend, to)) {
    const changed = await changeTrainAt(tend, key, (now) => ({ ...now, edges: now.edges.filter((one) => !unruled(one)) }))
    if (changed !== null) return changed
  }
  return null
}

const sameEdge = (one: Edge, other: Edge): boolean => same(one.from, other.from) && same(one.to, other.to) && one.by === other.by && one.at === other.at

const unreachable = (why: string): Refused => ({ kind: "refused", refusing: "unreachable", why })

const keptWords = (moved: Moved): string | null => (moved.kind === "moved" && moved.answer.kind === "refused" ? moved.answer.why : null)

export const trainEdge = async (tend: Tend, from: PrRef, to: PrRef, kind: EdgeKind, steps: readonly Step[]): Promise<Wrote> => {
  const actor = actorRefusal(tend)
  if (actor !== null) return actor
  const stepping = stepsRefusal(steps)
  if (stepping !== null) return denied(stepping)
  const read = await readTrain(tend)
  if (read.kind === "refused") return read
  const ruled = await ruledWaits(tend)
  const drawing = drawRefusal(read.train, { from, to }, ruled)
  if (drawing !== null) return refusedWith(drawing)
  const seen = await githubRefusal(tend, from, to, kind, steps)
  if (seen !== null) return seen
  const edge: Edge = { from, to, kind, steps, by: handOf(tend.caller), at: tend.world.clock.now() }
  const claimed = await changeTrain(tend, (now) => drawRefusal(now, edge, ruled) ?? { ...now, edges: [...now.edges, edge] })
  if (claimed !== null) return claimed
  if (kind === "stacked") return answer(tend)
  const moved = await withAfter(tend, from, to)
  if (moved.kind === "refused") {
    const back = await changeTrain(tend, (now) => ({ ...now, edges: now.edges.filter((one) => !sameEdge(one, edge)) }))
    return back === null ? moved : unreachable(`${moved.why}; and the edge drawn for it was not taken back: ${back.why}`)
  }
  const failed = keptWords(moved)
  return failed === null ? answer(tend) : unreachable(`${arrow(edge)} is drawn and ${named(to)} waits on ${named(from)}, but ${failed}`)
}

const drawnRefusal = (tend: Tend, edge: Edge): string | null => (speaksFor(tend, edge.by) ? null : `${namesOf(tend)(edge.by)} drew ${arrow(edge)}: keep it, or ask the person`)

type Dropped = { readonly kind: "dropped"; readonly failed: readonly string[] } | Refused

const dropEdge = async (tend: Tend, edge: Edge): Promise<Dropped> => {
  const moved = edge.kind === "after" ? await withoutAfter(tend, edge.from, edge.to) : null
  if (moved !== null && moved.kind === "refused") return moved
  const dropped = await changeTrain(tend, (now) => ({ ...now, edges: now.edges.filter((one) => !(same(one.from, edge.from) && same(one.to, edge.to))) }))
  if (dropped !== null) return dropped
  const failed = moved === null ? null : keptWords(moved)
  return { kind: "dropped", failed: failed === null ? [] : [`${arrow(edge)} is taken off and ${named(edge.to)} no longer waits on ${named(edge.from)}, but ${failed}`] }
}

const dropEdges = async (tend: Tend, edges: readonly Edge[]): Promise<Dropped> => {
  const failed: string[] = []
  for (const edge of edges) {
    const dropped = await dropEdge(tend, edge)
    if (dropped.kind === "refused") return failed.length === 0 ? dropped : { ...dropped, why: `${dropped.why}; before it, ${failed.join("; ")}` }
    failed.push(...dropped.failed)
  }
  return { kind: "dropped", failed }
}

const droppedAnswer = async (tend: Tend, dropped: Dropped): Promise<Wrote> => {
  if (dropped.kind === "refused") return dropped
  return dropped.failed.length === 0 ? answer(tend) : unreachable(dropped.failed.join("; "))
}

export const trainUnedge = async (tend: Tend, from: PrRef, to: PrRef): Promise<Wrote> => {
  const actor = actorRefusal(tend)
  if (actor !== null) return actor
  const read = await readTrain(tend)
  if (read.kind === "refused") return read
  const edge = read.train.edges.find((one) => same(one.from, from) && same(one.to, to))
  if (edge === undefined) return refusedWith(`${arrow({ from, to })} is not drawn on this garden's train`)
  const drawn = drawnRefusal(tend, edge)
  if (drawn !== null) return denied(drawn)
  return droppedAnswer(tend, await dropEdge(tend, edge))
}

const othersEdge = (tend: Tend, edge: Edge): boolean => !speaksFor(tend, edge.by) && (edge.kind === "after" || edge.steps.length > 0)

export const trainOff = async (tend: Tend, ref: PrRef): Promise<Wrote> => {
  const actor = actorRefusal(tend)
  if (actor !== null) return actor
  const read = await readTrain(tend)
  if (read.kind === "refused") return read
  if (!isMember(read.train, ref)) return refusedWith(`${named(ref)} is not on this garden's train`)
  const touching = read.train.edges.filter((one) => same(one.from, ref) || same(one.to, ref))
  const others = touching.find((one) => othersEdge(tend, one))
  if (others !== undefined) return denied(`taking ${named(ref)} off removes ${arrow(others)}, which ${namesOf(tend)(others.by)} drew: ask the person`)
  const removed = await dropEdges(tend, touching)
  if (removed.kind === "refused") return removed
  const changed = await changeTrain(tend, (now) => ({ ...now, members: now.members.filter((one) => !same(one.pull, ref)) }))
  return changed ?? droppedAnswer(tend, removed)
}
