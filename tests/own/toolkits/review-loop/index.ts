import { actsFor, decodeWith, defineToolkit, own, dict, doneAll, done, fill, flag, getTendy, list, nullable, outcomeOf, refused, struct, text, valueOf, whole, type Answer, type Ending, type Json, type Outcome, type Tend, type TendyId, type RosterEntry, words as oneOf, ComponentId, type Region } from "tend"

import { FLOW_NAME, FLOW_PROPOSED, FLOW_SAYS, NOTHING_STARTED, PLAN_TO_BUILDERS, PLAN_TO_BUILDERS_BODY, PLAN_TO_BUILDERS_WHEN, APPROVED_ALREADY, approvedLetter, approvedNoPullTrouble, approvedUnpulledLetter, NOT_A_PULL_REQUEST, AUTHOR, reviewerGoneTrouble, CHANGED_SINCE_READ, changedLetter, changesLetter, draftLetter, handedInWords, NO_MORE_ROUNDS, REVIEW_BRIEF, ROUNDS_AT_MOST, roundsTrouble, UNREADABLE_LOOP } from "./words"

export { BUILDER_BEGINS, FLOW_NAME, NOTHING_STARTED, PLAN_TO_BUILDERS } from "./words"

export { APPROVED_ALREADY, approvedLetter, approvedNoPullTrouble, approvedUnpulledLetter, NOT_A_PULL_REQUEST, CHANGED_SINCE_READ, changedLetter, changesLetter, draftLetter, REVIEW_BRIEF, reviewerGoneTrouble, ROUNDS_AT_MOST, roundsTrouble, UNREADABLE_LOOP } from "./words"

export const READY_LOOK_MS = 120_000

export const FLOW_EVERY_MS = 10_000

const HEAD = ['root = Stack("stack", [head, flow, talk])', "head = Head([strips])", "strips = Strips()", 'flow = Region("flow")', 'asks = Asks("inside")', 'talk = Conversation("Talk", [asks, page])', 'page = Page("canvas")'].join("\n")

export const LOOK_MS = 120_000

const work = { says: "The work you were handed to review: what its author says it does, and where the change is.", input: {}, onlyReads: true, call: null } as const

const post = {
  says: "Posts your review of the work you were handed. The verdict is approve when nothing must change before the work merges, and ask for changes otherwise. The words name the commit you reviewed, then your findings one per line, the most serious first; with approve, what you checked.",
  input: { verdict: { type: "string", enum: ["approve", "ask for changes"] }, words: "string" },
  onlyReads: false,
  call: null,
} as const

type PullRequest = { readonly link: string; readonly owner: string; readonly repo: string; readonly number: number }

const pullRequest = struct<PullRequest>({ link: text, owner: text, repo: text, number: whole })

type PullEnded = "open" | "ready" | "gone" | "settled"

type Loop = {
  readonly reviewer: string | null
  readonly starting: string | null
  readonly rounds: number
  readonly read: number | null
  readonly work: string
  readonly asked: boolean
  readonly pull: PullRequest | null
  readonly approved: string | null
  readonly noted: boolean
  readonly posted: number | null
  readonly told: boolean
  readonly warned: number | null
  readonly pullEnded: PullEnded
  readonly drafts: { readonly [link: string]: string }
}

const loop = struct<Loop>({ reviewer: nullable(text), starting: nullable(text), rounds: whole, read: nullable(whole), work: text, asked: flag, pull: nullable(pullRequest), approved: nullable(text), noted: flag, posted: nullable(whole), told: flag, warned: nullable(whole), pullEnded: oneOf<PullEnded>(["open", "ready", "gone", "settled"]), drafts: dict(text, text) })

type Older = Omit<Loop, "pullEnded"> & { readonly settled: boolean }

const older = struct<Older>({ reviewer: nullable(text), starting: nullable(text), rounds: whole, read: nullable(whole), work: text, asked: flag, pull: nullable(pullRequest), approved: nullable(text), noted: flag, posted: nullable(whole), told: flag, warned: nullable(whole), settled: flag, drafts: dict(text, text) })

const fromOlder = ({ settled, ...rest }: Older): Loop => ({ ...rest, pullEnded: settled ? "settled" : "open" })

