import { actsFor, decodeWith, defineToolkit, own, dict, done, flag, getTendy, list, nullable, outcomeOf, refused, struct, text, valueOf, whole, type Answer, type Ending, type Json, type Outcome, type Tend, type TendyId, words as oneOf, ComponentId, type Region } from "tend"

import { FLOW_NAME, FLOW_PROPOSED, START_SAYS, FLOW_SAYS, NOTHING_STARTED, PLAN_TO_BUILDERS, PLAN_TO_BUILDERS_BODY, PLAN_TO_BUILDERS_WHEN, APPROVED_ALREADY, NOT_A_PULL_REQUEST, NOT_IN_A_LOOP, notTendedWords, reviewerGoneTrouble, draftLetter, handedInWords, NO_MORE_ROUNDS, ROUNDS_AT_MOST, reviewedWords, roundsTrouble, UNREADABLE_LOOP } from "./words"

export { FLOW_NAME, NOTHING_STARTED, PLAN_TO_BUILDERS } from "./words"

export { APPROVED_ALREADY, NOT_A_PULL_REQUEST, NOT_IN_A_LOOP, notTendedWords, draftLetter, handedInWords, reviewerGoneTrouble, ROUNDS_AT_MOST, roundsTrouble, UNREADABLE_LOOP } from "./words"

export const READY_LOOK_MS = 120_000

export const FLOW_EVERY_MS = 60_000

export const LOOK_MS = 120_000

export const BUILDER_ROLE = "loop-builder"

export const REVIEWER_ROLE = "reviewer"

export const FIXER_ROLE = "fixer"

const isApproval = (outcome: string): boolean => outcome === "approve" || outcome === "approved"

const HEAD = ['root = Stack("stack", [head, flow, talk])', "head = Head([strips])", "strips = Strips()", 'flow = Region("flow")', 'asks = Asks("inside")', 'talk = Conversation("Talk", [asks, page])', 'page = Page("canvas")'].join("\n")

type PullRequest = { readonly link: string; readonly owner: string; readonly repo: string; readonly number: number }

const pullRequest = struct<PullRequest>({ link: text, owner: text, repo: text, number: whole })

type PullEnded = "open" | "ready" | "gone"

type Loop = {
  readonly reviewer: string | null
  readonly rounds: number
  readonly asked: boolean
  readonly pull: PullRequest | null
  readonly approved: string | null
  readonly posted: number | null
  readonly warned: number | null
  readonly pullEnded: PullEnded
  readonly drafts: { readonly [link: string]: string }
}

const loop = struct<Loop>({ reviewer: nullable(text), rounds: whole, asked: flag, pull: nullable(pullRequest), approved: nullable(text), posted: nullable(whole), warned: nullable(whole), pullEnded: oneOf<PullEnded>(["open", "ready", "gone"]), drafts: dict(text, text) })

const FRESH: Loop = { reviewer: null, rounds: 0, asked: false, pull: null, approved: null, posted: null, warned: null, pullEnded: "open", drafts: {} }

type Gate = { readonly gate: string; readonly passes: boolean; readonly why: string }

const gate = struct<Gate>({ gate: text, passes: flag, why: text })

const PULL_LINK = /^https:\/\/[^\s/]+\/([^\s/]+)\/([^\s/]+)\/pull\/(\d+)\/?$/

const SETTLED: Outcome = { kind: "settled" }

const NOT_A_TENDY = refused("denied", "the review loop is run by the Tendies it starts")

const KEPT_NOTHING = refused("unreachable", "the review loop could not keep what it did, so nothing changed: call it again")

const REPLACED_ENDS = "the work it reviewed was handed in again, and a new Reviewer reads it"

const UNKEPT_ENDS = "the review loop could not keep which pull request it reviews"

const POSTED_ENDS = "its review is posted, and the work's author is woken by it"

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

const keyOf = (head: TendyId, builder: TendyId): string => `${head}/${builder}`

type Mine = { readonly key: string; readonly builder: TendyId }

const mineOf = (tend: Tend): Mine | null => {
  const builder = whoOf(tend)
  const head = builder === null ? null : (getTendy(tend.roster(), builder)?.parent ?? null)
  return builder === null || head === null ? null : { key: keyOf(head, builder), builder }
}

const loopIn = (raw: Json | null): Loop | null => {
  const read = decodeWith(loop, raw)
  return read.kind === "decoded" ? read.value : null
}

const keptAt = async (tend: Tend, key: string): Promise<Loop | null> => loopIn(await tend.store.get(key))

