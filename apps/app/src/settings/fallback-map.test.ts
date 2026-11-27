import { describe, expect, test } from "bun:test"

import { CardId, LadderName, ProgramName, type AccountCondition, type Place } from "../../../../packages/protocol/src/index"
import { accountConditions, restoreSentence, tidy, type ShownAccounts } from "./fallback-map"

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
    expect(places).toEqual(["c1 528,0", "c2 392,160", "c3 656,160", "c4 528,320", "c5 528,480", "c6 0,640", "c7 264,640", "c8 528,640", "c9 792,640", "c10 1056,640"])
  })

  test("spaces a row's cards by card width, a lane for lines, and the next card's room on its left", () => {
    const places = tidy(TEN, (one) => (one === id("c3") ? 112 : 0)).cards.map((one) => `${one.id} ${one.at.x},${one.at.y}`)
    expect(places.slice(1, 3)).toEqual(["c2 336,160", "c3 712,160"])
  })
})

describe("an account card's restore mark", () => {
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
