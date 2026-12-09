import { actsFor, ComponentId, decodeWith, defineToolkit, done, flag, getTendy, list, nullable, outcomeOf, own, refused, struct, text, union, valueOf, whole, words as oneOf, type Answer, type Ending, type Json, type Outcome, type Region, type Tend, type TendyId } from "tend"

import { shape } from "../github/facts"
import { githubSaidNo } from "../pr/landing"
import { gardenRepository, readingAtHead } from "../pr/reviewing"
import { BACK_TO_DRAFT, FLOW_NAME, FLOW_PROPOSED, FLOW_SAYS, landedLetter, landsByYouTrouble, notBelowWords, notMergedLetter, NOTHING_STARTED, notTenderWords, otherBriefWords, otherPullWords, PLAN_TO_BUILDERS, PLAN_TO_BUILDERS_BODY, PLAN_TO_BUILDERS_WHEN, reviewerGoneLetter, reviewerGoneTrouble, ROUNDS_AT_MOST, roundsLetter, roundsTrouble, START_SAYS, TAKE_SAYS, unknownWaitWords, waitClosedTrouble, waitLoopWords } from "./words"

export { BACK_TO_DRAFT, FLOW_NAME, landedLetter, landsByYouTrouble, notBelowWords, notMergedLetter, NOTHING_STARTED, notTenderWords, otherBriefWords, PLAN_TO_BUILDERS, reviewerGoneLetter, reviewerGoneTrouble, ROUNDS_AT_MOST, roundsLetter, roundsTrouble, unknownWaitWords, waitClosedTrouble, waitLoopWords } from "./words"

export const LOOK_MS = 120_000

export const FLOW_EVERY_MS = 60_000

export const BUILDER_ROLE = "builder"

export const REVIEWER_ROLE = "reviewer"

export const FIXER_ROLE = "fixer"

const HEAD = ['root = Stack("stack", [head, flow, talk])', "head = Head([strips])", "strips = Strips()", 'flow = Region("flow")', 'asks = Asks("inside")', 'talk = Conversation("Talk", [asks, page])', 'page = Page("canvas")'].join("\n")

type Finding = { readonly path: string; readonly line: number; readonly body: string }

const finding = struct<Finding>({ path: text, line: whole, body: text })

type Assigned = { readonly kind: "brief"; readonly key: string; readonly brief: string } | { readonly kind: "findings"; readonly key: string; readonly findings: readonly Finding[] } | { readonly kind: "taken" }

type State = "open" | "queued" | "merged" | "closed"

const STATES: readonly State[] = ["open", "queued", "merged", "closed"]

type Shown = "open" | "merged" | "closed"

const SHOWN: readonly Shown[] = ["open", "merged", "closed"]

type Pull = { readonly owner: string; readonly repo: string; readonly number: number; readonly url: string; readonly state: State }

type Handed = { readonly branch: string; readonly head: string }

type Verdict = "approve" | "changes"

const VERDICTS: readonly Verdict[] = ["approve", "changes"]

type Loop = {
  readonly tendy: string
  readonly assigned: Assigned
  readonly reviewer: string | null
  readonly round: number
  readonly handedIn: Handed | null
  readonly pull: Pull | null
  readonly verdict: Verdict | null
  readonly asked: boolean
  readonly warned: string | null
  readonly askedAt: string | null
  readonly toldAt: string | null
  readonly readiedAt: string | null
}

const pullCodec = struct<Pull>({ owner: text, repo: text, number: whole, url: text, state: oneOf<State>(STATES) })

const loopCodec = struct<Loop>({
  tendy: text,
  assigned: union<Assigned>({ brief: { key: text, brief: text }, findings: { key: text, findings: list(finding) }, taken: {} }),
  reviewer: nullable(text),
  round: whole,
  handedIn: nullable(struct<Handed>({ branch: text, head: text })),
  pull: nullable(pullCodec),
  verdict: nullable(oneOf<Verdict>(VERDICTS)),
  asked: flag,
  warned: nullable(text),
  askedAt: nullable(text),
  toldAt: nullable(text),
  readiedAt: nullable(text),
})

type Waiting = { readonly key: string; readonly brief: string; readonly waitsOn: readonly string[]; readonly asked: boolean }

const waitingCodec = struct<Waiting>({ key: text, brief: text, waitsOn: list(text), asked: flag })

type Kept = { readonly key: string; readonly pull: Pull | null }

const keptCodec = struct<Kept>({ key: text, pull: nullable(pullCodec) })

type Hand = Handed & { readonly round: number }