type Read = { readonly kind: "none" } | { readonly kind: "loop"; readonly loop: Loop } | { readonly kind: "unreadable" }

const readOf = (raw: Json | null): Read => {
  if (raw === null) return { kind: "none" }
  const kept = loopIn(raw)
  return kept === null ? { kind: "unreadable" } : { kind: "loop", loop: kept }
}

const changed = async (tend: Tend, key: string, change: (now: Loop) => Loop | null): Promise<boolean> => {
  const wrote = { now: false }
  const written = await tend.store.update(key, (raw) => {
    const now = loopIn(raw)
    if (now === null) return raw
    const next = change(now)
    wrote.now = next !== null
    return next ?? raw
  })
  return written.kind === "written" && wrote.now
}

const pullOf = (said: string): PullRequest | null => {
  const trimmed = said.trim()
  const found = PULL_LINK.exec(trimmed)
  return found === null ? null : { link: trimmed.replace(/\/$/, ""), owner: found[1]!, repo: found[2]!, number: Number(found[3]) }
}

const heldPull = struct<PullRequest>({ link: text, owner: text, repo: text, number: whole })

const samePull = (one: PullRequest, other: PullRequest): boolean => one.owner.toLowerCase() === other.owner.toLowerCase() && one.repo.toLowerCase() === other.repo.toLowerCase() && one.number === other.number

const untended = async (tend: Tend, pull: PullRequest): Promise<Answer | null> => {
  const tended = valueOf(await tend.call("pr.tended", {}), "tended", list(heldPull))
  if (tended.kind !== "value") return tended
  return tended.value.some((one) => samePull(one, pull)) ? null : refused("denied", notTendedWords(pull.link, tended.value.map((one) => one.link)))
}

const alive = (tend: Tend, tendy: string | null): tendy is TendyId => tendy !== null && getTendy(tend.roster(), tendy as TendyId) !== null

const nameOf = (tend: Tend, tendy: TendyId): string => getTendy(tend.roster(), tendy)?.name ?? tendy

const askOnce = async (tend: Tend, mine: Mine, kept: Loop): Promise<Answer> => {
  if (kept.asked) return done("handedIn", NO_MORE_ROUNDS)
  if (!(await changed(tend, mine.key, (now) => ({ ...now, asked: true })))) return KEPT_NOTHING
  const raised = await tend.trouble(roundsTrouble(nameOf(tend, mine.builder), tend.world.clock.now()))
  if (raised.kind !== "refused") return done("handedIn", NO_MORE_ROUNDS)
  await changed(tend, mine.key, (now) => ({ ...now, asked: false }))
  return raised
}

const reviewed = async (tend: Tend, mine: Mine, pull: PullRequest, before: Loop): Promise<Answer> => {
  const assigned = await tend.call("pr.assignReview", { owner: pull.owner, repo: pull.repo, number: pull.number, role: REVIEWER_ROLE, round: 1, more: "", then: null })
  const reviewer = valueOf(assigned, "reviewer", text)
  if (reviewer.kind !== "value") return assigned
  const registered = await changed(tend, mine.key, (now) => {
    if (now.reviewer !== before.reviewer || now.rounds !== before.rounds || now.approved !== null) return null
    return { ...now, reviewer: reviewer.value, rounds: now.rounds + 1, pull, warned: null }
  })
  if (!registered) {
    await tend.end(reviewer.value as TendyId, UNKEPT_ENDS)
    return KEPT_NOTHING
  }
  if (alive(tend, before.reviewer) && before !== reviewer.value) await tend.end(before.reviewer, REPLACED_ENDS)
  return done("handedIn", handedInWords)
}

const handIn = async (tend: Tend, said: string): Promise<Answer> => {
  const mine = mineOf(tend)
  if (mine === null) return refused("denied", NOT_IN_A_LOOP)
  const read = readOf(await tend.store.get(mine.key))
  if (read.kind === "none") return refused("denied", NOT_IN_A_LOOP)
  if (read.kind === "unreadable") return refused("invalid", UNREADABLE_LOOP)
  const pull = pullOf(said)
  if (pull === null) return refused("invalid", NOT_A_PULL_REQUEST)
  const notYours = await untended(tend, pull)
  if (notYours !== null) return notYours
  if (read.loop.approved !== null) return refused("invalid", APPROVED_ALREADY)
  if (read.loop.rounds >= ROUNDS_AT_MOST) return askOnce(tend, mine, read.loop)
  return reviewed(tend, mine, pull, read.loop)
}

type Verdict = Mine & { readonly reviewer: TendyId; readonly outcome: string; readonly words: string }

