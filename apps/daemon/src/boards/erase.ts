import type { Answer, Erased, Hand, TendyId } from "../../../../packages/protocol/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import type { Describing } from "../../../../packages/tend/src/describe"
import { erasedWords, type Erasing } from "../../../../packages/tend/src/erase"
import type { Roster } from "../../../../packages/tend/src/ports"
import type { Draws } from "../draws/index"
import type { Boards } from "./index"

export type EraserOptions = {
  readonly describe: (tendy: TendyId, describing: Describing) => Promise<Answer>
  readonly boards: Pick<Boards, "remove">
  readonly draws: Pick<Draws, "erase">
  readonly roster: () => Roster
  readonly note: (tendy: TendyId, words: string) => Promise<void>
}

export type Eraser = (tendy: TendyId, card: Erased, by: Hand) => Promise<Answer>

export const eraser = ({ describe, boards, draws, roster, note }: EraserOptions): Eraser => {
  const erasing = async (tendy: TendyId, card: Erased): Promise<Erasing> => {
    if (card.kind === "note") {
      const answer = await describe(tendy, { kind: "unnote", name: card.name })
      return answer.kind === "done" ? { kind: "erased", what: { kind: "note", name: card.name } } : { kind: "refused", answer }
    }
    const unfilled = await draws.erase(tendy, card.region)
    if (unfilled.kind === "refused") return unfilled
    if (unfilled.kind === "erased") return { kind: "erased", what: { kind: "drawn", region: card.region } }
    const removed = await boards.remove(tendy, card.region)
    return removed.kind === "changed" ? { kind: "erased", what: { kind: "region", region: card.region } } : { kind: "refused", answer: refused("invalid", removed.reasons.join(" ")) }
  }
  return async (tendy, card, by) => {
    const erased = await erasing(tendy, card)
    if (erased.kind === "refused") return erased.answer
    await note(tendy, erasedWords(roster(), by, erased.what))
    return done("erased", tendy)
  }
}
