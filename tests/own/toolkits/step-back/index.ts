import { decodeWith, defineToolkit, done, getTendy, isRecord, json, list, nullable, outcomeOf, refusal, refused, refusesNothing, stampOf, struct, text, valueOf, whole, type Answer, type GatedCall, type Json, type Outcome, type Tend, type TendyId, type Trouble } from "tend"

export const ROUNDS = "step-back.rounds"

export const LOOK_MS = 15 * 60_000

const ANSWER_WITHIN_MS = 24 * 60 * 60 * 1000

export const ALREADY_IN = "your proposal is in already, and the person is asked about it"

export const heldWords = (link: string, rounds: number): string => `${link} drew a blocking review at ${rounds} commits, so an advisor was started to propose how to step back: your pushes wait until its proposal is in`

const ADVISING = "When you know the design you propose, hand it in with `step-back.propose`, once. The person reads it as a question of the Tendy that holds the pull request: build it here, later, or wider."

const briefOf = (link: string): string => `The review of ${link} keeps asking for changes, commit after commit. Step back from it and propose a better design.`

const quoted = (words: string): string => words.split("\n").map((line) => `> ${line}`).join("\n")

export const proposalTrouble = (name: string, link: string, rounds: number, proposal: string, now: number): Trouble => ({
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

type Stepping = { readonly pull: Pull; readonly rounds: number; readonly advisor: string; readonly proposal: string | null }

const pull = struct<Pull>({ owner: text, repo: text, number: whole, link: text })

const stepping = struct<Stepping>({ pull, rounds: whole, advisor: text, proposal: nullable(text) })

const SETTLED: Outcome = { kind: "settled" }

const NOT_A_TENDY = refused("denied", "step-back is run by the Tendies that carry it and the advisors they start")

const whoOf = (tend: Tend): TendyId | null => (tend.caller.who.kind === "tendy" ? tend.caller.who.tendy : null)

const keyOf = (fixer: TendyId, link: string): string => `${fixer} ${link}`

const steppingIn = (raw: Json | null): Stepping | null => {
  const read = decodeWith(stepping, raw)
  return read.kind === "decoded" ? read.value : null
}

const keptFor = async (tend: Tend, fixer: TendyId): Promise<readonly { readonly key: string; readonly kept: Stepping }[]> => {
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(`${fixer} `))
  const read = await Promise.all(keys.map(async (key) => ({ key, kept: steppingIn(await tend.store.get(key)) })))
  return read.flatMap((one) => (one.kept === null ? [] : [{ key: one.key, kept: one.kept }]))
}

const blockedHeads = (facts: Json): number => {
  const reviews = isRecord(facts) && Array.isArray(facts["reviews"]) ? facts["reviews"] : []
  return new Set(reviews.flatMap((one) => (isRecord(one) && one["state"] === "CHANGES_REQUESTED" && typeof one["head"] === "string" ? [one["head"]] : []))).size
}

const unstepped = async (tend: Tend): Promise<readonly Pull[] | null> => {
  const me = whoOf(tend)
  if (me === null) return null
  const held = valueOf(await tend.call("pr.held", {}), "held", list(pull))
  if (held.kind !== "value") return null
  const stepped = new Set((await keptFor(tend, me)).map((one) => one.kept.pull.link))
  const left = held.value.filter((one) => !stepped.has(one.link))
  return left.length === 0 ? null : left
}

const stepBack = async (tend: Tend, me: TendyId, held: Pull, rounds: number): Promise<Outcome> => {
  const started = valueOf(await tend.startOnce(`advisor for ${held.link}`, "advisor", briefOf(held.link), "inside"), "started", text)
  if (started.kind !== "value") return outcomeOf(started)
  const advisor = started.value as TendyId
  const handed = tend.holds(advisor).includes("advisor") ? done("handed", advisor) : await tend.hand(advisor, "advisor")
  if (handed.kind !== "done") return outcomeOf(handed)
  const kept = await tend.store.put(keyOf(me, held.link), { pull: held, rounds, advisor, proposal: null })
  return kept.kind === "written" ? SETTLED : { kind: "failed", refusal: refusal("unreachable", `step-back could not keep that an advisor was started for ${held.link}`) }
}

const countThen = async (tend: Tend, pulls: readonly Pull[]): Promise<Outcome> => {
  const me = whoOf(tend)
  const most = tend.setting(ROUNDS, whole)
  if (me === null) return SETTLED
  if (most.kind !== "value") return { kind: "failed", refusal: most.refusal }
  for (const held of pulls) {
    const facts = valueOf(await tend.call("pr.view", { owner: held.owner, repo: held.repo, number: held.number }), "facts", json)
    if (facts.kind !== "value") return outcomeOf(facts)
    const rounds = blockedHeads(facts.value)
    const stepped = rounds >= most.value ? await stepBack(tend, me, held, rounds) : SETTLED
    if (stepped.kind !== "settled") return stepped
  }
  return SETTLED
}

const proposed = async (fixer: Tend, key: string, proposal: string | null): Promise<boolean> => {
  const won = { now: false }
  await fixer.store.update(key, (raw) => {
    const now = steppingIn(raw)
    if (now === null || (proposal !== null && now.proposal !== null)) return raw
    won.now = true
    return { ...now, proposal }
  })
  return won.now
}

const propose = async (tend: Tend, proposal: string, fixer: Tend): Promise<Answer> => {
  const me = whoOf(tend)
  const holder = whoOf(fixer)
  if (me === null || holder === null) return NOT_A_TENDY
  const found = (await keptFor(fixer, holder)).find((one) => one.kept.advisor === me)
  if (found === undefined) return refused("gone", "no pull request waits on your proposal")
  if (!(await proposed(fixer, found.key, proposal))) return refused("gone", ALREADY_IN)
  const name = getTendy(fixer.roster(), holder)?.name ?? holder
  const raised = await fixer.trouble([holder], proposalTrouble(name, found.kept.pull.link, found.kept.rounds, proposal, fixer.world.clock.now()))
  if (raised.kind === "refused") {
    await proposed(fixer, found.key, null)
    return raised
  }
  await fixer.end(me, "its proposal is in")
  return done("proposed", found.kept.pull.link)
}

const waiting = async (tend: Tend, call: GatedCall): Promise<Stepping | null> => {
  if (call.gated.kind !== "tool" || call.gated.call !== "push.push" || tend.caller.kind !== "supervisor") return null
  const kept = await keptFor(tend, tend.caller.owner)
  return kept.map((one) => one.kept).find((one) => one.proposal === null && getTendy(tend.roster(), one.advisor as TendyId) !== null) ?? null
}

const ended = async (tend: Tend, tendy: TendyId): Promise<void> => {
  await Promise.all((await keptFor(tend, tendy)).map((one) => tend.store.remove(one.key)))
}

export default defineToolkit({
  id: "step-back",
  name: "Step back",
  settings: [{ id: ROUNDS, label: "Step back once this many commits of a pull request drew a blocking review", default: 3, control: { kind: "count", least: 1, most: 20 }, refuses: refusesNothing }],
  secrets: [],
  tools: {},
  listens: [{ id: "count", every: LOOK_MS, when: unstepped, then: countThen }],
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
  components: {},
  ended,
})