type Result = { readonly kind: "handedIn"; readonly round: number; readonly branch: string; readonly head: string; readonly summary: string } | { readonly kind: "stopped"; readonly round: number; readonly why: string }

const resultCodec = nullable(union<Result>({ handedIn: { round: whole, branch: text, head: text, summary: text }, stopped: { round: whole, why: text } }))

type Facts = { readonly state: Shown; readonly head: string; readonly headRef: string; readonly baseHead: string; readonly baseRef: string; readonly draft: boolean; readonly ci: string | null; readonly mergeQueue: boolean; readonly queuePosition: number | null }

const factsCodec = shape<Facts>({ state: oneOf<Shown>(SHOWN), head: text, headRef: text, baseHead: text, baseRef: text, draft: flag, ci: nullable(text), mergeQueue: flag, queuePosition: nullable(whole) })

type Gate = { readonly gate: string; readonly passes: boolean; readonly why: string }

const gatesCodec = list(shape<Gate>({ gate: text, passes: flag, why: text }))

type Blocking = { readonly by: string; readonly ends: string; readonly byThePerson: boolean }

const blockingCodec = list(shape<Blocking>({ by: text, ends: text, byThePerson: flag }))

const membersCodec = list(shape<{ readonly link: string }>({ link: text }))

type Row = { readonly number: number; readonly url: string; readonly headRef: string }

const rowsCodec = list(shape<Row>({ number: whole, url: text, headRef: text }))

type Review = { readonly verdict: Verdict; readonly findings: readonly Finding[] }

type Reviewed = { readonly head: string; readonly review: Review | null }

const reviewedCodec = nullable(shape<{ readonly rounds: readonly Reviewed[] }>({ rounds: list(shape<Reviewed>({ head: text, review: nullable(shape<Review>({ verdict: oneOf<Verdict>(VERDICTS), findings: list(shape<Finding>({ path: text, line: whole, body: text })) })) })) }))

const LOOKED: Answer = done("looked", true)

const NOT_A_TENDY = refused("denied", "the review loop is run by the head of a garden, a Tendy")

const KEPT_NOTHING = refused("unreachable", "the review loop could not keep what it did, so nothing changed: call it again")

const FLOW = "review-loop.flow"

const showsFlow = (regions: readonly Region[]): boolean => regions.some((region) => region.component === FLOW || ("source" in region && region.source.name === FLOW))

const proposedKey = (head: TendyId): string => `flow/${head}`

const placeFlow = async (tend: Tend, head: TendyId): Promise<void> => {
  const board = tend.board(head)
  if (board.kind !== "board" || showsFlow(board.shown) || (await tend.store.get(proposedKey(head))) !== null) return
  const proposed = await tend.propose({ kind: "add", region: { id: "flow", title: FLOW_PROPOSED, component: ComponentId.spelled(FLOW) } })
  if (proposed.kind === "done") await tend.store.put(proposedKey(head), "proposed")
}

const whoOf = (tend: Tend): TendyId | null => (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null)

const keyOf = (head: TendyId, tendy: string): string => `${head}/${tendy}`

const loopIn = (raw: Json | null): Loop | null => {
  const read = decodeWith(loopCodec, raw)
  return read.kind === "decoded" ? read.value : null
}

const loopAt = async (tend: Tend, key: string): Promise<Loop | null> => loopIn(await tend.store.get(key))

const written = async (tend: Tend, key: string, loop: Loop): Promise<Answer> => ((await tend.store.put(key, loop as unknown as Json)).kind === "written" ? LOOKED : KEPT_NOTHING)

const alive = (tend: Tend, tendy: string | null): tendy is TendyId => tendy !== null && getTendy(tend.roster(), tendy as TendyId) !== null

const nameOf = (tend: Tend, tendy: string): string => getTendy(tend.roster(), tendy as TendyId)?.name ?? tendy

const refOf = (pull: Pull): Json => ({ owner: pull.owner, repo: pull.repo, number: pull.number })

type Where = { readonly kind: "where"; readonly owner: string; readonly repo: string; readonly works: string }

const whereOf = async (tend: Tend): Promise<Where | Answer> => {
  const mine = await gardenRepository(tend)
  if (mine.kind !== "mine") return mine
  const [owner, repo] = mine.name.split("/") as [string, string]
  return { kind: "where", owner, repo, works: mine.chosen }
}

