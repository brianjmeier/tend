import type { Answer, Json, TendyId } from "../../../../packages/protocol/src/index"
import { done } from "../../../../packages/tend/src/answers"
import type { ToolkitId } from "../../../../packages/tend/src/ids"
import type { Offered, OfferedOption } from "../../../../packages/tend/src/offer"
import type { Choice, Source } from "./index"

export type ToolkitOffers = {
  offer(toolkit: ToolkitId, tendy: TendyId, choices: readonly Offered[]): Promise<Answer>
  readonly source: Source
}

export type ToolkitOffersOptions = {
  readonly press: (garden: TendyId, call: string, input: Json) => Promise<Answer>
  readonly changed: (tendy: TendyId) => Promise<void>
}

const sameChoices = (left: readonly Offered[], right: readonly Offered[]): boolean => JSON.stringify(left) === JSON.stringify(right)

export const toolkitOffers = ({ press, changed }: ToolkitOffersOptions): ToolkitOffers => {
  const held = new Map<TendyId, ReadonlyMap<ToolkitId, readonly Offered[]>>()

  const heldOf = (tendy: TendyId): ReadonlyMap<ToolkitId, readonly Offered[]> => held.get(tendy) ?? new Map()

  const kept = (tendy: TendyId, toolkit: ToolkitId, choices: readonly Offered[]): void => {
    const next = new Map(heldOf(tendy))
    if (choices.length === 0) next.delete(toolkit)
    else next.set(toolkit, choices)
    if (next.size === 0) held.delete(tendy)
    else held.set(tendy, next)
  }

  const offer = async (toolkit: ToolkitId, tendy: TendyId, choices: readonly Offered[]): Promise<Answer> => {
    if (sameChoices(heldOf(tendy).get(toolkit) ?? [], choices)) return done("offered", choices.length)
    kept(tendy, toolkit, choices)
    await changed(tendy)
    return done("offered", choices.length)
  }

  const answered = (tendy: TendyId, toolkit: ToolkitId, choice: Offered): void =>
    kept(
      tendy,
      toolkit,
      (heldOf(tendy).get(toolkit) ?? []).filter((one) => one !== choice),
    )

  const ran = async (tendy: TendyId, option: OfferedOption): Promise<Answer> => (option.call === null ? done("kept", option.label) : press(tendy, option.call.tool, option.call.input))

  const choiceOf = (tendy: TendyId, toolkit: ToolkitId, choice: Offered): Choice => ({
    question: choice.question,
    yes: { label: choice.yes.label, consequence: choice.yes.consequence },
    no: { label: choice.no.label, consequence: choice.no.consequence },
    decide: async (yes) => {
      const answer = await ran(tendy, yes ? choice.yes : choice.no)
      if (answer.kind !== "refused") answered(tendy, toolkit, choice)
      return answer
    },
  })

  const source: Source = async (tendy) => [...heldOf(tendy)].flatMap(([toolkit, choices]) => choices.map((choice) => choiceOf(tendy, toolkit, choice)))

  return { offer, source }
}
