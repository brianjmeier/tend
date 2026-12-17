import { decodeWith, defineTool, doneAll, list, nullable, refusal, refused, struct, text, valueOf, whole, type Answer, type Json, type Outcome, type Tend, type TendyId } from "tend"

import { client } from "../github/client"
import { alive, callerOf } from "../pr/tender"
import { AT_ANY_HEAD, foundOf, type FindingShown } from "../pr/reading"
import { fresh } from "../pr/reads"
import { ticketsOfPull } from "../tickets/word"
import { allFollows, changed, unreadable, withSource, type Follow, type Ticket } from "./kept"

export const SCRIBE_ROLE = "scribe"

export const SCRIBE_CLAIM_MS = 60_000

export const TICKETS_AT_MOST = 10

export const SCRIBE_BRIEF = "Write the tickets for the follow-ups people left on pull requests, one source at a time: read the next with `follow-ups.next`, and keep what you write with `follow-ups.write`."

export const moreLetter = (count: number): string => `${count === 1 ? "One more source waits" : `${count} more sources wait`} for tickets. Read each with \`follow-ups.next\`, and keep its tickets with \`follow-ups.write\`.`

const SETTLED: Outcome = { kind: "settled" }

const SCRIBING = "scribe "

type Shown = { readonly link: string; readonly source: string; readonly follows: string | null; readonly by: string; readonly where: string }

type Scribing = { readonly scribe: string | null; readonly starting: number | null; readonly told: readonly string[]; readonly shown: Shown | null }

const scribing = struct<Scribing>({
  scribe: nullable(text),
  starting: nullable(whole),
  told: list(text),
  shown: nullable(struct<Shown>({ link: text, source: text, follows: nullable(text), by: text, where: text })),
})

const FRESH: Scribing = { scribe: null, starting: null, told: [], shown: null }

export const scribingKey = (garden: string): string => `${SCRIBING}${garden}`

const scribingIn = (raw: Json | null): Scribing | null => {
  const read = decodeWith(scribing, raw)
  return read.kind === "decoded" ? read.value : null
}

const NOT_A_SCRIBE = refused("denied", "follow-ups are written by the Scribe a garden's Fixers started for them")

const NOTHING_YOURS = "no follow-ups are yours to write"

const notShown = (source: string, shown: Shown | null): string =>
  `${source} is not the source follow-ups.next last showed you${shown === null ? ", and it has shown you none" : `, ${shown.source}`}: write only for that one, and read the next with follow-ups.next`

const NO_WORDS = "each ticket has a title and a description: write both, or keep an empty list when there is nothing to file"

const TOO_MANY = `at most ${TICKETS_AT_MOST} tickets come from one source: keep the ones that stand on their own`

type Mine = { readonly key: string; readonly garden: string; readonly kept: Scribing }

const mineOf = async (tend: Tend, me: TendyId): Promise<Mine | null> => {
  const keys = (await tend.store.keys()).filter((key) => key.startsWith(SCRIBING))
  const read = await Promise.all(keys.map(async (key) => ({ key, kept: scribingIn(await tend.store.get(key)) })))
  const found = read.find((one) => one.kept !== null && one.kept.scribe === me)
  return found === undefined || found.kept === null ? null : { key: found.key, garden: found.key.slice(SCRIBING.length), kept: found.kept }
}

const keptAt = async (tend: Tend, key: string, move: (now: Scribing) => Scribing): Promise<boolean> => {
  const written = await tend.store.update(key, (raw) => {
    const now = scribingIn(raw)
    return now === null ? raw : move(now)
  })
  return written.kind === "written"
}

const UNKEPT = refused("unreachable", "the call ended before follow-ups could keep what it showed you; call it again")

type Waiting = { readonly follow: Follow; readonly source: string }

export const waitingIn = (all: readonly Follow[], garden: string): readonly Waiting[] =>
  all.filter((one) => one.garden === garden).flatMap((follow) => follow.sources.filter((one) => one.stage.kind === "words").map((one) => ({ follow, source: one.source })))

