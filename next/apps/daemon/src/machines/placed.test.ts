import { afterEach, describe, expect, test } from "bun:test"

import { RoleId, TendyId, type Json } from "../../../../packages/protocol/src/index"
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake"
import type { MachineId, World } from "../../../../packages/world/src/index"
import { partKey } from "../runtime/stores"
import { openWriter, type Writer } from "../state/index"
import { placedOn, type Placed, type PlacedTendy } from "./placed"

const devbox = "devbox" as MachineId
const reported: string[] = []
const report = (what: string, error: unknown): void => { reported.push(`${what}: ${error instanceof Error ? error.message : String(error)}`) }

afterEach(() => {
  expect(reported).toEqual([])
  reported.length = 0
})

const BUILDER = RoleId.spelled("builder")
const FIXER = RoleId.spelled("fixer")
const SAFETY = RoleId.spelled("safety")
const WATCH = RoleId.spelled("watch")
const GARDEN = TendyId.spelled("t-garden")
const OTHER = TendyId.spelled("t-other")
const FAR = TendyId.spelled("t-far")

const PLACED: PlacedTendy = { tendy: FAR, machine: devbox, role: BUILDER, parent: GARDEN, supervisors: [SAFETY] }

const DIR = "/home/state"

type Bench = { readonly placed: Placed; readonly writer: Writer; readonly touches: () => number; failNext(): void }

const writerOn = async (world: World): Promise<Writer> => {
  const opened = await openWriter(world, DIR, "the placed test", [])
  if (opened.kind !== "opened") throw new Error(opened.kind)
  return opened.writer
}

const bench = async (world: World): Promise<Bench> => {
  const opened = await writerOn(world)
  let failing = false
  const writer: Writer = {
    ...opened,
    commit: async (change) => {
      if (!failing) return opened.commit(change)
      failing = false
      throw new Error("the disk is full")
    },
  }
  let touches = 0
  const placed = placedOn({ writer, report, touched: () => { touches += 1 } })
  return { placed, writer, touches: () => touches, failNext: () => { failing = true } }
}

describe("Home's note of each Tendy it placed on another machine", () => {
  test("a Tendy noted reads back as noted, and one never noted reads as none", async () => {
    const b = await bench(fakeWorld(FAKE_START).world)
    await b.placed.note(PLACED)
    expect([b.placed.of(FAR), b.placed.of(OTHER), b.touches()]).toEqual([PLACED, null, 1])
    await b.writer.close()
  })

  test("a role change takes the new role and adds the new role's own supervisors to the picks it had, once each", async () => {
    const b = await bench(fakeWorld(FAKE_START).world)
    await b.placed.note(PLACED)
    const changed = await b.placed.change(FAR, { kind: "role", role: FIXER, supervisedBy: [WATCH, SAFETY] })
    expect([changed, b.placed.of(FAR)]).toEqual([{ ...PLACED, role: FIXER, supervisors: [SAFETY, WATCH] }, { ...PLACED, role: FIXER, supervisors: [SAFETY, WATCH] }])
    await b.writer.close()
  })

  test("a new parent changes the parent alone", async () => {
    const b = await bench(fakeWorld(FAKE_START).world)
    await b.placed.note(PLACED)
    await b.placed.change(FAR, { kind: "parent", parent: OTHER })
    expect(b.placed.of(FAR)).toEqual({ ...PLACED, parent: OTHER })
    await b.writer.close()
  })

  test("a pick replaces the picks, once each, and an empty pick leaves none", async () => {
    const b = await bench(fakeWorld(FAKE_START).world)
    await b.placed.note(PLACED)
    await b.placed.change(FAR, { kind: "supervisors", supervisors: [WATCH, WATCH, SAFETY] })
    const picked = b.placed.of(FAR)
    await b.placed.change(FAR, { kind: "supervisors", supervisors: [] })
    expect([picked, b.placed.of(FAR)]).toEqual([{ ...PLACED, supervisors: [WATCH, SAFETY] }, { ...PLACED, supervisors: [] }])
    await b.writer.close()
  })

  test("a change to a Tendy Home never noted writes nothing and answers none", async () => {
    const b = await bench(fakeWorld(FAKE_START).world)
    const changed = await b.placed.change(FAR, { kind: "parent", parent: OTHER })
    expect([changed, b.placed.of(FAR), b.touches()]).toEqual([null, null, 0])
    await b.writer.close()
  })

  test("notes are kept across a reopened state document", async () => {
    const { world } = fakeWorld(FAKE_START)
    const first = await bench(world)
    await first.placed.note(PLACED)
    await first.placed.change(FAR, { kind: "role", role: FIXER, supervisedBy: [] })
    await first.writer.close()
    const again = await bench(world)
    expect(again.placed.of(FAR)).toEqual({ ...PLACED, role: FIXER })
    await again.writer.close()
  })

  test("a write that fails is thrown to the caller, and the note stays as it was", async () => {
    const b = await bench(fakeWorld(FAKE_START).world)
    b.failNext()
    const noting = await b.placed.note(PLACED).then(() => "kept", (error: unknown) => (error as Error).message)
    await b.placed.note(PLACED)
    b.failNext()
    const changing = await b.placed.change(FAR, { kind: "parent", parent: OTHER }).then(() => "kept", (error: unknown) => (error as Error).message)
    expect([noting, changing, b.placed.of(FAR), b.touches()]).toEqual(["the disk is full", "the disk is full", PLACED, 1])
    await b.writer.close()
  })

  test("a note dropped is gone, with the parts dropped beside it in the same commit, and stays gone after a reopen", async () => {
    const { world } = fakeWorld(FAKE_START)
    const first = await bench(world)
    const beside = partKey(["boards", FAR])
    await first.placed.note(PLACED)
    await first.placed.note({ ...PLACED, tendy: OTHER })
    await first.writer.commit(() => new Map<ReturnType<typeof partKey>, Json | null>([[beside, { kept: true }]]))
    await first.placed.drop(FAR, () => [beside])
    const dropped = [first.placed.of(FAR), first.writer.doc().part(beside), first.touches()]
    await first.writer.close()
    const again = await bench(world)
    expect([dropped, again.placed.of(FAR), again.placed.of(OTHER), again.writer.doc().part(beside)]).toEqual([[null, null, 3], null, { ...PLACED, tendy: OTHER }, null])
    await again.writer.close()
  })

  test("a drop that fails is thrown to the caller, and the note stays", async () => {
    const b = await bench(fakeWorld(FAKE_START).world)
    await b.placed.note(PLACED)
    b.failNext()
    const dropping = await b.placed.drop(FAR, () => []).then(() => "dropped", (error: unknown) => (error as Error).message)
    expect([dropping, b.placed.of(FAR)]).toEqual(["the disk is full", PLACED])
    await b.writer.close()
  })

  test("a note that does not read is reported and not read", async () => {
    const { world } = fakeWorld(FAKE_START)
    const first = await writerOn(world)
    await first.commit(() => new Map<ReturnType<typeof partKey>, Json | null>([[partKey(["machines", "placed", FAR]), { tendy: FAR, machine: devbox, role: BUILDER }]]))
    await first.close()
    const again = await bench(world)
    expect([again.placed.of(FAR), reported.splice(0).map((line) => line.split(":")[0])]).toEqual([null, [`the note of where Home placed ${FAR} does not read, so Home does not judge it by it`]])
    await again.writer.close()
  })
})
