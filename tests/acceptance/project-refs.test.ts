import { afterEach, expect, test } from "bun:test"
import { join } from "node:path"

import { closeWorlds, expectOk, installStation, openWorld, sessionById, TEST_TIMEOUT_MS } from "./world"

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("acceptance suite: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)
  test("a session wearing a project keeps it, once, through two moves, and a peer on the project finds it in the station it stands in", async () => {
    const world = await openWorld()
    for (const station of ["asker", "shells", "answerer"] as const) await installStation(world, station)
    const launch = { executable: world.dependencies.runtimeExecutable, args: [join(import.meta.dir, "fixtures/idle-process.ts")] }
    const project = { kind: "project", id: "p-namer", target: { station: "backlog", desk: "project:p-namer" } }
    const ticket = { kind: "ticket", id: "THE-1", target: { station: "backlog", desk: "THE-1" } }
    const builder = await expectOk(world, "sessions.spawn", { stationId: "asker", displayName: "Build THE-1", refs: [ticket, project], launch })
    const peer = await expectOk(world, "sessions.spawn", { stationId: "answerer", displayName: "Spec THE-2", refs: [{ kind: "ticket", id: "THE-2" }, project], launch })

    await expectOk(world, "sessions.move", { id: builder.id, stationId: "shells" })
    await expectOk(world, "sessions.move", { id: builder.id, stationId: "answerer" })

    expect(sessionById(world, builder.id)).toMatchObject({ stationId: "answerer", refs: [ticket, project] })
    const found = await expectOk(world, "sessions.peers", { ref: { kind: "project", id: "p-namer" } }, sessionById(world, peer.id).token)
    expect(found.sessions).toMatchObject([{ id: builder.id, refs: [ticket, project], station: { id: "answerer" }, archived: false }])
  }, TEST_TIMEOUT_MS)
}