type Kept = { readonly key: string; readonly builder: TendyId; readonly loop: Loop }


type Gate = { readonly gate: string; readonly holds: boolean; readonly why: string }

const gate = struct<Gate>({ gate: text, holds: flag, why: text })

const PULL_LINK = /^https:\/\/[^\s/]+\/([^\s/]+)\/([^\s/]+)\/pull\/(\d+)\/?$/

const SETTLED: Outcome = { kind: "settled" }

const NOT_A_TENDY = refused("denied", "the review loop is run by the Tendies it hands its parts to")

const FLOW = "review-loop.flow"

const showsFlow = (regions: readonly Region[]): boolean => regions.some((region) => region.component === FLOW || ("source" in region && region.source.name === FLOW))

const proposedKey = (head: TendyId): string => `flow/${head}`

const placeFlow = async (tend: Tend, head: TendyId): Promise<void> => {
  const board = tend.board(head)
  if (board.kind !== "board" || showsFlow(board.regions) || (await tend.store.get(proposedKey(head))) !== null) return
  const below = Math.max(1, ...board.regions.map((region) => region.area.row + region.area.rows))
  const proposed = await tend.propose({ kind: "add", region: { id: "flow", title: FLOW_PROPOSED, area: { column: 1, row: below, columns: 12, rows: 1 }, component: ComponentId.spelled(FLOW) } })
  if (proposed.kind === "done") await tend.store.put(proposedKey(head), "proposed")
}

const whoOf = (tend: Tend): TendyId | null => (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null)

const keyOf = (head: TendyId, builder: TendyId): string => `${head}/${builder}`

const reviewerKey = (builder: TendyId, after: string | null): string => `reviewer of ${builder} after ${after ?? "none"}`

const loopIn = (raw: Json | null): Loop | null => {
  const read = decodeWith(loop, raw)
  if (read.kind === "decoded") return read.value
  const before = decodeWith(older, raw)
  return before.kind === "decoded" ? fromOlder(before.value) : null
}

const keptAt = async (owner: Tend, key: string): Promise<Loop | null> => loopIn(await owner.store.get(key))

type Read = { readonly kind: "none" } | { readonly kind: "loop"; readonly loop: Loop } | { readonly kind: "unreadable" }

const readOf = (raw: Json | null): Read => {
  if (raw === null) return { kind: "none" }
  const loop = loopIn(raw)
  return loop === null ? { kind: "unreadable" } : { kind: "loop", loop }
}

const changed = async (owner: Tend, key: string, change: (now: Loop) => Loop): Promise<boolean> => {
  const wrote = { now: false }
  const written = await owner.store.update(key, (raw) => {
    const now = loopIn(raw)
    if (now === null) return raw
    wrote.now = true
    return change(now)
  })
  return written.kind === "written" && wrote.now
}

const keep = async (owner: Tend, key: string, kept: Loop): Promise<boolean> => (await owner.store.put(key, kept)).kind === "written"

const reviewedBy = async (owner: Tend, reviewer: TendyId): Promise<Kept | null> => {
  const head = whoOf(owner)
  if (head === null) return null
  const keys = (await owner.store.keys()).filter((key) => key.startsWith(`${head}/`))
  for (const key of keys) {
    const kept = await keptAt(owner, key)
    if (kept?.reviewer === reviewer) return { key, builder: key.slice(head.length + 1) as TendyId, loop: kept }
  }
  return null
}

type Handed = { readonly kind: "pull"; readonly pull: PullRequest } | { readonly kind: "none" } | { readonly kind: "neither" }

const handedOf = (said: string): Handed => {
  const trimmed = said.trim()
  if (trimmed === "none") return { kind: "none" }
  const found = PULL_LINK.exec(trimmed)
  return found === null ? { kind: "neither" } : { kind: "pull", pull: { link: trimmed.replace(/\/$/, ""), owner: found[1]!, repo: found[2]!, number: Number(found[3]) } }
}

const KEPT_NOTHING = refused("unreachable", "the review loop could not keep what it did, so nothing changed: call it again")

const alive = (owner: Tend, reviewer: string | null): reviewer is TendyId => reviewer !== null && getTendy(owner.roster(), reviewer as TendyId) !== null