const handOf = async (tend: Tend, loop: Loop, builds: boolean): Promise<{ readonly kind: "hand"; readonly hand: Hand | null } | Answer> => {
  if (!builds) return { kind: "hand", hand: null }
  const read = valueOf(await tend.call("build.handedIn", { of: loop.tendy }), "result", resultCodec)
  if (read.kind !== "value") return read
  const result = read.value
  return { kind: "hand", hand: result === null || result.kind === "stopped" || result.head === loop.handedIn?.head ? null : { branch: result.branch, head: result.head, round: result.round } }
}

const pullOf = async (tend: Tend, loop: Loop, hand: Hand | null): Promise<{ readonly kind: "pull"; readonly pull: Pull | null } | Answer> => {
  if (loop.pull !== null || hand === null) return { kind: "pull", pull: loop.pull }
  const where = await whereOf(tend)
  if (where.kind !== "where") return where
  const found = valueOf(await tend.call("pr.find", { owner: where.owner, repo: where.repo, head: hand.branch }), "prs", rowsCodec)
  if (found.kind !== "value") return found
  const row = found.value.find((one) => one.headRef === hand.branch)
  return { kind: "pull", pull: row === undefined ? null : { owner: where.owner, repo: where.repo, number: row.number, url: row.url, state: "open" } }
}

const againstOf = (assigned: Assigned): string => {
  if (assigned.kind === "brief") return assigned.brief
  if (assigned.kind === "findings") return ["The findings this change answers:", ...assigned.findings.map((one) => `- ${one.path}:${one.line}: ${one.body}`)].join("\n")
  return ""
}

const reviewerFor = async (tend: Tend, loop: Loop, pull: Pull, facts: Facts, hand: Hand, builds: boolean): Promise<Answer> => {
  if (!builds) return tend.call("pr.assignReview", { owner: pull.owner, repo: pull.repo, number: pull.number, role: REVIEWER_ROLE, round: 1, more: "", then: null })
  const where = await whereOf(tend)
  if (where.kind !== "where") return where
  const reads = readingAtHead(pull, { head: hand.head, baseRef: facts.baseRef })
  if (typeof reads === "string") return refused("invalid", `${pull.url} cannot be reviewed: ${reads}`)
  const change = { repository: where.works, base: facts.baseHead, head: reads.commit, from: reads.from as unknown as Json }
  return tend.call("review.assign", { key: pull.url, role: REVIEWER_ROLE, change, round: 1, against: againstOf(loop.assigned), then: null })
}

const raisedOnce = async (tend: Tend, head: TendyId, key: string, before: Loop, after: Loop, trouble: Parameters<Tend["trouble"]>[0], letter: string): Promise<Answer> => {
  const kept = await written(tend, key, after)
  if (kept.kind !== "done") return kept
  const raised = await tend.trouble(trouble)
  if (raised.kind === "refused") {
    await written(tend, key, before)
    return raised
  }
  return tend.mail(head, letter)
}

const handedTo = async (tend: Tend, head: TendyId, key: string, loop: Loop, pull: Pull, facts: Facts, hand: Hand, builds: boolean): Promise<Answer> => {
  const handed: Loop = { ...loop, pull, handedIn: { branch: hand.branch, head: hand.head }, round: hand.round, verdict: null }
  if (hand.round > ROUNDS_AT_MOST && loop.asked) return written(tend, key, handed)
  const name = nameOf(tend, loop.tendy)
  if (hand.round > ROUNDS_AT_MOST) return raisedOnce(tend, head, key, handed, { ...handed, asked: true }, roundsTrouble(name, tend.world.clock.now()), roundsLetter(name))
  const reviewer = valueOf(await reviewerFor(tend, loop, pull, facts, hand, builds), "reviewer", text)
  if (reviewer.kind !== "value") return reviewer
  return written(tend, key, { ...handed, reviewer: reviewer.value, warned: null })
}

const endedAs = async (tend: Tend, head: TendyId, key: string, loop: Loop, pull: Pull, state: Shown): Promise<Answer> => {
  if (state === "merged") {
    const told = await tend.mail(head, landedLetter(pull.url))
    if (told.kind === "refused") return told
  }
  return written(tend, key, { ...loop, pull: { ...pull, state } })
}

const acted = async (tend: Tend, loop: Loop, review: Review, builds: boolean): Promise<Answer> => {
  if (!builds || loop.assigned.kind === "taken") return LOOKED
  if (review.verdict === "approve") return tend.changeRole(loop.tendy as TendyId, FIXER_ROLE)
  return tend.call("build.assign", { key: loop.assigned.key, role: BUILDER_ROLE, work: { kind: "findings", findings: review.findings as unknown as Json }, then: null })
}

