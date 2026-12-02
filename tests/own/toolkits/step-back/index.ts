import { actsFor, decodeWith, defineToolkit, done, flag, getTendy, isRecord, json, list, nullable, outcomeOf, refusal, refused, refusesNothing, stampOf, struct, text, valueOf, whole, type Answer, type Ending, type GatedCall, type Json, type Outcome, type Tend, type TendyId, type Trouble } from "tend"

export const ROUNDS = "step-back.rounds"

export const LOOK_MS = 15 * 60_000

const ANSWER_WITHIN_MS = 24 * 60 * 60 * 1000

export const EMPTY_PROPOSAL = "a proposal says the design you propose: this one is empty, so nothing is handed in"

export const ALREADY_IN = "your proposal is in already, and the person is asked about it"

export const heldWords = (link: string, rounds: number): string => `${link} drew a blocking review at ${rounds} commits, so an advisor was started to propose how to step back: your pushes wait until its proposal is in and put to the person`

export const EMPTY_REASON = "a reason says why, in terms of the findings: this one is empty, so nothing is answered and your pushes still wait"

export const NOTHING_TO_CONSIDER = "no pull request of yours waits on this answer: you are asked when one is counted, by a letter that names it"

export const unwaitedWords = (link: string, waiting: readonly string[]): string => `${link} does not wait on this answer; ${waiting.join(" and ")} does: give its link as it stands in the letter`

export const consideringWords = (link: string, rounds: number): string => `${link} drew a blocking review at ${rounds} commits, so your pushes wait until you answer with \`step-back.consider\`: step back or carry on, and why`

export const letterOf = (link: string, rounds: number, again: number): string =>
  [
    `${link} has drawn a blocking review on ${rounds} of its commits. That is all that was counted: a count cannot tell one kind of finding made again and again from findings that have nothing in common. You read the findings, so you judge which this is.`,
    "Answer once with `step-back.consider`, giving the pull request's link, your choice and why in terms of the findings. Your pushes wait until you answer.",
    "- step back: an advisor is started to propose a design that would end this kind of finding, the person is asked where that design goes, and your pushes wait until then.",
    `- carry on: your pushes go through at once, and your reason is shown on your board for the person to read. You are asked again only if ${again} commits draw a blocking review.`,
  ].join("\n")

export const noteNameOf = (pulled: Pull): string => ["carried", "on", ...`${pulled.owner} ${pulled.repo} ${pulled.number}`.toLowerCase().split(/[^a-z0-9]+/)].filter((word) => word !== "").join("-")

export const releasedLetter = (link: string, note: string): string => `${link} is no longer yours, so the note \`${note}\` on your board, about carrying on with it, is done: take it off with \`board.unnote\`.`

const ADVISING ="When you know the design you propose, hand it in with `step-back.propose`, once. The person reads it as a question of the Tendy that holds the pull request: build it here, later, or wider."

const briefOf = (link: string): string => `The review of ${link} keeps asking for changes, commit after commit. Step back from it and propose a better design.`

const quoted = (words: string): string => words.split("\n").map((line) => `> ${line}`).join("\n")

export const proposalTrouble = (name: string, link: string, rounds: number, proposal: string, now: number): Trouble => ({
  key: "step-back-proposal",
  holdsUp: `${link}, which waits on where the design goes`,
  context: `${link}, which ${name} holds, drew a blocking review at ${rounds} commits. An advisor read it and proposes:\n\n${quoted(proposal)}`,
  questions: [
    {
      question: `Where should ${name} take the advisor's design?`,
      options: [
        { label: "Here", consequence: `${name} builds the design on ${link} before it fixes anything more.`, lean: true, whole: null },
        { label: "Later", consequence: `${name} lands ${link} as it is, and the design is work of its own after it.`, lean: false, whole: null },
        { label: "Wider", consequence: "The design reaches past this pull request, and you take it up across the work it touches.", lean: false, whole: null },
      ],
      several: false,
      ownWords: "shown",
    },
  ],
  wait: { kind: "blocks" },
  answerBy: stampOf(now + ANSWER_WITHIN_MS),
  field: { kind: "choice" },
})

type Pull = { readonly owner: string; readonly repo: string; readonly number: number; readonly link: string }

type Stepping = { readonly pull: Pull; readonly rounds: number; readonly advisor: string | null; readonly proposal: string | null; readonly asked: boolean }

type Kept = { readonly key: string; readonly kept: Stepping }

type Work = { readonly kind: "count"; readonly pull: Pull } | { readonly kind: "advise"; readonly at: Kept } | { readonly kind: "hand"; readonly at: Kept; readonly advisor: TendyId } | { readonly kind: "ask"; readonly at: Kept }

