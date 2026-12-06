import { expect, test } from "bun:test"

import { CORE_SOURCES, TendyId, type Region } from "../../../../packages/protocol/src/index"
import { startingBoard } from "../../../../packages/protocol/test-support/garden-boards"
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake"
import { boards, shownBoard, type Boards } from "../boards/index"
import { drawnIn, forgotten } from "../draws/index"
import { openWriter, type Writer } from "../state/index"
import { regionsProposed, WENT_WITH_EARLIER } from "./boards"

const HOME = TendyId.spelled("t-home")
const FERN = TendyId.spelled("t-fern")
const REED = TendyId.spelled("t-reed")
const HOME_BOARD = { kind: "tendy", tendy: HOME } as const
const STARTER = startingBoard("home")

const running: Region = { id: "running", title: "Always running", area: { column: 1, row: 2, columns: 12, rows: 1 }, component: "always-running", source: { name: "garden.running", params: {} } }
const queue: Region = { id: "queue", title: "Queue", area: { column: 1, row: 3, columns: 12, rows: 1 }, component: "tendies", source: { name: "garden.tendies", params: {} } }
const notes: Region = { id: "notes", title: "Notes", area: { column: 1, row: 6, columns: 4, rows: 1 }, component: "tendies", source: { name: "garden.tendies", params: {} } }

const opened = async (): Promise<{ readonly layouts: Boards; readonly writer: Writer }> => {
  const fake = fakeWorld(FAKE_START)
  const answer = await openWriter({ files: fake.files, clock: fake.clock }, "/tend/state", "the region proposals test")
  if (answer.kind !== "opened") throw new Error(JSON.stringify(answer))
  const layouts = boards({
    writer: answer.writer,
    world: fake.world,
    root: () => HOME,
    place: (tendy) => (tendy === HOME ? { kind: "here", name: "Home", starter: STARTER } : { kind: "unknown" }),
    catalogue: () => ({ sources: CORE_SOURCES, components: {} }),
    touched: () => {},
    forget: forgotten,
    drawnIn,
    proposed: () => {},
  })
  return { layouts, writer: answer.writer }
}

const proposed = async (layouts: Boards, edit: unknown, by: TendyId): Promise<void> => {
  const answer = await layouts.propose(HOME_BOARD, edit as never, { kind: "tendy", tendy: by })
  if (answer.kind !== "proposed") throw new Error(answer.reasons.join(" "))
}

const sourceOf = (layouts: Boards) => regionsProposed(layouts, () => [{ id: HOME, name: "Home" }])

test("each region a Tendy proposed is one question in its own verb, naming the region, the board and where it stands, its moves named under it, and another Tendy's proposals are not its", async () => {
  const { layouts } = await opened()
  await proposed(layouts, { kind: "add", region: running }, FERN)
  await proposed(layouts, { kind: "add", region: queue }, REED)
  await proposed(layouts, { kind: "move", region: "running", area: { column: 1, row: 3, columns: 12, rows: 1 } }, FERN)
  await proposed(layouts, { kind: "add", region: notes }, FERN)
  const choices = await sourceOf(layouts)(FERN)
  expect(choices.map((one) => [one.question, one.yes.label, one.no.label])).toEqual([
    ["Add “Always running” to Home's board?\nUnder “Gardens” and “Needs you”.", "Add", "Drop"],
    ["Move “Always running” on Home's board?\nUnder “Gardens” and “Needs you”.\nIt moves “Queue” down.", "Move", "Leave it"],
    ["Add “Notes” to Home's board?\nUnder “Queue”.", "Add", "Drop"],
  ])
})

test("a Keep after a Drop of the proposal it builds on is refused in words that say it applied only after it, and a Drop of it is done, since it went already", async () => {
  const { layouts, writer } = await opened()
  await proposed(layouts, { kind: "add", region: running }, FERN)
  await proposed(layouts, { kind: "move", region: "running", area: { column: 1, row: 3, columns: 12, rows: 1 } }, FERN)
  const [add, move] = await sourceOf(layouts)(FERN)
  const dropped = await add!.decide(false)
  const kept = await move!.decide(true)
  const droppedToo = await move!.decide(false)
  expect([dropped.kind, kept, droppedToo.kind, shownBoard(writer.doc(), HOME, STARTER).proposals]).toEqual(["done", { kind: "refused", refusal: { kind: { kind: "invalid" }, why: WENT_WITH_EARLIER("Always running") } }, "done", []] as never)
})

test("a Keep of a proposal while one before it still waits is refused in the board's words that it applies only after those", async () => {
  const { layouts } = await opened()
  await proposed(layouts, { kind: "add", region: running }, REED)
  await proposed(layouts, { kind: "move", region: "running", area: { column: 1, row: 3, columns: 12, rows: 1 } }, FERN)
  const [move] = await sourceOf(layouts)(FERN)
  const kept = await move!.decide(true)
  expect(kept.kind === "refused" ? kept.refusal.why : kept.kind).toContain("applies only after the proposals waiting before it")
})
