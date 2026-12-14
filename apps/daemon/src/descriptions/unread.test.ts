import { expect, test } from "bun:test"

import { KIT_DESCRIBER, refusedIn } from "../../../../packages/kit/src/index"
import { done } from "../../../../packages/tend/src/answers"
import { TendyId, type Answer } from "../../../../packages/protocol/src/index"
import { startingBoard } from "../../../../packages/protocol/test-support/garden-boards"
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake"
import type { Place } from "../boards/index"
import { partKey } from "../runtime/stores"
import { openWriter, type Writer } from "../state/index"
import { descriptions, type Descriptions } from "./index"

const FERN = TendyId.spelled("t-fern")
const REED = TendyId.spelled("t-reed")
const SAGE = TendyId.spelled("t-sage")
const MOSS = TendyId.spelled("t-moss")

const FIVE_FIELDS = ['root = Stack("stack", [plan])', 'plan = Graph("Plan", [["a", "Cut", "", "", ""], ["b", "Ship", "", "", ""]], [])'].join("\n")

const READS = 'root = Stack("stack", [Text("Fine")])'

const placeOf = (tendy: TendyId): Place => {
  if (tendy === SAGE) return { kind: "ended", name: "Sage" }
  return { kind: "here", name: tendy === FERN ? "Fern" : tendy === REED ? "Reed" : "Moss", starter: startingBoard("garden") }
}

type Told = { readonly tendy: TendyId; readonly words: string; readonly key: string | null }

const opened = async (): Promise<{ readonly describing: Descriptions; readonly writer: Writer; readonly told: Told[] }> => {
  const fake = fakeWorld(FAKE_START)
  const answer = await openWriter(fake.world, "/tend/state", "the unread descriptions test")
  if (answer.kind !== "opened") throw new Error(JSON.stringify(answer))
  const told: Told[] = []
  const describing = descriptions({
    describer: KIT_DESCRIBER,
    unread: refusedIn,
    writer: answer.writer,
    place: placeOf,
    touched: () => {},
    tell: async (tendy, words, key): Promise<Answer> => {
      told.push({ tendy, words, key })
      return done("told", tendy)
    },
    template: () => FIVE_FIELDS,
    kept: () => [],
  })
  return { describing, writer: answer.writer, told }
}

const kept = (writer: Writer, tendy: TendyId, text: string) => writer.commit(() => new Map([[partKey(["descriptions", tendy]), { kind: "described", text, kit: 7 }]]))

test("a Tendy whose kept description no longer reads is told what to write again, with the rule said once and each node it breaks", async () => {
  const { describing, writer, told } = await opened()
  await kept(writer, FERN, FIVE_FIELDS)
  await describing.unreadTold([FERN])
  const [one] = told
  expect([told.length, one?.tendy]).toEqual([1, FERN])
  expect(one?.words.split("a node is written").length).toBe(2)
  expect([one?.words.includes('["a","Cut","","",""]'), one?.words.includes('["b","Ship","","",""]'), one?.words.includes("board.describe")]).toEqual([true, true, true])
})

test("told again for the same description, the Tendy is told the same words under the same key, so the mail is sent once", async () => {
  const { describing, writer, told } = await opened()
  await kept(writer, FERN, FIVE_FIELDS)
  await describing.unreadTold([FERN])
  await describing.unreadTold([FERN])
  const [first, again] = told
  expect([first?.key !== null, first?.key === again?.key, first?.words === again?.words]).toEqual([true, true, true])
})

test("each Tendy is told under its own key, and a description broken another way is told under another", async () => {
  const { describing, writer, told } = await opened()
  await kept(writer, FERN, FIVE_FIELDS)
  await kept(writer, REED, FIVE_FIELDS)
  await describing.unreadTold([FERN, REED])
  await kept(writer, FERN, 'root = Stack("stack", [Gauge("x")])')
  await describing.unreadTold([FERN])
  expect(new Set(told.map((one) => one.key)).size).toBe(3)
})

test("a description that reads, a template never written, and an ended Tendy are not told", async () => {
  const { describing, writer, told } = await opened()
  await kept(writer, REED, READS)
  await kept(writer, SAGE, FIVE_FIELDS)
  await describing.unreadTold([REED, SAGE, MOSS])
  expect(told).toEqual([])
})