const afterVerdict = (loop: Loop, review: Review, builds: boolean): Loop =>
  !builds || loop.assigned.kind === "taken" || review.verdict === "approve" ? { ...loop, verdict: review.verdict } : { ...loop, verdict: review.verdict, assigned: { kind: "findings", key: loop.assigned.key, findings: review.findings } }

const judged = async (tend: Tend, head: TendyId, key: string, loop: Loop, pull: Pull, handed: Handed, builds: boolean): Promise<Answer> => {
  const read = valueOf(await tend.call("review.reviewed", { key: pull.url }), "reviewed", reviewedCodec)
  if (read.kind !== "value") return read
  const review = [...(read.value?.rounds ?? [])].reverse().find((one) => one.head === handed.head && one.review !== null)?.review ?? null
  if (review === null && (loop.reviewer === null || alive(tend, loop.reviewer) || loop.warned === handed.head)) return LOOKED
  if (review === null) {
    const name = nameOf(tend, loop.tendy)
    return raisedOnce(tend, head, key, loop, { ...loop, warned: handed.head }, reviewerGoneTrouble(name, tend.world.clock.now()), reviewerGoneLetter(name))
  }
  const answer = await acted(tend, loop, review, builds)
  return answer.kind === "refused" ? answer : written(tend, key, afterVerdict(loop, review, builds))
}

const unreached = (answer: Answer): boolean => answer.kind === "refused" && answer.refusal.kind.kind === "unreachable"

const personsReasons = (gates: readonly Gate[], blocked: readonly Blocking[]): readonly string[] => [
  ...gates.filter((one) => one.gate === "notAdr" && !one.passes).map((one) => one.why),
  ...blocked.filter((one) => one.byThePerson).map((one) => `blocked by ${one.by}, until ${one.ends}`),
]

const askedOnce = async (tend: Tend, key: string, loop: Loop, pull: Pull, at: string, reasons: readonly string[]): Promise<Answer> => {
  if (loop.askedAt === at) return LOOKED
  const kept = await written(tend, key, { ...loop, askedAt: at })
  if (kept.kind !== "done") return kept
  const raised = await tend.trouble(landsByYouTrouble(pull.url, pull.number, at, reasons, tend.world.clock.now()))
  if (raised.kind !== "refused") return LOOKED
  await written(tend, key, loop)
  return raised
}

const refusedMerge = async (tend: Tend, key: string, loop: Loop, pull: Pull, facts: Facts, why: string): Promise<Answer> => {
  const told = await tend.mail(loop.tendy as TendyId, notMergedLetter(pull.url, facts.head, why))
  if (told.kind === "refused") return told
  const toldAt: Loop = { ...loop, toldAt: facts.head }
  const kept = await written(tend, key, toldAt)
  if (kept.kind !== "done") return kept
  return facts.mergeQueue ? askedOnce(tend, key, toldAt, pull, facts.head, [why]) : LOOKED
}

const merging = async (tend: Tend, head: TendyId, key: string, loop: Loop, pull: Pull, facts: Facts): Promise<Answer> => {
  const merged = await tend.call("pr.merge", { ...refOf(pull), how: "squash" } as Json)
  const said = githubSaidNo(merged)
  if (said !== null) return refusedMerge(tend, key, loop, pull, facts, said)
  if (merged.kind === "refused") return unreached(merged) ? merged : LOOKED
  if (merged.kind !== "done") return merged
  if (Object.hasOwn(merged.done, "queued")) return written(tend, key, { ...loop, pull: { ...pull, state: "queued" } })
  return endedAs(tend, head, key, loop, pull, "merged")
}

const landing = async (tend: Tend, head: TendyId, key: string, loop: Loop, pull: Pull, facts: Facts): Promise<Answer> => {
  if (pull.state === "queued" || facts.ci !== "green") return LOOKED
  const backToDraft = facts.draft && loop.readiedAt === facts.head
  if (facts.draft && !backToDraft) {
    const readied = await tend.call("pr.ready", refOf(pull))
    if (readied.kind !== "refused") return readied.kind === "done" ? written(tend, key, { ...loop, readiedAt: facts.head }) : readied
    if (unreached(readied)) return readied
  }
  const train = valueOf(await tend.call("pr.train", {}), "members", membersCodec)
  if (train.kind !== "value") return train
  if (train.value.some((one) => one.link === pull.url)) return LOOKED
  const gated = await tend.call("pr.gates", refOf(pull))
  const lands = valueOf(gated, "lands", flag)
  const gates = valueOf(gated, "gates", gatesCodec)
  const blocked = valueOf(gated, "blocked", blockingCodec)
  if (lands.kind !== "value") return lands
  if (gates.kind !== "value") return gates
  if (blocked.kind !== "value") return blocked
  const reasons = [...personsReasons(gates.value, blocked.value), ...(backToDraft ? [BACK_TO_DRAFT] : [])]
  if (reasons.length > 0) return askedOnce(tend, key, loop, pull, facts.head, reasons)
  return lands.value && blocked.value.length === 0 && loop.toldAt !== facts.head ? merging(tend, head, key, loop, pull, facts) : LOOKED
}