const pull = struct<Pull>({ owner: text, repo: text, number: whole, link: text })

const stepping = struct<Stepping>({ pull, rounds: whole, advisor: nullable(text), proposal: nullable(text), asked: flag })

const SETTLED: Outcome = { kind: "settled" }

const UNKEPT: Outcome = { kind: "failed", refusal: refusal("unreachable", "step-back could not keep what it did, so it does it again on its next look") }

const NOT_A_TENDY = refused("denied", "step-back is run by the Tendies that carry it and the advisors they start")

const whoOf = (tend: Tend): TendyId | null => (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null)

const keyOf = (fixer: TendyId, link: string): string => `${fixer} ${link}`

const steppingIn = (raw: Json | null): Stepping | null => {
  const read = decodeWith(stepping, raw)
  return read.kind === "decoded" ? read.value : null
}

const keptFor = async (tend: Tend, fixer: TendyId): Promise<readonly Kept[]> => {
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(`${fixer} `))
  const read = await Promise.all(keys.map(async (key) => ({ key, kept: steppingIn(await tend.store.get(key)) })))
  return read.flatMap((one) => (one.kept === null ? [] : [{ key: one.key, kept: one.kept }]))
}

const blockedHeads = (facts: Json): number => {
  const reviews = isRecord(facts) && Array.isArray(facts["reviews"]) ? facts["reviews"] : []
  return new Set(reviews.flatMap((one) => (isRecord(one) && one["state"] === "CHANGES_REQUESTED" && typeof one["head"] === "string" ? [one["head"]] : []))).size
}

const alive = (tend: Tend, tendy: string | null): tendy is TendyId => tendy !== null && getTendy(tend.roster(), tendy as TendyId) !== null

const workOf = (tend: Tend, at: Kept): readonly Work[] => {
  if (at.kept.proposal !== null) return at.kept.asked ? [] : [{ kind: "ask", at }]
  const advisor = at.kept.advisor
  if (!alive(tend, advisor)) return [{ kind: "advise", at }]
  return tend.holds(advisor).includes("advisor") ? [] : [{ kind: "hand", at, advisor }]
}

const looking = async (tend: Tend): Promise<readonly Work[] | null> => {
  const me = whoOf(tend)
  if (me === null) return null
  const held = valueOf(await tend.call("pr.held", {}), "held", list(pull))
  const kept = await keptFor(tend, me)
  const stepped = new Set(kept.map((one) => one.kept.pull.link))
  const counts = (held.kind === "value" ? held.value : []).filter((one) => !stepped.has(one.link)).map((one): Work => ({ kind: "count", pull: one }))
  const work = [...counts, ...kept.flatMap((one) => workOf(tend, one))]
  return work.length === 0 ? null : work
}

const startKey = (stepping: Stepping): string => (stepping.advisor === null ? `advisor for ${stepping.pull.link}` : `advisor for ${stepping.pull.link} after ${stepping.advisor}`)

const unstarted = (answer: Answer, link: string, key: string): Outcome => {
  if (answer.kind !== "refused") return outcomeOf(answer)
  return { kind: "failed", refusal: { ...answer.refusal, why: `the push of ${link} stays held, and its advisor did not start under the key ${key}: ${answer.refusal.why}` } }
}

const advised = async (tend: Tend, at: Kept): Promise<Outcome> => {
  const key = startKey(at.kept)
  const answer = await tend.startHanded({ role: "advisor", parent: actsFor(tend.caller), name: null, brief: briefOf(at.kept.pull.link), machine: null, route: null, once: key, from: "brief" }, ["advisor"])
  const started = valueOf(answer, "started", text)
  if (started.kind !== "value") return unstarted(answer, at.kept.pull.link, key)
  const before = at.kept.advisor
  const filled = await tend.store.update(at.key, (raw) => {
    const now = steppingIn(raw)
    return now === null || now.advisor !== before || now.proposal !== null ? raw : { ...now, advisor: started.value }
  })
  return filled.kind === "written" ? SETTLED : UNKEPT
}

const holdThenAdvise = async (tend: Tend, key: string, pulled: Pull, rounds: number): Promise<Outcome> => {
  const hold: Stepping = { pull: pulled, rounds, advisor: null, proposal: null, asked: false }
  const kept = await tend.store.put(key, hold)
  return kept.kind === "written" ? advised(tend, { key, kept: hold }) : UNKEPT
}