const told = async (owner: Tend, reviewer: TendyId): Promise<Answer> => {
  const mailed = await owner.mail(reviewer, changedLetter)
  return mailed.kind === "refused" ? mailed : done("handedIn", handedInWords)
}

const taken = async (owner: Tend, key: string, reviewer: TendyId): Promise<Answer> =>
  (await changed(owner, key, (now) => ({ ...now, reviewer, starting: null }))) ? done("handedIn", handedInWords) : KEPT_NOTHING

type Starting = { readonly key: string; readonly again: boolean }

const unstarted = async (owner: Tend, key: string, starting: Starting, answer: Answer): Promise<Answer> => {
  await changed(owner, key, (now) => ({ ...now, starting: now.starting === starting.key ? null : now.starting, rounds: Math.max(0, now.rounds - 1) }))
  return answer.kind === "refused" ? answer : refused("unreachable", "the Reviewer could not be started, so the work is not handed in: hand it in again")
}

const startedFor = async (owner: Tend, key: string, builder: TendyId, starting: Starting): Promise<Answer> => {
  const answer = await owner.startHanded({ role: "reviewer", parent: actsFor(owner.caller), name: null, brief: REVIEW_BRIEF, machine: null, route: null, once: starting.key, from: "brief" }, ["reviewer"])
  const started = valueOf(answer, "started", text)
  if (started.kind !== "value") return unstarted(owner, key, starting, answer)
  const reviewer = started.value as TendyId
  if (!alive(owner, reviewer)) {
    const next = reviewerKey(builder, reviewer)
    if (!(await changed(owner, key, (now) => ({ ...now, reviewer, starting: next })))) return KEPT_NOTHING
    return startedFor(owner, key, builder, { key: next, again: false })
  }
  const kept = await taken(owner, key, reviewer)
  return kept.kind === "refused" || !starting.again ? kept : told(owner, reviewer)
}

const askOnce = async (owner: Tend, key: string, builder: TendyId, kept: Loop): Promise<Answer> => {
  if (kept.asked) return done("handedIn", NO_MORE_ROUNDS)
  if (!(await changed(owner, key, (now) => ({ ...now, asked: true })))) return KEPT_NOTHING
  const name = getTendy(owner.roster(), builder)?.name ?? builder
  const raised = await owner.trouble([builder], roundsTrouble(name, owner.world.clock.now()))
  if (raised.kind !== "refused") return done("handedIn", NO_MORE_ROUNDS)
  await changed(owner, key, (now) => ({ ...now, asked: false }))
  return raised
}

const freshLoop = (words: string): Loop => ({ reviewer: null, starting: null, rounds: 0, read: null, work: words, asked: false, pull: null, approved: null, noted: false, posted: null, told: false, warned: null, pullEnded: "open", drafts: {} })

type Claim = { readonly kind: "tell"; readonly reviewer: TendyId } | { readonly kind: "start"; readonly starting: Starting }

const claimOf = (owner: Tend, builder: TendyId, was: Loop): Claim => {
  if (alive(owner, was.reviewer)) return { kind: "tell", reviewer: was.reviewer }
  return { kind: "start", starting: { key: was.starting ?? reviewerKey(builder, was.reviewer), again: was.starting !== null } }
}