const handsIn = (tend: Tend, loop: Loop): boolean => loop.assigned.kind !== "taken" && getTendy(tend.roster(), loop.tendy as TendyId)?.role === BUILDER_ROLE

const pushedOn = (loop: Loop, facts: Facts): Hand | null => (facts.head === loop.handedIn?.head ? null : { branch: facts.headRef, head: facts.head, round: loop.assigned.kind === "taken" ? loop.round + 1 : loop.round })

const lookAt = async (tend: Tend, head: TendyId, key: string): Promise<Answer> => {
  const loop = await loopAt(tend, key)
  if (loop === null || loop.pull?.state === "merged" || loop.pull?.state === "closed") return LOOKED
  const builds = handsIn(tend, loop)
  const handed = await handOf(tend, loop, builds)
  if (handed.kind !== "hand") return handed
  const found = await pullOf(tend, loop, handed.hand)
  if (found.kind !== "pull") return found
  if (found.pull === null) return LOOKED
  const viewed = valueOf(await tend.call("pr.view", refOf(found.pull)), "facts", factsCodec)
  if (viewed.kind !== "value") return viewed
  const facts = viewed.value
  if (facts.state !== "open") return endedAs(tend, head, key, loop, found.pull, facts.state)
  const left = found.pull.state === "queued" && facts.queuePosition === null
  const pull: Pull = left ? { ...found.pull, state: "open" } : found.pull
  const kept = left ? await written(tend, key, { ...loop, pull }) : LOOKED
  if (kept.kind !== "done") return kept
  return lookedOpen(tend, head, key, left ? { ...loop, pull } : loop, pull, facts, handed.hand, builds)
}

const lookedOpen = async (tend: Tend, head: TendyId, key: string, loop: Loop, pull: Pull, facts: Facts, hand: Hand | null, builds: boolean): Promise<Answer> => {
  const next = builds ? hand : pushedOn(loop, facts)
  if (next !== null) return handedTo(tend, head, key, loop, pull, facts, next, builds)
  if (loop.handedIn === null || loop.round > ROUNDS_AT_MOST) return LOOKED
  const verdict = loop.verdict === null ? await judged(tend, head, key, loop, pull, loop.handedIn, builds) : LOOKED
  if (verdict.kind !== "done") return verdict
  const now = await loopAt(tend, key)
  return now !== null && now.pull !== null && now.assigned.kind !== "taken" && now.verdict === "approve" ? landing(tend, head, key, now, now.pull, facts) : LOOKED
}

const loopKeysOf = async (tend: Tend, head: TendyId): Promise<readonly string[]> => (await tend.store.keys()).filter((key) => key.startsWith(`${head}/`))

const recordsOf = async (tend: Tend): Promise<readonly string[] | null> => {
  const head = whoOf(tend)
  const keys = head === null ? [] : (await tend.store.keys()).filter((key) => key.startsWith(`${head}/`) || key.startsWith(waitKeyOf(head, "")))
  return keys.length === 0 ? null : keys
}

const waitKeyOf = (head: TendyId, key: string): string => `wait/${head}/${key}`

const waitingAt = async (tend: Tend, at: string): Promise<Waiting | null> => {
  const read = decodeWith(waitingCodec, await tend.store.get(at))
  return read.kind === "decoded" ? read.value : null
}

type Ticket = State | "building" | "ended"

const keptKeyOf = (head: TendyId, key: string): string => `ticket/${head}/${key}`

const keptAt = async (tend: Tend, at: string): Promise<Kept | null> => {
  const read = decodeWith(keptCodec, await tend.store.get(at))
  return read.kind === "decoded" ? read.value : null
}

const keptKeysOf = async (tend: Tend, head: TendyId): Promise<readonly string[]> => (await tend.store.keys()).filter((key) => key.startsWith(keptKeyOf(head, "")))

