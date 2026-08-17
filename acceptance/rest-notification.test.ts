/**
 * Completion signaling is userland Workers behavior carried entirely by
 * Tend's ordinary session facts, actions, and mail. These tests drive the
 * real context through the wire: inspect reconciles a resting lane, the
 * roster durably claims the transition, and only mailbox content proves what
 * the supervisor was told.
 */

import { afterEach, describe, expect, test } from "bun:test"

import {
  TEST_TIMEOUT_MS,
  agentLog,
  closeWorlds,
  expectOk,
  installContext,
  instruct,
  openWorld,
  rosterEntries,
  sessionById,
  until,
  waitForAgent,
  type World,
} from "./world"

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("acceptance suite: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)

  type Mail = {
    from: { kind: string; sessionId?: string }
    body: string
  }

  const mailbox = async (world: World, sessionId: string): Promise<Mail[]> =>
    (await expectOk(world, "sessions.messages", { id: sessionId })).messages

  const notificationBodies = (messages: readonly Mail[]): string[] =>
    messages
      .map((message) => message.body)
      .filter(
        (body) =>
          body.includes("reported and is now resting") ||
          body.includes("came to rest without reporting"),
      )

  const backgroundLane = async (
    world: World,
    input: { tag: string; agent: "idle" | "once"; goal: string },
  ): Promise<{
    supervisor: { sessionId: string; slot: string }
    lane: { sessionId: string; slot: string; goal: string }
  }> => {
    const supervisor = await expectOk(world, "actions.workers.delegate", {
      role: "frontline",
      goal: `Supervise ${input.tag} [agent:coordinator#supervisor-${input.tag}] ${instruct("plan", {
        lanes: [input],
      })}`,
    })
    await waitForAgent(world, input.tag, "start")
    const lane = await until(`${input.tag} to be rostered`, async () =>
      (await rosterEntries(world)).find(
        (entry) =>
          entry.role === "background" &&
          entry.supervisor === supervisor.sessionId,
      ),
    )
    return { supervisor, lane }
  }

  const observeRest = async (
    world: World,
    tag: string,
    sessionId: string,
    restCount = 1,
    timeoutMs?: number,
  ): Promise<void> => {
    await until(
      `${tag} to announce rest ${restCount} time(s)`,
      () =>
        agentLog(world, tag).filter((event) => event.step === "rest").length >=
        restCount
          ? true
          : undefined,
      /* A revived lane re-runs its whole launch before it can rest again —
         that wait legitimately outlives the default bound on a loaded host. */
      timeoutMs ?? 60_000,
    )
    await until(`${tag} to be observed resting`, async () => {
      await world.sessions.pollOnce()
      return sessionById(world, sessionId).alive ? undefined : true
    })
  }

  describe("background Worker completion signaling", () => {
    test("a lane that rests without reporting notifies its supervisor exactly once", async () => {
      const world = await openWorld()
      await installContext(world, "workers")

      const { supervisor, lane } = await backgroundLane(world, {
        tag: "silent",
        agent: "once",
        goal: "Inspect one quiet edge case",
      })
      await observeRest(world, "silent", lane.sessionId)

      await expectOk(world, "actions.workers.inspect", {
        sessionId: lane.sessionId,
      })
      const first = await mailbox(world, supervisor.sessionId)
      expect(first).toHaveLength(1)
      expect(notificationBodies(first)).toEqual([
        expect.stringContaining("came to rest without reporting"),
      ])
      expect(first[0]!.body).toContain(lane.goal)
      expect(sessionById(world, lane.sessionId).alive).toBe(false)
      expect(
        (await rosterEntries(world)).find((entry) => entry.slot === lane.slot)
          ?.restNotifiedAt,
      ).toEqual(expect.any(String))

      await expectOk(world, "actions.workers.inspect", {
        sessionId: lane.sessionId,
      })
      expect(await mailbox(world, supervisor.sessionId)).toEqual(first)
      expect(sessionById(world, lane.sessionId).alive).toBe(false)
    }, TEST_TIMEOUT_MS)

    test("a reported lane notifies once per rest transition, including after revive", async () => {
      const world = await openWorld()
      await installContext(world, "workers")

      const { supervisor, lane } = await backgroundLane(world, {
        tag: "returning",
        agent: "idle",
        goal: "Report one finding, then rest",
      })
      const report = "report(returning): one finding, verified."
      await expectOk(
        world,
        "sessions.send",
        { id: supervisor.sessionId, body: report },
        sessionById(world, lane.sessionId).token,
      )
      await expectOk(world, "sessions.send", {
        id: lane.sessionId,
        body: "stop",
      })
      await observeRest(world, "returning", lane.sessionId)

      await expectOk(world, "actions.workers.inspect", {
        sessionId: lane.sessionId,
      })
      const firstRest = await mailbox(world, supervisor.sessionId)
      expect(firstRest).toHaveLength(2)
      expect(firstRest[0]).toMatchObject({
        from: { kind: "agent", sessionId: lane.sessionId },
        body: report,
      })
      expect(notificationBodies(firstRest)).toEqual([
        expect.stringContaining("reported and is now resting"),
      ])

      await expectOk(world, "sessions.revive", { id: lane.sessionId })
      await until("the revived lane to start again", () =>
        agentLog(world, "returning").filter((event) => event.step === "start")
          .length === 2
          ? true
          : undefined,
      )
      await expectOk(world, "actions.workers.inspect", {
        sessionId: lane.sessionId,
      })
      expect(sessionById(world, lane.sessionId).alive).toBe(true)
      expect(
        (await rosterEntries(world)).find((entry) => entry.slot === lane.slot)
          ?.restNotifiedAt,
      ).toBeUndefined()

      await expectOk(world, "sessions.send", {
        id: lane.sessionId,
        body: "stop",
      })
      await observeRest(world, "returning", lane.sessionId, 2)
      await expectOk(world, "actions.workers.inspect", {
        sessionId: lane.sessionId,
      })

      const secondRest = await mailbox(world, supervisor.sessionId)
      expect(secondRest).toHaveLength(3)
      /* The lane reported in its FIRST life only: the watermark keeps the
         second rest honest — no fresh report, so it reads without-reporting. */
      expect(notificationBodies(secondRest)).toEqual([
        expect.stringContaining("reported and is now resting"),
        expect.stringContaining("came to rest without reporting"),
      ])
      expect(sessionById(world, lane.sessionId).alive).toBe(false)
    }, TEST_TIMEOUT_MS)

    test("a frontline Worker coming to rest never notifies", async () => {
      const world = await openWorld()
      await installContext(world, "workers")

      const worker = await expectOk(world, "actions.workers.delegate", {
        role: "frontline",
        goal: "Finish without a supervisor [agent:once#frontline-rest]",
      })
      await waitForAgent(world, "frontline-rest", "start")
      await observeRest(world, "frontline-rest", worker.sessionId)

      await expectOk(world, "actions.workers.inspect", {
        sessionId: worker.sessionId,
      })
      await expectOk(world, "actions.workers.inspect", {
        sessionId: worker.sessionId,
      })
      expect(await mailbox(world, worker.sessionId)).toEqual([])
      expect(
        (await rosterEntries(world)).find((entry) => entry.slot === worker.slot)
          ?.restNotifiedAt,
      ).toBeUndefined()
    }, TEST_TIMEOUT_MS)
  })
}
