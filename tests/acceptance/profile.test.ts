/** Tend capability proof only. Live Pi/native profile behavior remains an opt-in probe. */
import { afterEach, expect, test } from "bun:test"
import { closeWorlds, delegateWorker, expectOk, installContext, openWorld, rpc, sessionById, TEST_TIMEOUT_MS } from "./world"

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("acceptance suite: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)
  test("the actual agent catalogue exposes Tend actions and follows the session's context", async () => {
    const world = await openWorld()
    await installContext(world, "workers")
    await installContext(world, "shells")
    const worker = await delegateWorker(world, { role: "frontline", goal: "Observe Tend capabilities", scenario: { kind: "idle", tag: "capabilities" } })
    const token = sessionById(world, worker.sessionId).token
    const names = async () => ((await expectOk(world, "tools", {}, token)).tools as Array<{ name: string }>).map((tool) => tool.name)
    const initial = await names()
    expect(initial).toContain("actions.workers.delegate")
    expect(initial).toContain("sessions.send")
    expect(initial).not.toContain("actions.workers.stopTree")
    expect(initial).not.toContain("spawn_agent")
    expect((await rpc(world, "actions.workers.stopTree", { root: worker.slot }, token)).status).toBe(400)
    await expectOk(world, "sessions.move", { id: worker.sessionId, contextId: "shells" })
    expect(await names()).not.toContain("actions.workers.delegate")
    expect((await rpc(world, "actions.workers.inspect", {}, token)).status).toBe(400)
  }, TEST_TIMEOUT_MS)
}
