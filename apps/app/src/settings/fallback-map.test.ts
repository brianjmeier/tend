import { describe, expect, test } from "bun:test"

import { CardId, LadderName, ProgramName, type AccountCondition, type Place } from "../../../../packages/protocol/src/index"
import { accountConditions, restoredWords, restoreSentence, tidy, type ShownAccounts } from "./fallback-map"

const id = (one: string): CardId => CardId.spelled(one)
const at = (x: number, y: number): Place => ({ x, y })
const account = (one: string) => ({ id: id(one), program: ProgramName.spelled("claude"), credential: { kind: "own" } as const, serves: [{ kind: "default" } as const], restore: true, at: at(400, 400) })
const line = (from: string, on: AccountCondition, to: string) => ({ from: id(from), on, to: id(to) })

const TEN: ShownAccounts = {
  kind: "accounts",
  name: LadderName.spelled("ten"),
  applies: { kind: "everything" },
  start: id("c1"),
  cards: Array.from({ length: 10 }, (_, at) => account(`c${at + 1}`)),
  lines: [line("c1", "weekly", "c2"), line("c1", "five-hour", "c3"), line("c2", "budget", "c4"), line("c3", "overloaded", "c4"), line("c4", "any-refusal", "c5")],
}

describe("a map tidied", () => {
  test("gives every card a place of its own, a row for each step from the start whatever its number, each row centred, the cards no line touches in a row after", () => {
    const places = tidy(TEN, () => 0).cards.map((one) => `${one.id} ${one.at.x},${one.at.y}`)
    expect(places).toEqual(["c1 416,0", "c2 312,160", "c3 520,160", "c4 416,320", "c5 416,480", "c6 0,640", "c7 208,640", "c8 416,640", "c9 624,640", "c10 832,640"])
  })

  test("spaces a row's cards by card width, a lane for lines, and the next card's room on its left", () => {
    const places = tidy(TEN, (one) => (one === id("c3") ? 112 : 0)).cards.map((one) => `${one.id} ${one.at.x},${one.at.y}`)
    expect(places.slice(1, 3)).toEqual(["c2 256,160", "c3 576,160"])
  })
})

describe("an account card's restore mark", () => {
  test("is worded from its own lines out, each once; lines that restore at once or say nothing new add no words, and a card with none says free again", () => {
    expect(["c1", "c3", "c4", "c5"].map((one) => restoredWords(TEN, id(one)))).toEqual([["Weekly limit restored", "5h limit restored"], ["Free again"], ["Free again"], ["Free again"]])
  })

  test("reads as a sentence: the restored limits joined by or, or once free again", () => {
    expect([restoreSentence(["Weekly limit restored", "Budget reset"]), restoreSentence(["Free again"])]).toEqual(["Back here on Weekly limit restored or Budget reset", "Back here once free again"])
  })
})

describe("the conditions offered on an account card", () => {
  test("are the limits its program reports, then every other condition", () => {
    expect([accountConditions("pi"), accountConditions("my-own-agent")]).toEqual([
      ["budget", "usage", "rate-limited", "overloaded", "server-error", "signed-out", "warned", "any-refusal"],
      ["rate-limited", "overloaded", "server-error", "signed-out", "warned", "any-refusal"],
    ])
  })
})
