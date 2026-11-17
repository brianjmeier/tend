import {
  ask as askCodec,
  AskId,
  at as atCodec,
  closest,
  decodeWith,
  flag,
  hand as handCodec,
  list,
  struct,
  text,
  union,
  whole,
  type Answer,
  type Answered,
  type Answering,
  type Ask,
  type At,
  type Hand,
  type Json,
  type Refusal,
  type TendyId,
} from "../../../../packages/protocol/src/index"
import { done, queued, refusal, refused } from "../../../../packages/tend/src/answers"
import { getTendy, type Roster, type TendyLookup } from "../../../../packages/tend/src/ports"
import type { World } from "../../../../packages/world/src/index"
import type { Report } from "../scope/task"
import { parsePartKey, type Doc, type PartKey, type Writer } from "../state/index"

export const ASKS_KEPT = 100

export type AsksOptions = {
  readonly world: Pick<World, "clock" | "ids">
  readonly writer: Writer
  readonly lookup: Pick<TendyLookup, "get" | "watch">
  readonly mail: (from: Hand, to: TendyId, body: string, key: string) => Promise<Answer>
  readonly touched: () => void
  readonly report: Report
  readonly life: AbortSignal
}

export type AnswerRead = { readonly kind: "answered"; readonly answered: Answered } | { readonly kind: "refused"; readonly refusal: Refusal }

export type Waiting = { readonly ask: AskId; readonly since: At }

export type Asks = {
  raise(by: Hand, ask: Ask): Promise<Answer>
  answer(answering: Answering): Promise<AnswerRead>
  undo(ask: AskId): Promise<Refusal>
  withdraw(by: Hand, ask: AskId, why: string): Promise<Answer>
  close(by: Hand, ask: AskId, why: string, answeredElsewhere: string | null): Promise<Answer>
  open(): readonly Ask[]
  belongsTo(ask: AskId): TendyId | null
  waiting(tendy: TendyId): Waiting | null
  resume(): void
  stop(): Promise<void>
}

export type OpenedAsks = { readonly kind: "opened"; readonly asks: Asks } | { readonly kind: "refused"; readonly why: string }

type Letter = { readonly from: Hand; readonly key: string; readonly body: string; readonly handed: boolean }

type State =
  | { readonly kind: "open" }
  | { readonly kind: "answered"; readonly at: At; readonly values: readonly string[]; readonly order: number; readonly letter: Letter }
  | { readonly kind: "withdrawn"; readonly at: At; readonly why: string; readonly order: number }
  | { readonly kind: "closed"; readonly at: At; readonly why: string; readonly closer: string; readonly order: number; readonly letter: Letter }
  | { readonly kind: "ended"; readonly at: At; readonly order: number }

type Settled = Exclude<State, { readonly kind: "open" }>

type Part = { readonly n: number; readonly asker: string; readonly ask: Ask; readonly state: State }

const letterCodec = struct<Letter>({ from: handCodec, key: text, body: text, handed: flag })

const stateCodec = union<State>({
  open: {},
  answered: { at: atCodec, values: list(text), order: whole, letter: letterCodec },
  withdrawn: { at: atCodec, why: text, order: whole },
  closed: { at: atCodec, why: text, closer: text, order: whole, letter: letterCodec },
  ended: { at: atCodec, order: whole },
})

const partCodec = struct<Part>({ n: whole, asker: text, ask: askCodec, state: stateCodec })

const PREFIX = "asks/"

const TEND: Hand = { kind: "tend" }

const keyOf = (id: AskId): PartKey => {
  const key = parsePartKey(`${PREFIX}${id}`)
  if (typeof key !== "string") throw new Error(`${id} cannot be kept on the state document`)
  return key
}

const orderOf = (part: Part): number => (part.state.kind === "open" ? 0 : part.state.order)

const asJson = (part: Part): Json => part as unknown as Json

const partsOf = (doc: Doc): readonly Part[] =>
  doc
    .keys()
    .filter((key) => key.startsWith(PREFIX))
    .map((key) => {
      const read = decodeWith(partCodec, doc.part(key))
      if (read.kind === "refused") throw new Error(`${key} does not read as an ask: ${read.why}`)
      return read.value
    })

const header = (tag: string, ask: Ask): string => `[${tag}] ${ask.id} — asked ${ask.raisedAt.slice(11, 16)} UTC, while: ${ask.context}`

const assumed = (ask: Ask): readonly string[] => (ask.wait.kind === "assumption" ? [`You went on assuming: ${ask.wait.assumption}.`] : [])

const answerBody = (ask: Ask, values: readonly string[]): string =>
  [
    header("tend answer", ask),
    ...ask.questions.map((one, index) => `${index + 1}. ${one.question} → ${values[index]}`),
    ...assumed(ask),
    ...(ask.wait.kind === "assumption" ? ["Check the work since then that relied on this, redo what the answer changes, and say what changed."] : []),
  ].join("\n")

