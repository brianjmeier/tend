import { expect, test } from "bun:test"

import { RoleId, TendyId, type Json, type MachineEntry, type MachineReach, type Unreached } from "../../../../packages/protocol/src/index"
import type { RosterEntry } from "../../../../packages/tend/src/ports"
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake"
import type { Files, MachineId } from "../../../../packages/world/src/index"
import { openWriter } from "../state/index"
import { homeCopy, type Copy } from "./home-copy"

const STATE = "/loft/tend/state"

const FERN = TendyId.spelled("t-fern")

const copyAt = (revision: string, words: string, epoch: number): Copy => ({
  revision,
  home: { record: { id: FERN, name: "Fern" }, from: "the shed", at: { epoch, by: epoch === 0 ? "" : "the loft", generation: 3 }, parts: [{ key: `boards/${FERN}`, value: { said: words } }], files: [{ path: "rows.jsonl", bytes: btoa(words) }], secrets: [] },
  gardens: [{ id: TendyId.spelled("t-moss"), name: "Moss", role: RoleId.spelled("builder"), machine: "the loft" }],
})

const benchOn = async (files: Files) => {
  const world = fakeWorld(FAKE_START)
  const opened = await openWriter({ ...world.world, files }, STATE, "the copy bench")
  if (opened.kind !== "opened") throw new Error("the copy bench did not open")
  const copy = homeCopy({ machine: "the loft", roster: { homeMoving: () => null, homeHeld: () => null, homes: () => ({}), root: () => null }, entries: () => [], writer: opened.writer, asks: () => null, files, conversations: "/loft/tend/conversations", state: STATE, secrets: () => [] })
  return { copy, writer: opened.writer }
}

const writesCounted = (files: Files, written: string[]): Files => ({
  ...files,
  writeDurable: async (path, bytes) => {
    written.push(path)
    await files.writeDurable(path, bytes)
  },
})

test("a kept copy reads back whole, survives a power cut, and the same revision kept twice is written once", async () => {
  const world = fakeWorld(FAKE_START)
  const written: string[] = []
  const { copy } = await benchOn(writesCounted(world.files, written))
  const first = copyAt("r1", "hello", 0)
  const acks = [await copy.keep(first as unknown as Json), await copy.keep(first as unknown as Json)]
  world.files.cut()
  expect([acks, written.length, await copy.read()]).toEqual([["r1", "r1"], 1, first])
})

test("a keep cut off by a power cut leaves the copy kept before it whole", async () => {
  const world = fakeWorld(FAKE_START)
  let cutting = false
  const files: Files = {
    ...world.files,
    writeDurable: async (path, bytes) => {
      if (cutting) throw new Error("the power went out")
      await world.files.writeDurable(path, bytes)
    },
  }
  const { copy } = await benchOn(files)
  const first = copyAt("r1", "hello", 0)
  await copy.keep(first as unknown as Json)
  cutting = true
  const cut = await copy.keep(copyAt("r2", "hello again", 0) as unknown as Json).then(() => "kept", () => "cut")
  expect([cut, await copy.read()]).toEqual(["cut", first])
})

test("a kept copy never enters the state document, and the state opens again without it", async () => {
  const world = fakeWorld(FAKE_START)
  const { copy, writer } = await benchOn(world.files)
  await copy.keep(copyAt("r1", "hello", 0) as unknown as Json)
  const keys = writer.doc().keys()
  await writer.close()
  const again = await openWriter(world.world, STATE, "the copy bench again")
  expect([keys, again.kind === "opened" ? again.writer.doc().keys() : again.kind]).toEqual([[], []])
})

test("nothing kept reads as no copy, and what does not read as a copy is refused", async () => {
  const world = fakeWorld(FAKE_START)
  const { copy } = await benchOn(world.files)
  const refused = await copy.keep({ revision: "r1" }).then(() => "kept", () => "refused")
  expect([await copy.read(), refused]).toEqual([null, "refused"])
})

test("what is set aside stays under the folder for set-aside conversations, whatever name the claim carries", async () => {
  const world = fakeWorld(FAKE_START)
  const written: string[] = []
  await world.files.writePrivate("/loft/tend/conversations/t-fern/rows.jsonl", new TextEncoder().encode("hello"))
  const { copy } = await benchOn(writesCounted(world.files, written))
  await copy.setAside(FERN, { epoch: 1, by: "../../../out", generation: 4 })
  expect([written.length, written.every((path) => path.startsWith(`${STATE}/home-aside/`) && !path.includes(".."))]).toEqual([2, true])
})

test("Home on a machine that is down is unreached here, its gardens on this machine here and the others faint, and Move Home here is offered once a copy is kept; a machine still dialing, a connected one, or Home here is not unreached", async () => {
  const world = fakeWorld(FAKE_START)
  const opened = await openWriter({ ...world.world, files: world.files }, STATE, "the reach bench")
  if (opened.kind !== "opened") throw new Error("the reach bench did not open")
  const entryOf = (id: string, name: string, parent: TendyId | null, machine: string): RosterEntry => ({ id: TendyId.spelled(id), name, role: RoleId.spelled("builder"), parent, machine: machine as MachineId, worktree: null, state: { kind: "idle" }, helping: null, turns: 0, result: null, runsOn: null })
  const benchWith = (homeOn: string) => homeCopy({ machine: "the loft", roster: { homeMoving: () => null, homeHeld: () => null, homes: () => ({}), root: () => FERN }, entries: () => [entryOf("t-fern", "Fern", null, homeOn), entryOf("t-moss", "Moss", FERN, "the loft"), entryOf("t-sorrel", "Sorrel", FERN, "the shed")], writer: opened.writer, asks: () => null, files: world.files, conversations: "/loft/tend/conversations", state: STATE, secrets: () => [] })
  const shedIs = (reach: MachineReach): readonly MachineEntry[] => [{ kind: "notConnected", machine: "the shed", lastConnected: null, reach, redials: true }]
  const DOWN: MachineReach = { kind: "down", since: new Date(FAKE_START).toISOString(), cause: "no route", alerting: false }
  const seen = (unreached: Unreached | null) => (unreached === null ? null : { on: unreached.on, gardens: unreached.gardens.map((one) => `${one.name} ${one.stands}`), movable: unreached.movable })
  const copy = benchWith("the shed")
  const before = seen(copy.unreached(shedIs(DOWN)))
  await copy.keep(copyAt("r1", "hello", 0) as unknown as Json)
  const kept = seen(copy.unreached(shedIs(DOWN)))
  const others = [copy.unreached(shedIs({ kind: "trying" })), copy.unreached([{ kind: "connected", machine: "the shed" }]), benchWith("the loft").unreached(shedIs(DOWN))]
  expect([before, kept, others]).toEqual([
    { on: "the shed", gardens: ["Moss here", "Sorrel faint"], movable: false },
    { on: "the shed", gardens: ["Moss here", "Sorrel faint"], movable: true },
    [null, null, null],
  ])
})

test("a copy from an older claim that arrives after a newer one is not kept over it", async () => {
  const world = fakeWorld(FAKE_START)
  const { copy } = await benchOn(world.files)
  const newer = copyAt("r2", "claimed", 1)
  await copy.keep(newer as unknown as Json)
  const answered = await copy.keep(copyAt("r1", "stale", 0) as unknown as Json)
  expect([answered, await copy.read()]).toEqual(["r2", newer])
})