const handIn = async (tend: Tend, words: string, said: string, owner: Tend): Promise<Answer> => {
  const builder = whoOf(tend)
  const head = whoOf(owner)
  if (builder === null || head === null) return NOT_A_TENDY
  const handed = handedOf(said)
  if (handed.kind === "neither") return refused("invalid", NOT_A_PULL_REQUEST)
  const pull = handed.kind === "pull" ? handed.pull : null
  const key = keyOf(head, builder)
  const read = readOf(await owner.store.get(key))
  if (read.kind === "unreadable") return refused("invalid", UNREADABLE_LOOP)
  const before = read.kind === "loop" ? read.loop : freshLoop(words)
  if (before.approved !== null) return refused("invalid", APPROVED_ALREADY)
  if (before.rounds >= ROUNDS_AT_MOST) return askOnce(owner, key, builder, before)
  const claims: Claim[] = []
  const unread = { now: false }
  const approved = { now: false }
  const written = await owner.store.update(key, (raw) => {
    const now = readOf(raw)
    unread.now = now.kind === "unreadable"
    if (now.kind === "unreadable") return raw
    const was = now.kind === "loop" ? now.loop : freshLoop(words)
    approved.now = was.approved !== null
    if (approved.now) return raw
    const claim = claimOf(owner, builder, was)
    claims.push(claim)
    return { ...was, rounds: was.rounds + 1, work: words, pull, starting: claim.kind === "start" ? claim.starting.key : was.starting }
  })
  if (unread.now) return refused("invalid", UNREADABLE_LOOP)
  if (approved.now) return refused("invalid", APPROVED_ALREADY)
  const claim = claims.at(-1)
  if (written.kind !== "written" || claim === undefined) return KEPT_NOTHING
  return claim.kind === "tell" ? told(owner, claim.reviewer) : startedFor(owner, key, builder, claim.starting)
}

const reading = async (tend: Tend, owner: Tend): Promise<Kept | Answer> => {
  const reviewer = whoOf(tend)
  if (reviewer === null) return NOT_A_TENDY
  return (await reviewedBy(owner, reviewer)) ?? refused("gone", "no work is handed to you to review")
}

const isKept = (found: Kept | Answer): found is Kept => "loop" in found

const workOf = async (tend: Tend, owner: Tend): Promise<Answer> => {
  const found = await reading(tend, owner)
  if (!isKept(found)) return found
  return (await keep(owner, found.key, { ...found.loop, read: found.loop.rounds })) ? doneAll({ work: found.loop.work, pullRequest: found.loop.pull?.link ?? "none", round: found.loop.rounds }) : KEPT_NOTHING
}

const steps = async (all: readonly (() => Promise<Answer>)[]): Promise<Answer | null> => {
  for (const step of all) {
    const answer = await step()
    if (answer.kind === "refused") return answer
  }
  return null
}

const ALREADY: Answer = done("already", true)

const APPROVED_ENDS = "it approved the work it reviewed, and its author was told"

const keptAs = async (owner: Tend, key: string, change: (now: Loop) => Loop): Promise<Answer> => ((await changed(owner, key, change)) ? ALREADY : KEPT_NOTHING)

const notedOnce = async (owner: Tend, found: Kept): Promise<Answer> => {
  if (found.loop.pull !== null || found.loop.noted) return ALREADY
  if (!(await changed(owner, found.key, (now) => ({ ...now, noted: true })))) return KEPT_NOTHING
  const name = getTendy(owner.roster(), found.builder)?.name ?? found.builder
  const raised = await owner.trouble([found.builder], approvedNoPullTrouble(name, owner.world.clock.now()))
  if (raised.kind !== "refused") return ALREADY
  await changed(owner, found.key, (now) => ({ ...now, noted: false }))
  return raised
}

const approvedAsRead = async (owner: Tend, found: Kept): Promise<Answer> => {
  const changedSince = { read: false }
  const kept = await changed(owner, found.key, (now) => {
    changedSince.read = now.rounds !== found.loop.rounds
    return changedSince.read ? now : { ...now, approved: now.work }
  })
  if (changedSince.read) return refused("invalid", CHANGED_SINCE_READ)
  return kept ? ALREADY : KEPT_NOTHING
}

const approve = async (owner: Tend, found: Kept, words: string): Promise<Answer> => {
  const builder = found.builder
  const failed = await steps([
    () => approvedAsRead(owner, found),
    async () => (getTendy(owner.roster(), builder)?.role === "fixer" ? ALREADY : owner.changeRole(builder, "fixer")),
    async () => (owner.holds(builder).includes("fixer") ? ALREADY : owner.hand(builder, "fixer")),
    async () => (owner.holds(builder).includes("author") ? owner.takeBack(builder, "author") : ALREADY),
    () => notedOnce(owner, found),
    () => owner.mail(builder, found.loop.pull === null ? approvedUnpulledLetter(words) : approvedLetter(words)),
    () => keptAs(owner, found.key, (now) => ({ ...now, told: true })),
  ])
  if (failed !== null) return failed
  if (alive(owner, found.loop.reviewer)) await owner.end(found.loop.reviewer, APPROVED_ENDS)
  return done("posted", "approve")
}

