import { expect, test } from "bun:test"
import { access, stat } from "node:fs/promises"
import { dirname } from "node:path"
import { closeWorlds, expectOk, installStation, openWorld } from "./world"

test("failed world boot preserves the outer environment and spawn function and removes its temporary root", async () => {
  const originalSpawn = Bun.spawn
  const before = { ...process.env }
  const failure = new Error("socket publication failed")
  let root: string | undefined
  try {
    await expect(openWorld({ startServer: async (options) => {
      root = dirname(options.socketPath)
      throw failure
    } })).rejects.toBe(failure)
    expect(Bun.spawn).toBe(originalSpawn)
    expect(process.env).toEqual(before)
    expect(root).toBeString()
    await expect(access(root!)).rejects.toThrow()
  } finally {
    await closeWorlds()
  }
})

test("action invocations remain fresh after the private world daemon restarts", async () => {
  const world = await openWorld()
  try {
    await installStation(world, "answerer")
    await installStation(world, "asker")
    const input = { goal: "Keep the same request through restart" }
    const first = await expectOk(world, "actions.asker.ask", input)
    await world.restart()
    expect(await expectOk(world, "actions.asker.ask", input)).toEqual(first)
  } finally { await closeWorlds() }
})

test("world cleanup restores process state and retains evidence when an acquired owner fails", async () => {
  const originalSpawn = Bun.spawn
  const before = { ...process.env }
  const world = await openWorld()
  const failure = new Error("fixture owner failed")
  world.runtime.own(() => { throw failure })
  await expect(closeWorlds()).rejects.toThrow("cleanup")
  expect(Bun.spawn).toBe(originalSpawn)
  expect(process.env).toEqual(before)
  expect((await stat(world.root)).isDirectory()).toBe(true)
})
