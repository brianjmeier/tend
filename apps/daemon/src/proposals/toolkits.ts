import type { Answer, Json, TendyId } from "../../../../packages/protocol/src/index"
import { done } from "../../../../packages/tend/src/answers"
import type { ToolkitId } from "../../../../packages/tend/src/ids"
import type { Offered, OfferedOption } from "../../../../packages/tend/src/offer"
import { decidedBy, type Choice, type Source } from "./index"

export type ToolkitOffers = {
  offer(toolkit: ToolkitId, tendy: TendyId, choices: readonly Offered[]): Promise<Answer>
  offered(toolkit: ToolkitId, tendy: TendyId): readonly Offered[]
  readonly source: Source
}

export type ToolkitOffersOptions = {
  readonly pick: (garden: TendyId, toolkit: ToolkitId, call: string, input: Json) => Promise<Answer>
  readonly alive: (tendy: TendyId) => boolean
  readonly changed: (tendy: TendyId) => Promise<void>
}

const sameAs = (one: Offered | readonly Offered[], other: Offered | readonly Offered[]): boolean => JSON.stringify(one) === JSON.stringify(other)

export const toolkitOffers = ({ pick, alive, changed }: ToolkitOffersOptions): ToolkitOffers => {
  const held = new Map<TendyId, ReadonlyMap<ToolkitId, readonly Offered[]>>()

  const heldOf = (tendy: TendyId): ReadonlyMap<ToolkitId, readonly Offered[]> => held.get(tendy) ?? new Map()

  const offered = (toolkit: ToolkitId, tendy: TendyId): readonly Offered[] => heldOf(tendy).get(toolkit) ?? []

  const kept = (tendy: TendyId, toolkit: ToolkitId, choices: readonly Offered[]): void => {
    const next = new Map(heldOf(tendy))
    if (choices.length === 0) next.delete(toolkit)
    else next.set(toolkit, choices)
    if (next.size === 0) held.delete(tendy)
    else held.set(tendy, next)
  }

  const offer = async (toolkit: ToolkitId, tendy: TendyId, choices: readonly Offered[]): Promise<Answer> => {
    if (sameAs(offered(toolkit, tendy), choices)) return done("offered", choices.length)
    kept(tendy, toolkit, choices)
    await changed(tendy)
    return done("offered", choices.length)
  }

  const answered = (tendy: TendyId, toolkit: ToolkitId, choice: Offered): void =>
    kept(
      tendy,
      toolkit,
      offered(toolkit, tendy).filter((one) => !sameAs(one, choice)),
    )

  const ran = async (tendy: TendyId, toolkit: ToolkitId, option: OfferedOption): Promise<Answer> => {
    if (!alive(tendy)) return done("ended", tendy)
    return option.call === null ? done("kept", option.label) : pick(tendy, toolkit, option.call.tool, option.call.input)
  }

  const choiceOf = (tendy: TendyId, toolkit: ToolkitId, choice: Offered): Choice => ({
    question: choice.question,
    yes: { label: choice.yes.label, consequence: choice.yes.consequence },
    no: { label: choice.no.label, consequence: choice.no.consequence },
    tells: false,
    settings: null,
    decide: async (yes) => {
      const answer = await ran(tendy, toolkit, yes ? choice.yes : choice.no)
      if (answer.kind !== "refused") answered(tendy, toolkit, choice)
      return decidedBy(answer)
    },
  })

  const source: Source = async (tendy) => [...heldOf(tendy)].flatMap(([toolkit, choices]) => choices.map((choice) => choiceOf(tendy, toolkit, choice)))

  return { offer, offered, source }
}