const ticketsOf = async (tend: Tend, head: TendyId): Promise<ReadonlyMap<string, Ticket>> => {
  const kept = await Promise.all((await keptKeysOf(tend, head)).map((at) => keptAt(tend, at)))
  const loops = await Promise.all((await loopKeysOf(tend, head)).map((key) => loopAt(tend, key)))
  return new Map([
    ...kept.flatMap((one): readonly (readonly [string, Ticket])[] => (one === null ? [] : [[one.key, one.pull?.state ?? "ended"]])),
    ...loops.flatMap((loop): readonly (readonly [string, Ticket])[] => (loop === null || loop.assigned.kind === "taken" ? [] : [[loop.assigned.key, loop.pull?.state ?? "building"]])),
  ])
}

const settled = async (tend: Tend, at: string, named: ReadonlySet<string>): Promise<Answer> => {
  const kept = await keptAt(tend, at)
  const pull = kept?.pull ?? null
  if (kept === null || pull === null || !named.has(kept.key) || pull.state === "merged" || pull.state === "closed") return LOOKED
  const viewed = valueOf(await tend.call("pr.view", refOf(pull)), "facts", factsCodec)
  if (viewed.kind !== "value") return viewed
  if (viewed.value.state === "open") return LOOKED
  return (await tend.store.put(at, { ...kept, pull: { ...pull, state: viewed.value.state } } as unknown as Json)).kind === "written" ? LOOKED : KEPT_NOTHING
}

const waitsOf = async (tend: Tend, head: TendyId): Promise<ReadonlyMap<string, Waiting>> => {
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(waitKeyOf(head, "")))
  const read = await Promise.all(keys.map((key) => waitingAt(tend, key)))
  return new Map(read.flatMap((one) => (one === null ? [] : [[one.key, one] as const])))
}

const begin = async (tend: Tend, head: TendyId, key: string, brief: string): Promise<Answer> => {
  const started = await tend.call("build.assign", { key, role: BUILDER_ROLE, work: { kind: "brief", brief }, then: null })
  const builder = valueOf(started, "started", text)
  if (builder.kind !== "value") return started
  const fresh: Loop = { tendy: builder.value, assigned: { kind: "brief", key, brief }, reviewer: null, round: 0, handedIn: null, pull: null, verdict: null, asked: false, warned: null, askedAt: null, toldAt: null, readiedAt: null }
  const kept = await tend.store.update(keyOf(head, builder.value), (now) => now ?? (fresh as unknown as Json))
  if (kept.kind !== "written") return KEPT_NOTHING
  await placeFlow(tend, head)
  return started
}

const waitedOut = async (tend: Tend, head: TendyId, tickets: ReadonlyMap<string, Ticket>, waiting: Waiting): Promise<Answer> => {
  const at = waitKeyOf(head, waiting.key)
  const closed = waiting.waitsOn.find((one) => tickets.get(one) === "closed" || tickets.get(one) === "ended")
  if (closed !== undefined && waiting.asked) return LOOKED
  if (closed !== undefined) {
    const kept = await tend.store.put(at, { ...waiting, asked: true } as unknown as Json)
    if (kept.kind !== "written") return KEPT_NOTHING
    const raised = await tend.trouble(waitClosedTrouble(waiting.key, closed, tickets.get(closed) === "ended" ? "ended" : "closed", tend.world.clock.now()))
    if (raised.kind === "refused") await tend.store.put(at, waiting as unknown as Json)
    return raised.kind === "refused" ? raised : LOOKED
  }
  if (!waiting.waitsOn.every((one) => tickets.get(one) === "merged")) return LOOKED
  const started = await begin(tend, head, waiting.key, waiting.brief)
  if (started.kind !== "done") return started
  await tend.store.remove(at)
  return LOOKED
}

const waitedAll = async (tend: Tend, head: TendyId): Promise<readonly Answer[]> => {
  const waits = [...(await waitsOf(tend, head)).values()]
  const named = new Set(waits.flatMap((one) => one.waitsOn))
  const settling = await Promise.all((await keptKeysOf(tend, head)).map((at) => settled(tend, at, named)))
  const tickets = await ticketsOf(tend, head)
  const started = await waits.reduce<Promise<readonly Answer[]>>(async (before, one) => [...(await before), await waitedOut(tend, head, tickets, one)], Promise.resolve([]))
  return [...settling, ...started]
}

