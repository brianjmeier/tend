import type { Answer, Ask, AskOption, RaisedQuestion, Refusal, TendyId } from "../../../../packages/protocol/src/index"
import { refusal } from "../../../../packages/tend/src/answers"
import type { Trouble } from "../../../../packages/tend/src/owing"
import { stampOf, type Clock } from "../../../../packages/world/src/index"
import type { Asks } from "../asks/index"
import type { Report } from "../scope/task"

export type Offer = Omit<AskOption, "lean" | "whole">

export type Choice = { readonly question: string; readonly yes: Offer; readonly no: Offer; readonly decide: (yes: boolean) => Promise<Answer> }

export type Source = (tendy: TendyId) => Promise<readonly Choice[]>

export type ProposalsOptions = {
  readonly sources: readonly Source[]
  readonly asks: () => Pick<Asks, "stateAs"> | null
  readonly tendies: () => readonly TendyId[]
  readonly tell: (tendy: TendyId, words: string) => Promise<void>
  readonly clock: Pick<Clock, "now">
  readonly report: Report
}

export type Proposals = {
  changed(tendy: TendyId): Promise<void>
  later(tendy: TendyId): void
  resume(): Promise<void>
  answering(ask: Ask, labels: readonly string[]): Promise<Refusal | null>
  clearing(ask: Ask): void
  ended(ask: Ask): void
}

export const PROPOSALS_KEY = "proposals"

export const SHOWN_CHANGED = "What you answered changed since it was shown, so nothing was done: the card now shows it as it stands"

const listed = (lines: readonly string[]): readonly string[] => lines.map((one) => `- ${one}`)

export const CLEARED_TOLD = (dropped: readonly string[], kept: readonly string[]): string =>
  [
    "The person cleared your proposals without answering.",
    ...(dropped.length === 0 ? [] : ["Each of these is dropped, and nothing of it was done:", ...listed(dropped)]),
    ...(kept.length === 0 ? [] : ["Each of these could not be dropped, so it waits on the card again:", ...listed(kept)]),
  ].join("\n")

export const DONE_BEFORE_REFUSED = (done: readonly string[], why: string): string =>
  [`The person answered your proposals, and this much was done before one was refused (${why}); the rest waits on the card again:`, ...listed(done)].join("\n")

const ANSWER_WITHIN_MS = 24 * 60 * 60 * 1000

const optionOf = (offer: Offer): AskOption => ({ ...offer, lean: false, whole: null })

const questionOf = (choice: Choice): RaisedQuestion => ({ question: choice.question, options: [optionOf(choice.yes), optionOf(choice.no)], several: false })

const said = (question: RaisedQuestion): string => JSON.stringify([question.question, question.options.map((one) => [one.label, one.consequence])])

const headOf = (choice: Choice): string => choice.question.split("\n")[0] ?? choice.question

const isShown = (choices: readonly Choice[], ask: Ask): boolean => choices.map((one) => said(questionOf(one))).join("\n") === ask.questions.map(said).join("\n")

export const openProposals = (options: ProposalsOptions): Proposals => {
  const { sources, report } = options
  let chain: Promise<unknown> = Promise.resolve()

  const choicesOf = async (tendy: TendyId): Promise<readonly Choice[]> => (await Promise.all(sources.map((source) => source(tendy)))).flat()

  const troubleOf = (choices: readonly Choice[]): Trouble => ({
    key: PROPOSALS_KEY,
    holdsUp: null,
    context: "",
    questions: choices.map(questionOf),
    wait: { kind: "nothing" },
    answerBy: stampOf(options.clock.now() + ANSWER_WITHIN_MS),
    field: { kind: "choice" },
  })

  const stated = async (tendy: TendyId): Promise<void> => {
    const asks = options.asks()
    if (asks === null) return
    const choices = await choicesOf(tendy)
    await asks.stateAs(tendy, PROPOSALS_KEY, choices.length === 0 ? null : troubleOf(choices), "proposal")
  }

  const changed = (tendy: TendyId): Promise<void> => {
    const next = chain.then(() => stated(tendy))
    chain = next.catch(() => undefined)
    return next
  }

  const later = (tendy: TendyId): void => {
    void changed(tendy).catch((error: unknown) => report(`the proposals of ${tendy} were not stated again`, error))
  }

  type Decided = { readonly done: readonly string[]; readonly refusal: Refusal | null }

  const decided = async (choices: readonly Choice[], labels: readonly string[]): Promise<Decided> => {
    const done: string[] = []
    for (const [at, choice] of choices.entries()) {
      const label = labels[at] ?? choice.no.label
      const answer = await choice.decide(label === choice.yes.label)
      if (answer.kind === "refused") return { done, refusal: answer.refusal }
      done.push(`${headOf(choice)} → ${label}`)
    }
    return { done, refusal: null }
  }

  const answering = async (ask: Ask, labels: readonly string[]): Promise<Refusal | null> => {
    const choices = await choicesOf(ask.from)
    if (!isShown(choices, ask)) {
      later(ask.from)
      return refusal("invalid", SHOWN_CHANGED)
    }
    const { done, refusal: refused } = await decided(choices, labels)
    if (refused !== null && done.length > 0) void options.tell(ask.from, DONE_BEFORE_REFUSED(done, refused.why)).catch((error: unknown) => report(`${ask.from} was not told what of its proposals was done`, error))
    later(ask.from)
    return refused
  }

  type Dropped = { readonly dropped: readonly string[]; readonly kept: readonly string[] }

  const dropEach = async (tendy: TendyId): Promise<Dropped> => {
    const dropped: string[] = []
    const kept: string[] = []
    for (const choice of await choicesOf(tendy)) {
      const answer = await choice.decide(false)
      if (answer.kind === "refused") kept.push(`${headOf(choice)} (${answer.refusal.why})`)
      else dropped.push(headOf(choice))
    }
    return { dropped, kept }
  }

  const dropped = async (ask: Ask): Promise<void> => {
    const { dropped, kept } = await dropEach(ask.from)
    if (dropped.length + kept.length > 0) await options.tell(ask.from, CLEARED_TOLD(dropped, kept))
    await changed(ask.from)
  }

  const clearing = (ask: Ask): void => {
    void dropped(ask).catch((error: unknown) => report(`the proposals of ${ask.from} were not dropped when the person cleared them`, error))
  }

  const ended = (ask: Ask): void => {
    const drop = async (): Promise<void> => {
      const { kept } = await dropEach(ask.from)
      if (kept.length > 0) throw new Error(kept.join("; "))
    }
    void drop().catch((error: unknown) => report(`the proposals of ${ask.from}, which ended, were not dropped`, error))
  }

  const resume = async (): Promise<void> => {
    for (const tendy of options.tendies()) await changed(tendy)
  }

  return { changed, later, resume, answering, clearing, ended }
}