const postOf = async (tend: Tend, input: { readonly verdict: "approve" | "ask for changes"; readonly words: string }, owner: Tend): Promise<Answer> => {
  const found = await reading(tend, owner)
  if (!isKept(found)) return found
  if (getTendy(owner.roster(), found.builder) === null) return refused("gone", "the work you reviewed is no longer anyone's, so nothing is posted")
  if (found.loop.told) return refused("gone", "the work you reviewed is approved and its author told, so there is nothing more to post")
  if (found.loop.read !== found.loop.rounds) return refused("invalid", CHANGED_SINCE_READ)
  if (input.verdict === "approve") return approve(owner, found, input.words)
  const mailed = await owner.mail(found.builder, changesLetter(input.words))
  if (mailed.kind === "refused") return mailed
  return (await changed(owner, found.key, (now) => ({ ...now, posted: found.loop.rounds }))) ? done("posted", input.verdict) : KEPT_NOTHING
}

const finished = async (tend: Tend, owner: Tend): Promise<Kept | null> => {
  const me = whoOf(tend)
  const found = me === null ? null : await reviewedBy(owner, me)
  return found !== null && (found.loop.told || getTendy(owner.roster(), found.builder) === null) ? found : null
}

const endThen = async (tend: Tend, _seen: unknown, owner: Tend): Promise<Outcome> => {
  const me = whoOf(tend)
  const found = await finished(tend, owner)
  if (me === null || found === null) return SETTLED
  return outcomeOf(await owner.end(me, found.loop.told ? APPROVED_ENDS : "the work it reviewed ended"))
}

const unreviewed = async (tend: Tend, owner: Tend): Promise<Kept | null> => {
  const builder = whoOf(tend)
  const head = whoOf(owner)
  if (builder === null || head === null) return null
  const key = keyOf(head, builder)
  const kept = await keptAt(owner, key)
  const pending = kept !== null && kept.reviewer !== null && !alive(owner, kept.reviewer) && kept.approved === null && (kept.posted ?? 0) < kept.rounds && kept.warned !== kept.rounds
  return pending ? { key, builder, loop: kept } : null
}

const warnThen = async (tend: Tend, _seen: unknown, owner: Tend): Promise<Outcome> => {
  const found = await unreviewed(tend, owner)
  if (found === null) return SETTLED
  if (!(await changed(owner, found.key, (now) => ({ ...now, warned: now.rounds })))) return outcomeOf(KEPT_NOTHING)
  const name = getTendy(owner.roster(), found.builder)?.name ?? found.builder
  const raised = await owner.trouble([found.builder], reviewerGoneTrouble(name, owner.world.clock.now()))
  if (raised.kind !== "refused") return SETTLED
  await changed(owner, found.key, (now) => ({ ...now, warned: null }))
  return outcomeOf(raised)
}

const fixing = async (tend: Tend, owner: Tend): Promise<{ readonly key: string; readonly loop: Loop } | null> => {
  const me = whoOf(tend)
  const head = whoOf(owner)
  if (me === null || head === null) return null
  const key = keyOf(head, me)
  const kept = await keptAt(owner, key)
  return kept === null ? null : { key, loop: kept }
}

const approvedPullRequest = async (tend: Tend, owner: Tend): Promise<PullRequest | null> => {
  const found = await fixing(tend, owner)
  if (found === null || found.loop.approved === null || found.loop.pullEnded !== "open") return null
  return found.loop.pull
}

const settle = async (tend: Tend, owner: Tend, ended: "ready" | "gone"): Promise<Outcome> => {
  const found = await fixing(tend, owner)
  if (found !== null) await keep(owner, found.key, { ...found.loop, pullEnded: ended })
  return SETTLED
}

const tellDraft = async (tend: Tend, owner: Tend, pull: PullRequest, why: string): Promise<Outcome> => {
  const me = whoOf(tend)
  const found = await fixing(tend, owner)
  if (me === null || found === null || found.loop.drafts[pull.link] === why) return SETTLED
  const mailed = await tend.call("messages.mail", { to: me, body: draftLetter(pull.link, why) })
  if (mailed.kind !== "done") return outcomeOf(mailed)
  await keep(owner, found.key, { ...found.loop, drafts: { ...found.loop.drafts, [pull.link]: why } })
  return SETTLED
}