const looked = async (tend: Tend, keys: readonly string[]): Promise<Outcome> => {
  const head = actsFor(tend.caller)
  const answers = await keys.filter((key) => key.startsWith(`${head}/`)).reduce<Promise<readonly Answer[]>>(async (before, key) => [...(await before), await lookAt(tend, head, key)], Promise.resolve([]))
  const waited = await waitedAll(tend, head)
  return outcomeOf([...answers, ...waited].find((one) => one.kind !== "done") ?? LOOKED)
}

const loopsBack = (waits: ReadonlyMap<string, readonly string[]>, from: string, to: string, seen: ReadonlySet<string>): boolean =>
  from === to || (!seen.has(from) && (waits.get(from) ?? []).some((next) => loopsBack(waits, next, to, new Set([...seen, from]))))

const waitRefusal = (key: string, waitsOn: readonly string[], tickets: ReadonlyMap<string, Ticket>, waits: ReadonlyMap<string, Waiting>): Answer | null => {
  const unknown = waitsOn.find((one) => one !== key && !tickets.has(one) && !waits.has(one))
  if (unknown !== undefined) return refused("invalid", unknownWaitWords(unknown))
  const graph = new Map([...[...waits.values()].map((one) => [one.key, one.waitsOn] as const), [key, waitsOn] as const])
  const looping = waitsOn.find((one) => loopsBack(graph, one, key, new Set()))
  return looping === undefined ? null : refused("invalid", waitLoopWords(key, looping))
}

const start = async (tend: Tend, key: string, brief: string, waitsOn: readonly string[]): Promise<Answer> => {
  const head = whoOf(tend)
  if (head === null) return NOT_A_TENDY
  const [tickets, waits] = await Promise.all([ticketsOf(tend, head), waitsOf(tend, head)])
  const refusal = waitRefusal(key, waitsOn, tickets, waits)
  if (refusal !== null) return refusal
  if (tickets.has(key) || waitsOn.every((one) => tickets.get(one) === "merged")) return begin(tend, head, key, brief)
  const fresh: Waiting = { key, brief, waitsOn, asked: false }
  const kept = await tend.store.update(waitKeyOf(head, key), (now) => now ?? (fresh as unknown as Json))
  if (kept.kind !== "written") return KEPT_NOTHING
  const now = await waitingAt(tend, waitKeyOf(head, key))
  if (now !== null && now.brief !== brief) return refused("invalid", otherBriefWords(key))
  await placeFlow(tend, head)
  return done("waits", { key, on: [...waitsOn] })
}

const take = async (tend: Tend, input: { readonly tendy: string; readonly owner: string; readonly repo: string; readonly number: number }): Promise<Answer> => {
  const head = whoOf(tend)
  if (head === null) return NOT_A_TENDY
  if (getTendy(tend.roster(), input.tendy as TendyId)?.parent !== head) return refused("denied", notBelowWords(input.tendy))
  const tends = await tend.call("pr.tender", { owner: input.owner, repo: input.repo, number: input.number })
  const tender = valueOf(tends, "tender", nullable(text))
  const link = valueOf(tends, "link", text)
  if (tender.kind !== "value") return tender
  if (link.kind !== "value") return link
  const name = nameOf(tend, input.tendy)
  if (tender.value !== input.tendy) return refused("denied", notTenderWords(name, link.value))
  const pull: Pull = { owner: input.owner, repo: input.repo, number: input.number, url: link.value, state: "open" }
  const fresh: Loop = { tendy: input.tendy, assigned: { kind: "taken" }, reviewer: null, round: 0, handedIn: null, pull, verdict: null, asked: false, warned: null, askedAt: null, toldAt: null, readiedAt: null }
  const key = keyOf(head, input.tendy)
  const before = await loopAt(tend, key)
  if (before !== null && before.pull?.url !== link.value) return refused("invalid", otherPullWords(name, before.pull?.url ?? "its own work"))
  if (before === null) {
    const kept = await written(tend, key, fresh)
    if (kept.kind !== "done") return kept
    await placeFlow(tend, head)
  }
  const assigned = await lookAt(tend, head, key)
  if (assigned.kind === "refused" && before === null && assigned.refusal.kind.kind !== "unreachable") await tend.store.remove(key)
  if (assigned.kind !== "done") return assigned
  return done("taken", { link: link.value, reviewer: (await loopAt(tend, key))?.reviewer ?? null })
}