const verdictOf = async (tend: Tend): Promise<Verdict | null> => {
  const mine = mineOf(tend)
  const kept = mine === null ? null : await keptAt(tend, mine.key)
  if (mine === null || kept === null || !alive(tend, kept.reviewer) || kept.posted === kept.rounds) return null
  const result = getTendy(tend.roster(), kept.reviewer)?.result ?? null
  return result === null ? null : { ...mine, reviewer: kept.reviewer, outcome: result.outcome, words: result.words }
}

const verdictThen = async (tend: Tend, seen: Verdict): Promise<Outcome> => {
  const approved = isApproval(seen.outcome)
  const taken = await changed(tend, seen.key, (now) => {
    if (now.reviewer !== seen.reviewer || now.posted === now.rounds) return null
    if (now.approved !== null) return approved ? now : null
    return approved ? { ...now, approved: seen.words } : { ...now, posted: now.rounds }
  })
  if (!taken) return outcomeOf(KEPT_NOTHING)
  if (approved && getTendy(tend.roster(), seen.builder)?.role !== FIXER_ROLE) {
    const fixing = await tend.takeRole(FIXER_ROLE)
    if (fixing.kind !== "done") return outcomeOf(fixing)
  }
  const told = await tend.mail(seen.builder, reviewedWords(nameOf(tend, seen.reviewer), seen.outcome, seen.words))
  if (told.kind === "refused") return outcomeOf(told)
  return outcomeOf(await tend.end(seen.reviewer, POSTED_ENDS))
}

const unreviewed = async (tend: Tend): Promise<Mine | null> => {
  const mine = mineOf(tend)
  const kept = mine === null ? null : await keptAt(tend, mine.key)
  const pending = kept !== null && kept.reviewer !== null && !alive(tend, kept.reviewer) && kept.approved === null && kept.posted !== kept.rounds && kept.warned !== kept.rounds
  return pending ? mine : null
}

const warnThen = async (tend: Tend, mine: Mine): Promise<Outcome> => {
  if (!(await changed(tend, mine.key, (now) => ({ ...now, warned: now.rounds })))) return outcomeOf(KEPT_NOTHING)
  const raised = await tend.trouble(reviewerGoneTrouble(nameOf(tend, mine.builder), tend.world.clock.now()))
  if (raised.kind !== "refused") return SETTLED
  await changed(tend, mine.key, (now) => ({ ...now, warned: null }))
  return outcomeOf(raised)
}

type Approved = Mine & { readonly pull: PullRequest; readonly drafts: Loop["drafts"] }

const approvedPullRequest = async (tend: Tend): Promise<Approved | null> => {
  const mine = mineOf(tend)
  const kept = mine === null ? null : await keptAt(tend, mine.key)
  if (mine === null || kept === null || kept.approved === null || kept.pullEnded !== "open" || kept.pull === null) return null
  if (getTendy(tend.roster(), mine.builder)?.role !== FIXER_ROLE) return null
  return { ...mine, pull: kept.pull, drafts: kept.drafts }
}

const settle = async (tend: Tend, seen: Approved, ended: "ready" | "gone"): Promise<Outcome> => {
  await changed(tend, seen.key, (now) => ({ ...now, pullEnded: ended }))
  return SETTLED
}

const tellDraft = async (tend: Tend, seen: Approved, why: string): Promise<Outcome> => {
  if (seen.drafts[seen.pull.link] === why) return SETTLED
  const mailed = await tend.call("messages.mail", { to: seen.builder, body: draftLetter(seen.pull.link, why) })
  if (mailed.kind !== "done") return outcomeOf(mailed)
  await changed(tend, seen.key, (now) => ({ ...now, drafts: { ...now.drafts, [seen.pull.link]: why } }))
  return SETTLED
}

const passes = (gates: readonly Gate[], name: string): boolean => gates.some((one) => one.gate === name && one.passes)

const gone = (answer: Answer): boolean => answer.kind === "refused" && answer.refusal.kind.kind === "gone"

const readyThen = async (tend: Tend, seen: Approved): Promise<Outcome> => {
  const ref = { owner: seen.pull.owner, repo: seen.pull.repo, number: seen.pull.number }
  const read = valueOf(await tend.call("pr.gates", ref), "gates", list(gate))
  if (read.kind === "refused" && read.refusal.kind.kind === "gone") return settle(tend, seen, "gone")
  if (read.kind !== "value") return outcomeOf(read)
  if (passes(read.value, "ready")) return settle(tend, seen, "ready")
  if (!passes(read.value, "ciGreen")) return SETTLED
  const readied = await tend.call("pr.ready", ref)
  if (readied.kind === "done") return settle(tend, seen, "ready")
  if (gone(readied)) return settle(tend, seen, "gone")
  if (readied.kind === "refused" && readied.refusal.kind.kind === "denied") return tellDraft(tend, seen, readied.refusal.why)
  return outcomeOf(readied)
}

