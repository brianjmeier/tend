import { expect, test } from "bun:test"
import { readFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { closeWorlds, expectOk, openWorld, rpc, sessionById, until } from "../../../tests/acceptance/world"
import { prepareWorkersFixture } from "./workers-fixture"

test("WorkerDesk fixture confines actual file actions and preserves session boards across rest/revive", async () => {
  const world = await openWorld()
  try {
    const fixture = await prepareWorkersFixture({ repo: resolve(import.meta.dir, "../../.."), scratch: world.root, directory: join(world.stationsRoot, "workers"), executable: process.execPath })
    await world.host.tick()
    expect(world.writer.current().stations.map(station => station.id)).toEqual(["workers"])
    expect(world.writer.current().stations[0]!.conditions).toEqual([])
    const { id } = await expectOk(world, "sessions.spawn", { stationId: "workers", displayName: "Pair on a private fixture file", conversation: { prompt: "Deterministic QA fixture is ready.", cwd: fixture.workspace } })
    await until("deterministic protocol peer to settle", async () => (await expectOk(world, "sessions.transcript", { id })).status === "idle" ? true : undefined)
    const target = { sessionId: id, machine: "local", root: "fixture", path: "src/notifications.ts" }
    const loaded = await expectOk(world, "actions.workers.filesRead", target)
    expect(loaded.text).toContain("Private QA notification")
    const text = loaded.text + "\nexport const qaSaved = true;\n"
    const saved = await expectOk(world, "actions.workers.filesSave", { ...target, expectedRevision: loaded.revision, text })
    expect(saved.kind).toBe("saved")
    expect(await readFile(join(fixture.workspace, target.path), "utf8")).toBe(text)
    expect((await rpc(world, "actions.workers.filesRead", { ...target, path: "../outside.ts" })).status).toBe(400)
    await expectOk(world, "board.patch", { session: id, board: "qa-board", create: true, ops: [{ op: "add", shape: { id: "qa-card", kind: "rect", x: 80, y: 60, w: 240, h: 100, text: "Keep the local result visible" } }] })
    await expectOk(world, "actions.workers.replyToWorker", { workerId: id, text: "Fixture follow-up" })
    await until("fixture reply transcript", async () => JSON.stringify(await expectOk(world, "sessions.transcript", { id })).includes("You said: Fixture follow-up") ? true : undefined)
    await expectOk(world, "sessions.rest", { id })
    expect(sessionById(world, id).alive).toBe(false)
    expect(JSON.stringify(await expectOk(world, "sessions.transcript", { id }))).toContain("Fixture follow-up")
    await expectOk(world, "sessions.revive", { id })
    expect(sessionById(world, id).alive).toBe(true)
    const board = await expectOk(world, "board.read", { session: id, board: "qa-board" })
    expect(board.boards["qa-board"].shapes[0].text).toBe("Keep the local result visible")
  } finally { await closeWorlds() }
}, 60000)