const holds = (gates: readonly Gate[], name: string): boolean => gates.some((one) => one.gate === name && one.holds)

const gone = (answer: Answer): boolean => answer.kind === "refused" && answer.refusal.kind.kind === "gone"

const markReady = async (tend: Tend, pull: PullRequest, owner: Tend): Promise<Outcome> => {
  const ref = { owner: pull.owner, repo: pull.repo, number: pull.number }
  const read = valueOf(await tend.call("pr.gates", ref), "gates", list(gate))
  if (read.kind === "refused" && read.refusal.kind.kind === "gone") return settle(tend, owner, "gone")
  if (read.kind !== "value") return outcomeOf(read)
  if (holds(read.value, "ready")) return settle(tend, owner, "ready")
  if (!holds(read.value, "ciGreen")) return SETTLED
  const readied = await tend.call("pr.ready", ref)
  if (readied.kind === "done") return settle(tend, owner, "ready")
  if (gone(readied)) return settle(tend, owner, "gone")
  if (readied.kind === "refused" && readied.refusal.kind.kind === "denied") return tellDraft(tend, owner, pull, readied.refusal.why)
  return outcomeOf(readied)
}

const readyThen = async (tend: Tend, _seen: unknown, owner: Tend): Promise<Outcome> => {
  const pull = await approvedPullRequest(tend, owner)
  return pull === null ? SETTLED : markReady(tend, pull, owner)
}

const spent = (tend: Tend, key: string, kept: Loop | null, tendy: TendyId): boolean => {
  const [head, builder] = key.split("/") as [TendyId, TendyId]
  if (head === tendy) return true
  if (kept === null) return builder === tendy
  if (builder === tendy) return !alive(tend, kept.reviewer)
  return kept.reviewer === tendy && getTendy(tend.roster(), builder) === null
}

const APPROVED_STEPS: Readonly<Record<PullEnded, string>> = { open: "approved", settled: "approved", ready: "pull request ready", gone: "pull request gone" }

const builderStep = (kept: Loop | null, reviewing: boolean): string => {
  if (kept === null) return "building"
  if (kept.approved !== null) return APPROVED_STEPS[kept.pullEnded]
  if (kept.asked) return `${ROUNDS_AT_MOST} rounds done`
  if (kept.posted === kept.rounds) return "changes asked"
  if (kept.reviewer !== null && !reviewing) return "Reviewer ended"
  return kept.read === kept.rounds ? `in review, round ${kept.rounds} of ${ROUNDS_AT_MOST}` : "handed in"
}

const reviewerStep = (kept: Loop): string => {
  if (kept.posted === kept.rounds) return "review posted"
  return kept.read === kept.rounds ? "reviewing" : "not read yet"
}

const lined = (id: TendyId, line: string): Json => (line === "" ? ["tendy", id, ""] : ["tendy", id, "", line])

const builderOf = (tend: Tend, head: TendyId, entry: RosterEntry): boolean => entry.parent === head && tend.holds(entry.id).some((part) => part === "author" || part === "fixer")

const flowOf = async (tend: Tend, head: TendyId): Promise<Json> => {
  const builders = tend.roster().entries.filter((entry) => builderOf(tend, head, entry))
  const drawn = await Promise.all(
    builders.map(async (entry) => {
      const kept = await keptAt(tend, keyOf(head, entry.id))
      const reviewer = kept !== null && alive(tend, kept.reviewer) ? kept.reviewer : null
      const nodes: readonly Json[] = [lined(entry.id, builderStep(kept, reviewer !== null)), ...(reviewer === null || kept === null ? [] : [lined(reviewer, reviewerStep(kept))])]
      const edges: readonly Json[] = [[head, entry.id, "started", "started by"], ...(reviewer === null ? [] : [[reviewer, entry.id, "reviews", "reviewed by"]])]
      return { nodes, edges }
    }),
  )
  const nodes = drawn.length === 0 ? [] : [lined(head, ""), ...drawn.flatMap((one) => one.nodes)]
  return { name: FLOW_NAME, none: NOTHING_STARTED, nodes, edges: drawn.flatMap((one) => one.edges) }
}

