import { actsFor, ComponentId, decodeWith, defineToolkit, done, flag, getTendy, list, nullable, outcomeOf, own, refused, struct, text, union, valueOf, whole, words as oneOf, type Answer, type Ending, type Json, type Outcome, type Region, type Tend, type TendyId } from "tend"

import { shape } from "../github/facts"
import { gardenRepository, readingAtHead } from "../pr/reviewing"
import { FLOW_NAME, FLOW_PROPOSED, FLOW_SAYS, landedLetter, notBelowWords, NOTHING_STARTED, notTenderWords, otherPullWords, PLAN_TO_BUILDERS, PLAN_TO_BUILDERS_BODY, PLAN_TO_BUILDERS_WHEN, reviewerGoneLetter, reviewerGoneTrouble, ROUNDS_AT_MOST, roundsLetter, roundsTrouble, START_SAYS, TAKE_SAYS } from "./words"

export { FLOW_NAME, landedLetter, notBelowWords, NOTHING_STARTED, notTenderWords, PLAN_TO_BUILDERS, reviewerGoneLetter, reviewerGoneTrouble, ROUNDS_AT_MOST, roundsLetter, roundsTrouble } from "./words"

export const LOOK_MS = 120_000

export const FLOW_EVERY_MS = 60_000

export const BUILDER_ROLE = "builder"

export const REVIEWER_ROLE = "reviewer"

export const FIXER_ROLE = "fixer"

const HEAD = ['root = Stack("stack", [head, flow, talk])', "head = Head([strips])", "strips = Strips()", 'flow = Region("flow")', 'asks = Asks("inside")', 'talk = Conversation("Talk", [asks, page])', 'page = Page("canvas")'].join("\n")

type Finding = { readonly path: string; readonly line: number; readonly body: string }

const finding = struct<Finding>({ path: text, line: whole, body: text })

type Assigned = { readonly kind: "brief"; readonly key: string; readonly brief: string } | { readonly kind: "findings"; readonly key: string; readonly findings: readonly Finding[] } | { readonly kind: "taken" }

type State = "open" | "merged" | "closed"

const STATES: readonly State[] = ["open", "merged", "closed"]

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
}

const loopCodec = struct<Loop>({
  tendy: text,
  assigned: union<Assigned>({ brief: { key: text, brief: text }, findings: { key: text, findings: list(finding) }, taken: {} }),
  reviewer: nullable(text),
  round: whole,
  handedIn: nullable(struct<Handed>({ branch: text, head: text })),
  pull: nullable(struct<Pull>({ owner: text, repo: text, number: whole, url: text, state: oneOf<State>(STATES) })),
  verdict: nullable(oneOf<Verdict>(VERDICTS)),
  asked: flag,
  warned: nullable(text),
})

type Hand = Handed & { readonly round: number }

type Result = { readonly kind: "handedIn"; readonly round: number; readonly branch: string; readonly head: string; readonly summary: string } | { readonly kind: "stopped"; readonly round: number; readonly why: string }

const resultCodec = nullable(union<Result>({ handedIn: { round: whole, branch: text, head: text, summary: text }, stopped: { round: whole, why: text } }))

type Facts = { readonly state: State; readonly head: string; readonly headRef: string; readonly baseHead: string; readonly baseRef: string; readonly draft: boolean; readonly ci: string | null }

const factsCodec = shape<Facts>({ state: oneOf<State>(STATES), head: text, headRef: text, baseHead: text, baseRef: text, draft: flag, ci: nullable(text) })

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