const closeBody = (ask: Ask, closer: string, why: string, elsewhere: string | null): string =>
  [header("closed ask", ask), `Closed by ${closer}: ${why}`, ...(elsewhere === null ? [] : [`Answered elsewhere: ${elsewhere}`]), ...assumed(ask)].join("\n")

const settledWords = (part: Part, settled: Settled): string => {
  const id = part.ask.id
  if (settled.kind === "answered") return `${id} was answered at ${settled.at}, and the answer has gone to ${part.asker}`
  if (settled.kind === "withdrawn") return `${id} was withdrawn by ${part.asker}: ${settled.why}`
  if (settled.kind === "closed") return `${id} was closed by ${settled.closer}: ${settled.why}`
  return `${id} was closed when ${part.asker}, which asked it, ended`
}

const valuesRefusal = (ask: Ask, values: readonly string[]): string | null => {
  const count = ask.questions.length
  if (values.length !== count) return `${ask.id} asks ${count} question${count === 1 ? "" : "s"}, so it takes ${count} value${count === 1 ? "" : "s"}, not ${values.length}`
  const wrong = ask.questions.find((one, index) => !one.options.some((option) => option.label === values[index]))
  if (wrong === undefined) return null
  const labels = wrong.options.map((option) => option.label)
  const offered = labels.length < 2 ? labels.join("") : `${labels.slice(0, -1).join(", ")} or ${labels.at(-1)}`
  return `${JSON.stringify(values[ask.questions.indexOf(wrong)])} is not an answer to ${JSON.stringify(wrong.question)}: answer ${offered}`
}

