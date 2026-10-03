
import { afterEach, expect, test } from "bun:test"

import { presentWorkers } from "../../examples/ui/delegated-presentation"
import {
  TEST_TIMEOUT_MS,
  closeWorlds,
  delegateWorker,
  expectOk,
  findSession,
  installStation,
  liveSessions,
  openWorld,
  rosterEntries,
  rpc,
} from "./world"

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("acceptance suite: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)

  test("Delegate… from a shape spawns a session whose card stands on that shape; a bad link is refused and spawns nothing", async () => {
    const world = await openWorld()
    await installStation(world, "workers")
    const { sessionId: owner } = await delegateWorker(world, {
      role: "frontline", goal: "Plan the release", scenario: { kind: "idle", tag: "planner" },
    })
    const target = { session: owner, board: "plan" }
    await expectOk(world, "board.patch", { ...target, create: true, ops: [
      { op: "add", shape: { id: "deliver", kind: "rect", x: 0, y: 0, w: 200, h: 96, text: "  Deliver the diff  " } },
      { op: "add", shape: { id: "note", kind: "text", x: 0, y: 200, text: "Keep this note" } },
    ] })
    const read = async () => (await expectOk(world, "board.read", target)).boards.plan
    const shapeOf = (board: any, id: string) => board.shapes.find((shape: { id: string }) => shape.id === id)
    const drawn = await read()

    const boardIntake = presentWorkers({ draw: null, sessions: [] } as never).boardIntake!
    const prefill = boardIntake({ session: owner, board: "plan", shape: shapeOf(drawn, "deliver") })
    const link = { session: owner, board: "plan", shape: "deliver" }
    expect(prefill).toEqual({ prompt: "Deliver the diff", link })
    if (typeof prefill?.prompt !== "string") throw new Error("The shape intake supplied no prompt.")

    const { sessionId: worker } = await delegateWorker(world, {
      role: "frontline", scenario: { kind: "idle", tag: "deliver" }, goal: prefill.prompt, link,
    })
    expect(worker).not.toBe(owner)
    expect(findSession(world, worker)?.displayName).toContain("Deliver the diff")
    const linked = await read()
    expect(shapeOf(linked, "deliver")).toEqual({ ...shapeOf(drawn, "deliver"), link: { session: worker } })
    expect(shapeOf(linked, "note")).toEqual(shapeOf(drawn, "note"))
    expect(linked.revision).toBeGreaterThan(drawn.revision)

    await world.restart()
    expect(findSession(world, worker)).toBeDefined()
    expect(shapeOf(await read(), "deliver").link).toEqual({ session: worker })

    const standing = await read()
    const entries = (await rosterEntries(world)).length
    const sessions = liveSessions(world).length
    for (const [link, refusal] of [
      [{ session: owner, board: "plan", shape: "ghost" }, 'The board "plan" holds no shape "ghost".'],
      [{ session: owner, board: "ghost", shape: "deliver" }, `The session "${owner}" holds no board "ghost".`],
      [{ session: "sess-nobody", board: "plan", shape: "deliver" }, 'The session "sess-nobody" does not exist.'],
      [{ session: owner, board: "plan", shape: "deliver" }, `The shape "deliver" already stands for "${worker}"; unlink it first.`],
    ] as const) {
      const refused = await rpc(world, "actions.workers.delegate", {
        role: "frontline", goal: "Never", scenario: JSON.stringify({ kind: "idle", tag: "never" }), link,
      })
      expect(refused.status).toBe(400)
      expect(refused.body.error.message).toContain(refusal)
    }
    expect((await rosterEntries(world)).length).toBe(entries)
    expect(liveSessions(world).length).toBe(sessions)
    expect(await read()).toEqual(standing)
  }, TEST_TIMEOUT_MS)
}
