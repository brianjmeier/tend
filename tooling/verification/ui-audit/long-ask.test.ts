import { expect, test } from "bun:test"
import { join, resolve } from "node:path"
import { closeWorlds, expectOk, region, sessionById } from "../../../tests/acceptance/world"
import { openAuditWorld } from "./audit-world"
import { prepareWorkersFixture } from "./workers-fixture"

test("an authored long Ask uses the existing resting session and a validated DTO without program input", async () => {
  const world = await openAuditWorld()
  try {
    await prepareWorkersFixture({ repo: resolve(import.meta.dir, "../../.."), scratch: world.root, directory: join(world.stationsRoot, "workers"), executable: process.execPath, longAsk: true })
    await world.host.tick()
    const { id } = await expectOk(world, "sessions.spawn", { stationId: "workers", displayName: "Existing ask fixture", conversation: { keepAlive: false } })
    await expectOk(world, "sessions.rest", { id })
    const revision = sessionById(world, id).inputRevision
    await expectOk(world, "actions.workers.qaLongAsk", { enabled: true })
    const ask = region(world, "workers").asks[0]
    expect(ask.from).toEqual({ kind: "session", id })
    expect(ask.answer).toBeNull()
    expect(ask.question.split("https://fixture.invalid/")[1]).toBe("x".repeat(350))
    expect(sessionById(world, id).alive).toBe(false)
    expect(sessionById(world, id).inputRevision).toBe(revision)
    await expectOk(world, "actions.workers.qaLongAsk", { enabled: false })
    expect(region(world, "workers").asks).toEqual([])
  } finally { await closeWorlds() }
}, 60000)