export const openAsks = async (options: AsksOptions): Promise<OpenedAsks> => {
  const { world, writer, lookup, mail, touched, report, life } = options
  const parts = new Map<AskId, Part>()
  try {
    partsOf(writer.doc()).forEach((part) => parts.set(part.ask.id, part))
  } catch (error) {
    return { kind: "refused", why: error instanceof Error ? error.message : String(error) }
  }
  const sending = new Set<Promise<void>>()
  let chain: Promise<unknown> = Promise.resolve()

  const at = (): At => new Date(world.clock.now()).toISOString()

  const serial = <T>(work: () => Promise<T>): Promise<T> => {
    const next = chain.then(work)
    chain = next.catch(() => undefined)
    return next
  }

  const keep = async (changed: readonly Part[]): Promise<void> => {
    const others = [...parts.values()].filter((part) => !changed.some((one) => one.ask.id === part.ask.id))
    const all = [...others, ...changed]
    const settled = all.filter((part) => part.state.kind !== "open").sort((a, b) => orderOf(b) - orderOf(a))
    const dropped = settled.slice(ASKS_KEPT)
    await writer.commit(() => new Map<PartKey, Json | null>([...changed.map((part) => [keyOf(part.ask.id), asJson(part)] as const), ...dropped.map((part) => [keyOf(part.ask.id), null] as const)]))
    changed.forEach((part) => parts.set(part.ask.id, part))
    dropped.forEach((part) => parts.delete(part.ask.id))
    touched()
  }

  const nextOrder = (): number => Math.max(0, ...[...parts.values()].map(orderOf)) + 1

  const letterOf = (part: Part): Letter | null => (part.state.kind === "answered" || part.state.kind === "closed" ? part.state.letter : null)

  const handed = (id: AskId): Promise<void> =>
    serial(async () => {
      const part = parts.get(id)
      if (part === undefined) return
      const state = part.state
      if (state.kind !== "answered" && state.kind !== "closed") return
      await keep([{ ...part, state: { ...state, letter: { ...state.letter, handed: true } } }])
    })

  const send = (part: Part): void => {
    const letter = letterOf(part)
    if (letter === null || letter.handed) return
    const sent = mail(letter.from, part.ask.from, letter.body, letter.key)
      .then(() => handed(part.ask.id))
      .catch((error: unknown) => report(`the answer to ${part.ask.id} was not handed to mail`, error))
    sending.add(sent)
    void sent.finally(() => sending.delete(sent)).catch(() => undefined)
  }

  const found = (id: AskId): Part | Refusal => {
    const part = parts.get(id)
    if (part !== undefined) return part
    return refusal({ kind: "unknown", closest: closest(id, [...parts.keys()]) }, `no ask ${id} was raised`)
  }

  const isPart = (seen: Part | Refusal): seen is Part => "ask" in seen

  const settle = async (part: Part, state: Settled): Promise<Part> => {
    const next: Part = { ...part, state }
    await keep([next])
    return next
  }

  const raise = (by: Hand, ask: Ask): Promise<Answer> =>
    serial(async () => {
      if (by.kind !== "tendy") return refused("denied", "an ask is raised by a Tendy, as its own")
      const asker = lookup.get(by.tendy)
      if (asker === null) return refused("gone", `${by.tendy} is not on the roster, so nothing would hear the answer`)
      const id = AskId.spelled(`ask-${world.ids.mint()}`)
      const n = Math.max(0, ...[...parts.values()].map((part) => part.n)) + 1
      await keep([{ n, asker: asker.name, ask: { ...ask, id, from: by.tendy, raisedAt: at() }, state: { kind: "open" } }])
      return queued("the person to answer", { kind: "asks", asks: [id] })
    })

  const answer = (answering: Answering): Promise<AnswerRead> =>
    serial(async () => {
      const seen = found(answering.ask)
      if (!isPart(seen)) return { kind: "refused", refusal: seen }
      if (seen.state.kind !== "open") return { kind: "refused", refusal: refusal("gone", settledWords(seen, seen.state)) }
      const wrong = valuesRefusal(seen.ask, answering.values)
      if (wrong !== null) return { kind: "refused", refusal: refusal("invalid", wrong) }
      const now = at()
      const letter: Letter = { from: TEND, key: `ask-answer-${seen.ask.id}`, body: answerBody(seen.ask, answering.values), handed: false }
      send(await settle(seen, { kind: "answered", at: now, values: answering.values, order: nextOrder(), letter }))
      return { kind: "answered", answered: { ask: seen.ask.id, by: "person", at: now, values: answering.values, undoUntil: now } }
    })

  const undo = (id: AskId): Promise<Refusal> =>
    serial(async () => {
      const seen = found(id)
      if (!isPart(seen)) return seen
      if (seen.state.kind === "answered") return refusal("gone", `the answer has already gone to ${seen.asker}`)
      if (seen.state.kind !== "open") return refusal("gone", settledWords(seen, seen.state))
      return refusal("invalid", `${id} has no answer to take back`)
    })

  const withdrawNow = async (part: Part, why: string): Promise<Answer> => {
    await settle(part, { kind: "withdrawn", at: at(), why, order: nextOrder() })
    return done("withdrawn", part.ask.id)
  }

  const isRaiser = (part: Part, by: Hand): boolean => by.kind === "tendy" && by.tendy === part.ask.from

  const settledOrOpen = (id: AskId): Part | Answer => {
    const seen = found(id)
    if (!isPart(seen)) return { kind: "refused", refusal: seen }
    if (seen.state.kind !== "open") return refused("gone", settledWords(seen, seen.state))
    return seen
  }

  const isOpenPart = (seen: Part | Answer): seen is Part => "ask" in seen

  const withdraw = (by: Hand, id: AskId, why: string): Promise<Answer> =>
    serial(async () => {
      const seen = settledOrOpen(id)
      if (!isOpenPart(seen)) return seen
      if (!isRaiser(seen, by)) return refused("denied", `${id} is ${seen.asker}'s to withdraw; another Tendy closes it, saying why`)
      return withdrawNow(seen, why)
    })

  const close = (by: Hand, id: AskId, why: string, elsewhere: string | null): Promise<Answer> =>
    serial(async () => {
      const seen = settledOrOpen(id)
      if (!isOpenPart(seen)) return seen
      if (isRaiser(seen, by)) return withdrawNow(seen, why)
      if (by.kind !== "tendy") return refused("denied", `${id} is closed by a Tendy, in its own hand, or withdrawn by ${seen.asker}`)
      if (why.trim() === "") return refused("invalid", `closing ${seen.asker}'s ask needs a why: say what made it stale or where it was answered`)
      const closer = lookup.get(by.tendy)?.name ?? by.tendy
      const letter: Letter = { from: by, key: `ask-closed-${id}`, body: closeBody(seen.ask, closer, why, elsewhere), handed: false }
      send(await settle(seen, { kind: "closed", at: at(), why, closer, order: nextOrder(), letter }))
      return done("closed", id)
    })

  const openParts = (): Part[] => [...parts.values()].filter((part) => part.state.kind === "open").sort((a, b) => a.n - b.n)

  const left = (roster: Roster): void => {
    const gone = openParts().filter((part) => getTendy(roster, part.ask.from) === null)
    if (gone.length === 0) return
    void serial(async () => {
      const still = gone.filter((part) => parts.get(part.ask.id)?.state.kind === "open")
      if (still.length === 0) return
      const now = at()
      const first = nextOrder()
      await keep(still.map((part, index) => ({ ...part, state: { kind: "ended", at: now, order: first + index } })))
    }).catch((error: unknown) => report("the asks of a Tendy that ended were not closed", error))
  }

  lookup.watch(left, life)

  return {
    kind: "opened",
    asks: {
      raise,
      answer,
      undo,
      withdraw,
      close,
      open: () => openParts().map((part) => part.ask),
      belongsTo: (id) => parts.get(id)?.ask.from ?? null,
      waiting: (tendy) => {
        const first = openParts().find((part) => part.ask.from === tendy && part.ask.wait.kind === "blocks")
        return first === undefined ? null : { ask: first.ask.id, since: first.ask.raisedAt }
      },
      resume: () => parts.forEach(send),
      stop: async () => {
        await Promise.allSettled([...sending])
        await chain
      },
    },
  }
}