const ended = async (tend: Tend, { tendy }: Ending): Promise<void> => {
  const keys = await tend.store.keys()
  const kept = await Promise.all(keys.map(async (key) => [key, await keptAt(tend, key)] as const))
  await Promise.all(kept.filter(([key, loop]) => spent(tend, key, loop, tendy)).map(([key]) => tend.store.remove(key)))
}

export default defineToolkit({
  id: "review-loop",
  name: "Review loop",
  settings: [],
  secrets: [],
  tools: {
    start: {
      says: "Starts a Builder in your garden for one ticket of a plan the person agreed: call it once for each ticket they asked to build, with a key of that ticket's own and a brief that holds all the Builder needs, since it never reads your conversation. Asked again with the same key and brief it answers the Builder it started and starts none. Its work is reviewed when it hands it in, and approved work leaves draft once its checks pass. After your last start, tell the person in one line that the Builders stand on your board's graph, where they speak to each one: do not relay what a Builder says.",
      input: { brief: "string", key: { type: "string", description: "Names this Builder's start, yours alone: another Builder takes another key, and a key that started a Builder on another brief is refused." } },
      onlyReads: false,
      call: async (tend, input) => {
        const started = await tend.startHanded({ role: "builder", parent: actsFor(tend.caller), name: null, brief: input.brief, machine: null, route: null, once: String(input.key), from: "brief" }, ["author"])
        const head = whoOf(tend)
        if (started.kind === "done" && head !== null) await placeFlow(tend, head)
        return started
      },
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
  listens: [],
  publishes: { flow: { shape: "graph", every: FLOW_EVERY_MS, params: [], read: async (tend) => flowOf(tend, tend.caller.garden) } },
  base: false,
  supervises: null,
  skills: [{ name: PLAN_TO_BUILDERS, description: PLAN_TO_BUILDERS_WHEN, body: PLAN_TO_BUILDERS_BODY }],
  parts: {
    author: {
      tools: {
        handIn: {
          says: "Hands your work in for review: its pull request, and in words its head commit and what the change does.",
          input: { words: "string", pullRequest: { type: "string", description: "The link of your work's pull request, or none when the work has none." } },
          onlyReads: false,
          call: (tend, input, owner) => handIn(tend, String(input.words), String(input.pullRequest), owner),
        },
      },
      fills: {},
      skills: [{ name: "handing-in", description: "How your work is handed in for review. Read it before you open a pull request.", body: AUTHOR }],
      listens: [{ id: "unreviewed", every: LOOK_MS, when: unreviewed, then: warnThen }],
      owes: null,
    },
    reviewer: {
      tools: {},
      fills: { "review.work": fill(work, async (tend, _input, owner) => workOf(tend, owner)), "review.post": fill(post, postOf) },
      listens: [{ id: "finished", every: LOOK_MS, when: finished, then: endThen }],
      skills: [],
      owes: "review.post",
    },
    fixer: {
      tools: {},
      fills: {},
      listens: [{ id: "ready", every: READY_LOOK_MS, when: approvedPullRequest, then: readyThen }],
      skills: [],
      owes: null,
    },
  },
  components: {
    flow: [{ id: "flow", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "bound-graph", source: own(FLOW) }],
    head: {
      params: [],
      regions: [
        { id: "flow", title: null, area: { column: 1, row: 1, columns: 12, rows: 1 }, component: "bound-graph", source: own("review-loop.flow") },
        { id: "canvas", title: null, area: { column: 1, row: 2, columns: 8, rows: 1 }, component: "canvas", source: own("garden.canvas") },
        { id: "asks", title: "Needs you", area: { column: 9, row: 2, columns: 4, rows: 1 }, component: "needs-you", source: own("garden.asks") },
        { id: "conversation", title: null, area: { column: 1, row: 3, columns: 12, rows: 1 }, component: "conversation", source: own("garden.conversation") },
      ],
      template: HEAD,
    },
  },
  ended,
})