const step = (loop: Loop, reviewing: boolean): string => {
  if (loop.pull?.state === "merged") return "landed"
  if (loop.pull?.state === "closed") return "closed"
  if (loop.pull?.state === "queued") return "in the merge queue"
  if (loop.verdict === "approve") return "approved"
  if (loop.asked && loop.round > ROUNDS_AT_MOST) return `${ROUNDS_AT_MOST} rounds done`
  if (loop.handedIn === null) return loop.assigned.kind === "taken" ? "taken" : "building"
  if (loop.verdict === "changes") return "changes asked"
  return reviewing ? `in review, round ${loop.round} of ${ROUNDS_AT_MOST}` : "Reviewer ended"
}

const lined = (id: TendyId, line: string): Json => (line === "" ? ["tendy", id, ""] : ["tendy", id, "", line])

const flowOf = async (tend: Tend, head: TendyId): Promise<Json> => {
  const started = tend.roster().entries.filter((entry) => entry.parent === head)
  const kept = await Promise.all(started.map(async (entry) => [entry.id, await loopAt(tend, keyOf(head, entry.id))] as const))
  const drawn = kept.flatMap(([tendy, loop]) => {
    if (loop === null) return []
    const reviewer = alive(tend, loop.reviewer) && loop.verdict === null && loop.pull?.state !== "merged" && loop.pull?.state !== "closed" ? loop.reviewer : null
    const nodes: readonly Json[] = [lined(tendy, step(loop, alive(tend, loop.reviewer))), ...(reviewer === null ? [] : [lined(reviewer, "reviewing")])]
    const edges: readonly Json[] = [[head, tendy, "started", "started by"], ...(reviewer === null ? [] : [[reviewer, tendy, "reviews", "reviewed by"]])]
    return [{ nodes, edges }]
  })
  const nodes = drawn.length === 0 ? [] : [lined(head, ""), ...drawn.flatMap((one) => one.nodes)]
  return { name: FLOW_NAME, none: NOTHING_STARTED, nodes, edges: drawn.flatMap((one) => one.edges) }
}

const keptFor = async (tend: Tend, key: string, tendy: string): Promise<void> => {
  const [head, owner, ...rest] = key.split("/")
  if (owner !== tendy || rest.length > 0 || !alive(tend, head ?? null)) return
  const loop = await loopAt(tend, key)
  if (loop === null || loop.assigned.kind === "taken") return
  await tend.store.put(keptKeyOf(head as TendyId, loop.assigned.key), { key: loop.assigned.key, pull: loop.pull } as unknown as Json)
}

const ended = async (tend: Tend, { tendy }: Ending): Promise<void> => {
  const keys = await tend.store.keys()
  await Promise.all(keys.map((key) => keptFor(tend, key, tendy)))
  await Promise.all(keys.filter((key) => key.split("/").includes(tendy)).map((key) => tend.store.remove(key)))
}

export default defineToolkit({
  id: "review-loop",
  name: "Review loop",
  settings: [],
  secrets: [],
  tools: {
    start: {
      says: START_SAYS,
      input: { brief: "string", key: { type: "string", description: "Names this Builder's work, yours alone: another ticket takes another key, and a key that started a Builder on another brief is refused." }, waitsOn: { type: "array", items: "string" } },
      onlyReads: false,
      call: (tend, input) => start(tend, String(input.key), input.brief, input.waitsOn),
    },
    take: {
      says: TAKE_SAYS,
      input: { tendy: "string", owner: "string", repo: "string", number: "number" },
      onlyReads: false,
      call: take,
    },
    flow: {
      says: FLOW_SAYS,
      input: {},
      onlyReads: true,
      call: async (tend) => {
        const head = whoOf(tend)
        return head === null ? NOT_A_TENDY : done("flow", await flowOf(tend, head))
      },
    },
  },
  listens: [{ id: "look", every: LOOK_MS, when: recordsOf, then: looked }],
  words: {},
  publishes: { flow: { shape: "graph", every: FLOW_EVERY_MS, params: [], read: async (tend) => flowOf(tend, tend.caller.garden) } },
  base: false,
  supervises: null,
  skills: [{ name: PLAN_TO_BUILDERS, description: PLAN_TO_BUILDERS_WHEN, body: PLAN_TO_BUILDERS_BODY }],
  components: {
    flow: [{ id: "flow", title: null, component: "bound-graph", source: own(FLOW) }],
    head: {
      params: [],
      regions: [
        { id: "flow", title: null, component: "bound-graph", source: own("review-loop.flow") },
        { id: "canvas", title: null, component: "canvas", source: own("garden.canvas") },
        { id: "asks", title: "Needs you", component: "needs-you", source: own("garden.asks") },
        { id: "conversation", title: null, component: "conversation", source: own("garden.conversation") },
      ],
      template: HEAD,
    },
  },
  results: [],
  ended,
})