const counted = async (tend: Tend, me: TendyId, pulled: Pull): Promise<Outcome> => {
  const most = tend.setting(ROUNDS, whole)
  if (most.kind !== "value") return { kind: "failed", refusal: most.refusal }
  const facts = valueOf(await tend.call("pr.view", { owner: pulled.owner, repo: pulled.repo, number: pulled.number }), "facts", json)
  if (facts.kind !== "value") return outcomeOf(facts)
  const rounds = blockedHeads(facts.value)
  return rounds >= most.value ? holdThenAdvise(tend, keyOf(me, pulled.link), pulled, rounds) : SETTLED
}

const asked = async (tend: Tend, me: TendyId, at: Kept, proposal: string): Promise<Outcome> => {
  const name = getTendy(tend.roster(), me)?.name ?? me
  const raised = await tend.trouble([me], proposalTrouble(name, at.kept.pull.link, at.kept.rounds, proposal, tend.world.clock.now()))
  if (raised.kind === "refused") return outcomeOf(raised)
  const marked = await tend.store.update(at.key, (raw) => {
    const now = steppingIn(raw)
    return now === null ? raw : { ...now, asked: true }
  })
  return marked.kind === "written" ? SETTLED : UNKEPT
}

const handed = async (tend: Tend, advisor: TendyId): Promise<Outcome> => outcomeOf(await tend.hand(advisor, "advisor"))

const worked = (tend: Tend, me: TendyId, work: Work): Promise<Outcome> => {
  if (work.kind === "count") return counted(tend, me, work.pull)
  if (work.kind === "advise") return advised(tend, work.at)
  if (work.kind === "hand") return handed(tend, work.advisor)
  return asked(tend, me, work.at, work.at.kept.proposal ?? "")
}

const lookThen = async (tend: Tend, all: readonly Work[]): Promise<Outcome> => {
  const me = whoOf(tend)
  if (me === null) return SETTLED
  const outcomes: Outcome[] = []
  for (const work of all) outcomes.push(await worked(tend, me, work))
  return outcomes.find((one) => one.kind !== "settled") ?? SETTLED
}

const proposed = async (fixer: Tend, key: string, proposal: string): Promise<boolean> => {
  const won = { now: false }
  await fixer.store.update(key, (raw) => {
    const now = steppingIn(raw)
    if (now === null || now.proposal !== null) return raw
    won.now = true
    return { ...now, proposal }
  })
  return won.now
}

const propose = async (tend: Tend, proposal: string, fixer: Tend): Promise<Answer> => {
  const me = whoOf(tend)
  const holder = whoOf(fixer)
  if (me === null || holder === null) return NOT_A_TENDY
  if (proposal.trim() === "") return refused("invalid", EMPTY_PROPOSAL)
  const found = (await keptFor(fixer, holder)).find((one) => one.kept.advisor === me)
  if (found === undefined) return refused("gone", "no pull request waits on your proposal")
  if (!(await proposed(fixer, found.key, proposal))) return refused("gone", ALREADY_IN)
  await fixer.end(me, "its proposal is in")
  return done("proposed", found.kept.pull.link)
}

const waiting = async (tend: Tend, call: GatedCall): Promise<Stepping | null> => {
  if (call.gated.kind !== "tool" || call.gated.call !== "push.push" || tend.caller.kind !== "supervisor") return null
  return (await keptFor(tend, tend.caller.owner)).map((one) => one.kept).find((one) => !one.asked) ?? null
}

const ended = async (tend: Tend, { tendy }: Ending): Promise<void> => {
  await Promise.all((await keptFor(tend, tendy)).map((one) => tend.store.remove(one.key)))
}

export default defineToolkit({
  id: "step-back",
  name: "Step back",
  settings: [{ id: ROUNDS, label: "Step back once this many commits of a pull request drew a blocking review", default: 3, control: { kind: "count", least: 1, most: 20 }, refuses: refusesNothing }],
  secrets: [],
  tools: {},
  listens: [{ id: "look", every: LOOK_MS, when: looking, then: lookThen }],
  publishes: {},
  base: false,
  supervises: {
    covers: "owner",
    supervisors: [{ id: "pushes", when: waiting, then: async (_tend, _call, held) => ({ kind: "refuse", reason: heldWords(held.pull.link, held.rounds), stands: "while what it read is so" }) }],
    helpers: [],
  },
  parts: {
    advisor: {
      tools: {
        propose: {
          says: "Hands in your proposal: the design that would end the kind of finding the pull request's review keeps making, and how far it reaches.",
          input: { proposal: "string" },
          onlyReads: false,
          call: (tend, input, fixer) => propose(tend, String(input.proposal), fixer),
        },
      },
      fills: {},
      listens: [],
      skills: [{ name: "stepping-back", description: "How your proposal is handed in. Read it before you start.", body: ADVISING }],
      owes: "step-back.propose",
    },
  },
  skills: [],
  components: {},
  ended,
})
