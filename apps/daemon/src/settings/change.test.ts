import { describe, expect, test } from "bun:test"

import { TendyId, type Answer, type SettingsChange, type View } from "../../../../packages/protocol/src/index"
import { done } from "../../../../packages/tend/src/answers"
import type { Tend } from "../../../../packages/tend/src/tend"
import { changePort, PRESSED_ALREADY, type Changing } from "./change"

const HOME = TendyId.spelled("t-juniper")
const SHED = TendyId.spelled("t-shed")

const SET: SettingsChange = { garden: SHED, changes: [{ id: "automations" as never, value: "on", was: null }] }

type Seen = { readonly drawn: View[]; readonly mailed: string[] }

const pressedOnCard = (seen: Seen): Tend =>
  ({
    caller: { kind: "person", who: { kind: "person" }, role: null, garden: HOME },
    madeBy: { kind: "pressed", pressed: { drawnBy: { kind: "toolkit", toolkit: "settings" } } },
    draw: async (_region: string, view: View) => {
      seen.drawn.push(view)
      return done("drawn", 0)
    },
    mail: async (_to: TendyId, body: string) => {
      seen.mailed.push(body)
      return done("mailed", 0)
    },
  }) as never

const calledByHome = (seen: Seen): Tend => ({ ...(pressedOnCard(seen) as object), caller: { kind: "tendy", who: { kind: "tendy", tendy: HOME }, role: "gardener", garden: HOME }, madeBy: { kind: "called" } }) as never

const held = (): { readonly answer: Promise<Answer>; readonly release: () => void } => {
  const gate = Promise.withResolvers<Answer>()
  return { answer: gate.promise, release: () => gate.resolve(done("changed", ["automations"])) }
}

describe("the card's press, held to the card that was pressed", () => {
  test("a second press of a card while its first still writes is refused once, even when its Tendy's set written at once lands in between, and only one letter goes", async () => {
    const seen: Seen = { drawn: [], mailed: [] }
    const writing = held()
    const changing: Changing = {
      read: async () => done("read", 0),
      check: async () => ({ kind: "checked", critical: false, chosen: [], runs: [] }),
      write: async () => done("changed", []),
      change: async (changer) => (changer.kind === "card" ? writing.answer : done("changed", ["models.release"])),
      byPerson: async () => done("changed", []),
      pressed: async (_input, answer) => ({ view: { kind: "prose", markdown: answer.kind }, letter: answer.kind === "done" ? "written" : "nothing was written" }),
    }
    const port = changePort(() => changing, new Set())
    const first = port(pressedOnCard(seen), SET)
    const between = await port(calledByHome(seen), { garden: SHED, changes: [{ id: "models.release" as never, value: "5", was: null }] })
    const second = port(pressedOnCard(seen), SET)
    writing.release()
    expect([(await first).kind, between.kind, await second]).toEqual(["done", "done", { kind: "refused", refusal: { kind: { kind: "invalid" }, why: PRESSED_ALREADY } }])
    expect(seen.mailed).toEqual(["written"])
  })
})
