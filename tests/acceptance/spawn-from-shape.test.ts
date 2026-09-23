/**
 * WB-01: a session started from a whiteboard shape. The chain the shell
 * walks — Delegate… on a box → the context's intake with the authored
 * prefill → the context's own delegate action → the daemon's spawn — is
 * driven here from the prefill down, through the real daemon RPC: the
 * new session's card stands on the shape the moment the session exists,
 * survives a daemon restart, and a link that cannot be honored is refused
 * speakably before anything is admitted or launched. The action here is
 * the lifecycle fixture's `delegate`; the shipped Workers example's
 * `delegate` (examples/contexts/workers) takes the same `{ goal, link }`
 * and hands the link to the same spawn — its own suite proves that half.
 */

import { afterEach, expect, test } from "bun:test"

import { presentWorkers } from "../../examples/ui/delegated-presentation"
import {
  TEST_TIMEOUT_MS,
  closeWorlds,
  delegateWorker,
  expectOk,
  findSession,
  installContext,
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
    await installContext(world, "workers")
    /* The drawing lives on a conversation: a frontline worker whose sheet
       holds the plan, drawn by the user's hand. */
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

    /* The prefill the shell sends: the authored presentation over the
       selected box — Goal = the box's words, the link = where it stands. */
    const boardIntake = presentWorkers({ draw: null, sessions: [] } as never).boardIntake!
    const prefill = boardIntake({ session: owner, board: "plan", shape: shapeOf(drawn, "deliver") })
    expect(prefill).toEqual({ goal: "Deliver the diff", link: { session: owner, board: "plan", shape: "deliver" } })

    /* The context's own action, invoked as the intake would: the spawn
       and the link land together. */
    const { sessionId: worker } = await delegateWorker(world, {
      role: "frontline", scenario: { kind: "idle", tag: "deliver" }, ...(prefill as { goal: string; link: { session: string; board: string; shape: string } }),
    })
    expect(worker).not.toBe(owner)
    expect(findSession(world, worker)?.displayName).toContain("Deliver the diff")
    const linked = await read()
    expect(shapeOf(linked, "deliver")).toEqual({ ...shapeOf(drawn, "deliver"), link: { session: worker } })
    expect(shapeOf(linked, "note")).toEqual(shapeOf(drawn, "note"))
    expect(linked.revision).toBeGreaterThan(drawn.revision)

    /* The link is the document's, not the process's: it stands after the
       daemon comes back. */
    await world.restart()
    expect(findSession(world, worker)).toBeDefined()
    expect(shapeOf(await read(), "deliver").link).toEqual({ session: worker })

    /* A link that cannot be honored: refused speakably, nothing admitted,
       nothing spawned, the drawing untouched. */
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
      expect(refused.body.error.message).toBe(refusal)
    }
    expect((await rosterEntries(world)).length).toBe(entries)
    expect(liveSessions(world).length).toBe(sessions)
    expect(await read()).toEqual(standing)
  }, TEST_TIMEOUT_MS)
}