const APPROVED_STEPS: Readonly<Record<PullEnded, string>> = { open: "approved", ready: "pull request ready", gone: "pull request gone" }

const builderStep = (kept: Loop, reviewing: boolean): string => {
  if (kept.approved !== null) return APPROVED_STEPS[kept.pullEnded]
  if (kept.asked) return `${ROUNDS_AT_MOST} rounds done`
  if (kept.rounds === 0) return "building"
  if (kept.posted === kept.rounds) return "changes asked"
  return reviewing ? `in review, round ${kept.rounds} of ${ROUNDS_AT_MOST}` : "Reviewer ended"
}

const lined = (id: TendyId, line: string): Json => (line === "" ? ["tendy", id, ""] : ["tendy", id, "", line])

const flowOf = async (tend: Tend, head: TendyId): Promise<Json> => {
  const started = tend.roster().entries.filter((entry) => entry.parent === head)
  const kept = await Promise.all(started.map(async (entry) => [entry.id, await keptAt(tend, keyOf(head, entry.id))] as const))
  const drawn = kept.flatMap(([builder, loop]) => {
    if (loop === null) return []
    const reviewer = alive(tend, loop.reviewer) ? loop.reviewer : null
    const nodes: readonly Json[] = [lined(builder, builderStep(loop, reviewer !== null)), ...(reviewer === null ? [] : [lined(reviewer, "reviewing")])]
    const edges: readonly Json[] = [[head, builder, "started", "started by"], ...(reviewer === null ? [] : [[reviewer, builder, "reviews", "reviewed by"]])]
    return [{ nodes, edges }]
  })
  const nodes = drawn.length === 0 ? [] : [lined(head, ""), ...drawn.flatMap((one) => one.nodes)]
  return { name: FLOW_NAME, none: NOTHING_STARTED, nodes, edges: drawn.flatMap((one) => one.edges) }
}

const ended = async (tend: Tend, { tendy }: Ending): Promise<void> => {
  const keys = await tend.store.keys()
  await Promise.all(keys.filter((key) => key.split("/").includes(tendy)).map((key) => tend.store.remove(key)))
}

const start = async (tend: Tend, brief: string, key: string): Promise<Answer> => {
  const head = actsFor(tend.caller)
  const started = await tend.start({ role: BUILDER_ROLE, parent: head, name: null, brief, machine: null, route: null, repository: null, once: key, reads: { kind: "tip" }, tells: "starter" })
  const builder = valueOf(started, "started", text)
  if (builder.kind !== "value" || (started.kind === "done" && started.done["ended"] !== undefined)) return started
  const kept = await tend.store.update(keyOf(head, builder.value as TendyId), (now) => now ?? FRESH)
  if (kept.kind !== "written") return KEPT_NOTHING
  await placeFlow(tend, head)
  return started
}

export default defineToolkit({
  id: "review-loop",
  name: "Review loop",
  needs: "Carried by the head; the head starts Builders with review-loop.start, never garden.start, or nothing reviews them.",
  settings: [],
  secrets: [],
  tools: {
    start: {
      says: START_SAYS,
      input: { brief: "string", key: { type: "string", description: "Names this Builder's start, yours alone: another Builder takes another key, and a key that started a Builder on another brief is refused." } },
      onlyReads: false,
      call: (tend, input) => start(tend, input.brief, String(input.key)),
    },
    handIn: {
      says: "Hands your work in for review: a Reviewer reads its pull request in a checkout of its own, and you are woken once it finishes.",
      input: { pullRequest: { type: "string", description: "The link of your work's pull request." } },
      onlyReads: false,
      call: (tend, input) => handIn(tend, String(input.pullRequest)),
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
  listens: [
    { id: "reviewed", every: LOOK_MS, when: verdictOf, then: verdictThen },
    { id: "unreviewed", every: LOOK_MS, when: unreviewed, then: warnThen },
    { id: "ready", every: READY_LOOK_MS, when: approvedPullRequest, then: readyThen },
  ],
  words: {}, publishes: { flow: { shape: "graph", every: FLOW_EVERY_MS, params: [], read: async (tend) => flowOf(tend, tend.caller.garden) } },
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
