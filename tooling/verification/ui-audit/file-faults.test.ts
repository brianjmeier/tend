import { expect, test } from "bun:test"
import { join, resolve } from "node:path"
import { closeWorlds, expectOk, rpc } from "../../../tests/acceptance/world"
import { openAuditWorld } from "./audit-world"
import { prepareWorkersFixture } from "./workers-fixture"

test("file scenario doubles sit after real private confinement and preserve normal file bytes", async () => {
  const world = await openAuditWorld()
  try {
    const fixture = await prepareWorkersFixture({ repo: resolve(import.meta.dir, "../../.."), scratch: world.root, directory: join(world.stationsRoot, "workers"), executable: process.execPath, fileFaults: true })
    await world.host.tick()
    const { id } = await expectOk(world, "sessions.spawn", { stationId: "workers", displayName: "Private file scenarios", conversation: { cwd: fixture.workspace } })
    const file = { sessionId: id, machine: "local", root: "fixture", path: "src/notifications.ts" }
    const original = await expectOk(world, "actions.workers.filesRead", file)
    await expectOk(world, "actions.workers.qaFileScenario", { scenario: "partial-index" })
    const partial = await expectOk(world, "actions.workers.filesIndex", { sessionId: id, root: "fixture" })
    expect(partial.truncated).toBe(true)
    expect(partial.partialReasons).toEqual([{ kind: "row-limit" }])
    await expectOk(world, "actions.workers.qaFileScenario", { scenario: "read-failure" })
    expect((await rpc(world, "actions.workers.filesRead", file)).body.error.message).toContain("Fixture read failure")
    expect((await rpc(world, "actions.workers.filesRead", { ...file, path: "../outside.ts" })).status).toBe(400)
    await expectOk(world, "actions.workers.qaFileScenario", { scenario: "stale-branch" })
    expect((await expectOk(world, "actions.workers.filesStatus", { sessionId: id, root: "fixture" })).branch).toBe("qa-before-rename")
    expect((await rpc(world, "actions.workers.filesStatus", { sessionId: id, root: "fixture" })).body.error.message).toContain("previous branch is stale")
    await expectOk(world, "actions.workers.qaFileScenario", { scenario: "normal" })
    expect(await expectOk(world, "actions.workers.filesRead", file)).toEqual(original)
    await expectOk(world, "actions.workers.qaFileScenario", { scenario: "read-failure-pending" })
    expect((await rpc(world, "actions.workers.filesRead", file)).body.error.message).toContain("Fixture read failure")
    let resolved = false
    const second = expectOk(world, "actions.workers.filesRead", { ...file, path: "docs/notification-rollout.md" }).then(value => { resolved = true; return value })
    await Bun.sleep(50)
    expect(resolved).toBe(false)
    expect((await expectOk(world, "actions.workers.qaReleaseFileReads", {})).released).toBe(1)
    expect((await second).text).toContain("Notification rollout")
  } finally { await closeWorlds() }
}, 60000)