type Next = { readonly kind: "next"; readonly one: Waiting; readonly shown: FindingShown; readonly follows: string | null } | { readonly kind: "none" } | { readonly kind: "refused"; readonly answer: Answer }

const nextOf = async (tend: Tend, waiting: readonly Waiting[], unread: Answer | null): Promise<Next> => {
  const one = waiting[0]
  if (one === undefined) return unread === null ? { kind: "none" } : { kind: "refused", answer: unread }
  const link = one.follow.pull.link
  const found = await fresh(client(tend), one.follow.pull)
  if (found.kind !== "found") {
    const why = unreadable(found.why)
    const kept = await changed(tend, link, (now) => (now === null || now.waits === why ? "same" : { ...now, waits: why }))
    if (kept === "unkept") return { kind: "refused", answer: UNKEPT }
    return nextOf(tend, waiting.filter((each) => each.follow.pull.link !== link), unread ?? refused(found.refusing, found.why))
  }
  const words = foundOf(found.facts, AT_ANY_HEAD, one.source)
  if (words !== null) return { kind: "next", one, shown: words.shown, follows: ticketsOfPull(found.facts)[0] ?? null }
  const gone = await changed(tend, link, (now) => (now === null ? "same" : withSource(now, one.source, (each) => (each.stage.kind === "words" ? null : each))))
  return gone === "unkept" ? { kind: "refused", answer: UNKEPT } : nextOf(tend, waiting.slice(1), unread)
}

const next = async (tend: Tend): Promise<Answer> => {
  const me = callerOf(tend)
  if (me === null) return NOT_A_SCRIBE
  const mine = await mineOf(tend, me)
  if (mine === null) return refused("gone", NOTHING_YOURS)
  const waiting = waitingIn(await allFollows(tend), mine.garden)
  const found = await nextOf(tend, waiting, null)
  if (found.kind === "refused") return found.answer
  if (found.kind === "none") {
    const cleared = await keptAt(tend, mine.key, (now) => ({ ...now, shown: null }))
    return cleared ? doneAll({ pull: null, ticket: null, source: null, waiting: 0 }) : UNKEPT
  }
  const shown: Shown = { link: found.one.follow.pull.link, source: found.one.source, follows: found.follows, by: found.shown.by, where: found.shown.where }
  if (!(await keptAt(tend, mine.key, (now) => ({ ...now, shown })))) return UNKEPT
  const left = waitingIn(await allFollows(tend), mine.garden).length
  return doneAll({ pull: shown.link, ticket: found.follows, source: found.shown, waiting: left })
}

type Writing = { readonly source: string; readonly tickets: readonly { readonly title: string; readonly description: string }[] }

const writtenWrong = (input: Writing): string | null => {
  if (input.tickets.length > TICKETS_AT_MOST) return TOO_MANY
  return input.tickets.some((one) => one.title.trim() === "" || one.description.trim() === "") ? NO_WORDS : null
}

const write = async (tend: Tend, input: Writing): Promise<Answer> => {
  const me = callerOf(tend)
  if (me === null) return NOT_A_SCRIBE
  const mine = await mineOf(tend, me)
  if (mine === null) return refused("gone", NOTHING_YOURS)
  const shown = mine.kept.shown
  if (shown === null || shown.source !== input.source) return refused("invalid", notShown(input.source, shown))
  const wrong = writtenWrong(input)
  if (wrong !== null) return refused("invalid", wrong)
  const tickets: readonly Ticket[] = input.tickets.map((one) => ({ title: one.title.trim(), description: one.description.trim(), filed: null, replied: false, noted: false, answered: { kind: "unasked" } }))
  const kept = await changed(tend, shown.link, (now) =>
    now !== null && now.sources.some((one) => one.source === shown.source && one.stage.kind === "words")
      ? withSource(now, shown.source, (one) => ({ ...one, stage: { kind: "written", from: { by: shown.by, where: shown.where }, follows: shown.follows, tickets } }))
      : "same",
  )
  if (kept === "unkept") return UNKEPT
  if (!(await keptAt(tend, mine.key, (now) => ({ ...now, shown: null })))) return UNKEPT
  const left = waitingIn(await allFollows(tend), mine.garden).length
  return doneAll({ kept: kept === "changed" ? tickets.length : 0, waiting: left })
}

