import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtemp, rm, writeFile, mkdir } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { EMPTY_STATE, ranOn, type State } from "./memory"
import { agreeNorth, northOf } from "./north"
import { createDayStore } from "./store"

let root = ""
let path = ""
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "day-store-"))
  path = join(root, "tend", "day", "day.json")
})
afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

const withBlock: State = {
  ...EMPTY_STATE,
  blocks: [{ id: "b1", name: { kind: "text", line: "Close the loop", isResolving: false }, start: Date.parse("2026-09-23T17:00:00Z"), end: Date.parse("2026-09-23T18:30:00Z"), reason: "", repository: "" }],
}

test("a Day that has never saved reads an empty day", async () => {
  expect(await createDayStore(path).load()).toEqual(EMPTY_STATE)
})

test("what one Day saves, the Day after a restart reads", async () => {
  await createDayStore(path).save(ranOn(withBlock, "wrap-up", "2026-09-23"))
  expect(await createDayStore(path).load()).toEqual(ranOn(withBlock, "wrap-up", "2026-09-23"))
})

test("a north agreed before a restart is the north read after it, by its scope", async () => {
  const agreed = agreeNorth([], { scope: { kind: "repo", id: "tend", name: "tend" }, line: "Ship A2.", steer: [], approver: { kind: "user" }, at: Date.parse("2026-09-23T12:05:00Z") })
  await createDayStore(path).save({ ...EMPTY_STATE, norths: agreed.norths })
  expect(northOf((await createDayStore(path).load()).norths, { kind: "repo", id: "tend" })).toMatchObject({ line: "Ship A2.", revision: 1, agreedAt: Date.parse("2026-09-23T12:05:00Z") })
})

test("a store that will not read refuses with the file's name and the reason", async () => {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, JSON.stringify({ blocks: [{ id: "b1", title: "x", start: "10:00", end: "11:00" }], log: [], ran: {} }))
  await expect(createDayStore(path).load()).rejects.toThrow("day.json could not be read: A block in day.json is not one")
})

test("a failed durable save leaves the in-memory day at its last committed state", async () => {
  const store = createDayStore(path)
  expect(await store.load()).toBe(EMPTY_STATE)
  await mkdir(path, { recursive: true })
  await expect(store.save(withBlock)).rejects.toThrow()
  expect(await store.load()).toBe(EMPTY_STATE)
})
