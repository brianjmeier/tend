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
  resume(): Promise<void>
  answering(ask: Ask, labels: readonly string[]): Promise<Refusal | null>
  clearing(ask: Ask): void
}

export const PROPOSALS_KEY = "proposals"

export const PROPOSED_CONTEXT = "Nothing proposed here is done until you answer."

export const SHOWN_CHANGED = "What you answered changed since it was shown, so nothing was done: the card now shows it as it stands"

export const CLEARED_TOLD = (questions: readonly string[]): string => ["The person cleared your proposals without answering, so each is dropped and nothing of it was done:", ...questions.map((one) => `- ${one}`)].join("\n")

const ANSWER_WITHIN_MS = 24 * 60 * 60 * 1000

const optionOf = (offer: Offer): AskOption => ({ ...offer, lean: false, whole: null })

const questionOf = (choice: Choice): RaisedQuestion => ({ question: choice.question, options: [optionOf(choice.yes), optionOf(choice.no)], several: false })

const said = (question: RaisedQuestion): string => JSON.stringify([question.question, question.options.map((one) => [one.label, one.consequence])])

const isShown = (choices: readonly Choice[], ask: Ask): boolean => choices.map((one) => said(questionOf(one))).join("\n") === ask.questions.map(said).join("\n")

export const openProposals = (options: ProposalsOptions): Proposals => {
  const { sources, report } = options
  let chain: Promise<unknown> = Promise.resolve()

  const choicesOf = async (tendy: TendyId): Promise<readonly Choice[]> => (await Promise.all(sources.map((source) => source(tendy)))).flat()

  const troubleOf = (choices: readonly Choice[]): Trouble => ({
    key: PROPOSALS_KEY,
    holdsUp: "nothing: these wait for your yes",
    context: PROPOSED_CONTEXT,
    questions: choices.map(questionOf),
    wait: { kind: "blocks" },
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

  const decided = async (choices: readonly Choice[], labels: readonly string[]): Promise<Refusal | null> => {
    for (const [at, choice] of choices.entries()) {
      const done = await choice.decide(labels[at] === choice.yes.label)
      if (done.kind === "refused") return done.refusal
    }
    return null
  }

  const answering = async (ask: Ask, labels: readonly string[]): Promise<Refusal | null> => {
    const choices = await choicesOf(ask.from)
    const refused = isShown(choices, ask) ? await decided(choices, labels) : refusal("invalid", SHOWN_CHANGED)
    later(ask.from)
    return refused
  }

  const dropped = async (ask: Ask): Promise<void> => {
    const choices = await choicesOf(ask.from)
    await decided(choices, [])
    await options.tell(ask.from, CLEARED_TOLD(choices.map((one) => one.question)))
    await changed(ask.from)
  }

  const clearing = (ask: Ask): void => {
    void dropped(ask).catch((error: unknown) => report(`the proposals of ${ask.from} were not dropped when the person cleared them`, error))
  }

  const resume = async (): Promise<void> => {
    for (const tendy of options.tendies()) await changed(tendy)
  }

  return { changed, resume, answering, clearing }
}