type Claim = "start" | "tell" | "wait"

const claimOf = (tend: Tend, was: Scribing, now: number): { readonly claim: Claim; readonly next: Scribing } => {
  if (alive(tend, was.scribe)) return { claim: "tell", next: was }
  if (was.starting !== null && now - was.starting < SCRIBE_CLAIM_MS) return { claim: "wait", next: was }
  return { claim: "start", next: { ...FRESH, starting: now } }
}

const failed = (why: string): Outcome => ({ kind: "failed", refusal: refusal("unreachable", why) })

const told = async (tend: Tend, key: string, scribe: TendyId, waiting: readonly string[], kept: Scribing): Promise<Outcome> => {
  const untold = waiting.filter((one) => !kept.told.includes(one))
  if (untold.length === 0) return SETTLED
  const mailed = await tend.mail(scribe, moreLetter(untold.length))
  if (mailed.kind === "refused") return { kind: "failed", refusal: mailed.refusal }
  return (await keptAt(tend, key, (now) => ({ ...now, told: [...now.told.filter((one) => waiting.includes(one)), ...untold] }))) ? SETTLED : failed("follow-ups could not keep which sources its Scribe was told of")
}

const started = async (tend: Tend, key: string, garden: TendyId, starting: number, waiting: readonly string[]): Promise<Outcome> => {
  const start = await tend.start({ role: SCRIBE_ROLE, parent: garden, name: null, brief: SCRIBE_BRIEF, machine: null, route: null, repository: null, once: `scribe of ${garden} from ${starting}`, reads: { kind: "tip" }, tells: "nobody" })
  const scribe = valueOf(start, "started", text)
  if (scribe.kind !== "value") return { kind: "failed", refusal: start.kind === "refused" ? start.refusal : refusal("unreachable", "the start answered no Tendy") }
  return (await keptAt(tend, key, (now) => ({ ...now, scribe: scribe.value, starting: null, told: [...waiting] }))) ? SETTLED : failed(`a Scribe started, and follow-ups could not keep that it did: it is taken up again ${SCRIBE_CLAIM_MS / 1000} seconds after it started`)
}

export const scribed = async (tend: Tend, garden: TendyId, all: readonly Follow[]): Promise<Outcome> => {
  const key = scribingKey(garden)
  const waiting = waitingIn(all, garden).map((one) => `${one.follow.pull.link} ${one.source}`)
  if (waiting.length === 0) return SETTLED
  const now = tend.world.clock.now()
  const claim: { taken: Claim; kept: Scribing } = { taken: "wait", kept: FRESH }
  const written = await tend.store.update(key, (raw) => {
    const was = claimOf(tend, scribingIn(raw) ?? FRESH, now)
    claim.taken = was.claim
    claim.kept = was.next
    return was.next
  })
  if (written.kind !== "written") return failed("follow-ups could not keep who writes the tickets of its follow-ups")
  if (claim.taken === "wait") return SETTLED
  if (claim.taken === "tell") return told(tend, key, claim.kept.scribe as TendyId, waiting, claim.kept)
  return started(tend, key, garden, now, waiting)
}

const NEXT_SAYS = "The next source of follow-ups that waits for its tickets: the pull request, the ticket it is for (null when it names none), and the source: who wrote it, where, and their words, whether they were cut, and how many wait. source is null when nothing waits."

const WRITE_SAYS = `Keeps the tickets you wrote for the source follow-ups.next last showed you: each with a title and a description, at most ${TICKETS_AT_MOST}. An empty list says there is nothing to file. Tend files them, links them and asks the person whether to start them.`

export const scribeTools = {
  next: defineTool({ says: NEXT_SAYS, input: {}, onlyReads: true, call: (tend) => next(tend) }),
  write: defineTool({
    says: WRITE_SAYS,
    input: { source: "string", tickets: { type: "array", items: { type: "object", properties: { title: "string", description: "string" } } } },
    onlyReads: false,
    call: (tend, input) => write(tend, input),
  }),
}