const endedAs = async (tend: Tend, head: TendyId, key: string, loop: Loop, pull: Pull, state: State): Promise<Answer> => {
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

const readied = async (tend: Tend, pull: Pull): Promise<Answer> => {
  const answer = await tend.call("pr.ready", refOf(pull))
  return answer.kind === "refused" && answer.refusal.kind.kind !== "unreachable" ? LOOKED : answer
}

const handsIn = (tend: Tend, loop: Loop): boolean => loop.assigned.kind !== "taken" && getTendy(tend.roster(), loop.tendy as TendyId)?.role === BUILDER_ROLE

const pushedOn = (loop: Loop, facts: Facts): Hand | null => (facts.head === loop.handedIn?.head ? null : { branch: facts.headRef, head: facts.head, round: loop.assigned.kind === "taken" ? loop.round + 1 : loop.round })

const lookAt = async (tend: Tend, head: TendyId, key: string): Promise<Answer> => {
  const loop = await loopAt(tend, key)
  if (loop === null || (loop.pull !== null && loop.pull.state !== "open")) return LOOKED
  const builds = handsIn(tend, loop)
  const handed = await handOf(tend, loop, builds)
  if (handed.kind !== "hand") return handed
  const found = await pullOf(tend, loop, handed.hand)
  if (found.kind !== "pull") return found
  const pull = found.pull
  if (pull === null) return LOOKED
  const viewed = valueOf(await tend.call("pr.view", refOf(pull)), "facts", factsCodec)
  if (viewed.kind !== "value") return viewed
  const facts = viewed.value
  if (facts.state !== "open") return endedAs(tend, head, key, loop, pull, facts.state)
  const next = builds ? handed.hand : pushedOn(loop, facts)
  if (next !== null) return handedTo(tend, head, key, loop, pull, facts, next, builds)
  if (loop.handedIn === null || loop.round > ROUNDS_AT_MOST) return LOOKED
  const verdict = loop.verdict === null ? await judged(tend, head, key, loop, pull, loop.handedIn, builds) : LOOKED
  if (verdict.kind !== "done") return verdict
  const now = await loopAt(tend, key)
  return now !== null && now.assigned.kind !== "taken" && now.verdict === "approve" && facts.draft && facts.ci === "green" ? readied(tend, pull) : LOOKED
}

const recordsOf = async (tend: Tend): Promise<readonly string[] | null> => {
  const head = whoOf(tend)
  const keys = head === null ? [] : (await tend.store.keys()).filter((key) => key.startsWith(`${head}/`))
  return keys.length === 0 ? null : keys
}

const looked = async (tend: Tend, keys: readonly string[]): Promise<Outcome> => {
  const head = actsFor(tend.caller)
  const answers = await keys.reduce<Promise<readonly Answer[]>>(async (before, key) => [...(await before), await lookAt(tend, head, key)], Promise.resolve([]))
  return outcomeOf(answers.find((one) => one.kind !== "done") ?? LOOKED)
}

const start = async (tend: Tend, key: string, brief: string): Promise<Answer> => {
  const head = whoOf(tend)
  if (head === null) return NOT_A_TENDY
  const started = await tend.call("build.assign", { key, role: BUILDER_ROLE, work: { kind: "brief", brief }, then: null })
  const builder = valueOf(started, "started", text)
  if (builder.kind !== "value") return started
  const fresh: Loop = { tendy: builder.value, assigned: { kind: "brief", key, brief }, reviewer: null, round: 0, handedIn: null, pull: null, verdict: null, asked: false, warned: null }
  const kept = await tend.store.update(keyOf(head, builder.value), (now) => now ?? (fresh as unknown as Json))
  if (kept.kind !== "written") return KEPT_NOTHING
  await placeFlow(tend, head)
  return started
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
  const fresh: Loop = { tendy: input.tendy, assigned: { kind: "taken" }, reviewer: null, round: 0, handedIn: null, pull, verdict: null, asked: false, warned: null }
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

const ended = async (tend: Tend, { tendy }: Ending): Promise<void> => {
  const keys = await tend.store.keys()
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
      input: { brief: "string", key: { type: "string", description: "Names this Builder's work, yours alone: another ticket takes another key, and a key that started a Builder on another brief is refused." } },
      onlyReads: false,
      call: (tend, input) => start(tend, String(input.key), input.brief),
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
