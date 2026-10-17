
import { afterEach, describe, expect, test } from "bun:test"

import {
  TEST_TIMEOUT_MS,
  closeWorlds,
  events,
  delegateWorker,
  expectOk,
  installStation,
  mailbox,
  openWorld,
  rosterEntries,
  sessionById,
  until,
  waitForAgent,
  waitForRest,
  type World,
} from "./world"
import type { AcceptanceEvent } from "./fixtures/events"

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("acceptance suite: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)

  const notificationBodies = (messages: readonly { body: string }[]): string[] =>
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
    const supervisor = await delegateWorker(world, {
      role: "frontline",
      goal: `Supervise ${input.tag}`, scenario: { kind: "coordinator", tag: `supervisor-${input.tag}`,
        lanes: [{ goal: input.goal, scenario: { tag: input.tag, kind: input.agent } }],
      },
    })
    await waitForAgent(world, input.tag, "start")
    const lane = await until(`${input.tag} to be rostered`, async () =>
      (await rosterEntries(world)).find(
        (entry) =>
          entry.role === "background" &&
          entry.supervisor === supervisor.sessionId,
      ),
    )
    if (!lane.sessionId) throw new Error("The started lane must retain its session identity.")
    return { supervisor, lane: { ...lane, sessionId: lane.sessionId } }
  }

  const observeRest = async (
    world: World,
    tag: string,
    sessionId: string,
    restCount = 1,
  ): Promise<void> => {
    await waitForAgent(world, tag, "rest", restCount, 60_000)
    await waitForRest(world, sessionId)
  }

  describe("background Worker completion signaling", () => {
    test("a lane that rests without reporting notifies its supervisor exactly once", async () => {
      const world = await openWorld()
      await installStation(world, "workers")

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

    test("a report is the only success envelope; an unreported rest after revive adds one failure notice", async () => {
      const world = await openWorld()
      await installStation(world, "workers")

      const { supervisor, lane } = await backgroundLane(world, {
        tag: "returning",
        agent: "idle",
        goal: "Report one finding, then rest",
      })
      const report = "report(returning): one finding, verified."
      await expectOk(
        world,
        "sessions.send",
        { requestId: "returning-report", id: supervisor.sessionId, delivery: "queue", when: "now", body: report },
        sessionById(world, lane.sessionId).token,
      )
      await expectOk(world, "sessions.send", {
        requestId: "stop-first",
        id: lane.sessionId,
        delivery: "queue", when: "now", body: "stop",
      })
      await observeRest(world, "returning", lane.sessionId)

      await expectOk(world, "actions.workers.inspect", {
        sessionId: lane.sessionId,
      })
      const firstRest = await mailbox(world, supervisor.sessionId)
      expect(firstRest).toHaveLength(1)
      expect(firstRest[0]).toMatchObject({
        from: { kind: "agent", sessionId: lane.sessionId },
        body: report,
      })
      expect(notificationBodies(firstRest)).toEqual([])

      await expectOk(world, "sessions.revive", { id: lane.sessionId, then: "continue" })
      await waitForAgent(world, "returning", "start", 2)
      await expectOk(world, "actions.workers.inspect", {
        sessionId: lane.sessionId,
      })
      expect(sessionById(world, lane.sessionId).alive).toBe(true)
      expect(
        (await rosterEntries(world)).find((entry) => entry.slot === lane.slot)
          ?.restNotifiedAt,
      ).toBeUndefined()

      await expectOk(world, "sessions.send", {
        requestId: "stop-second",
        id: lane.sessionId,
        delivery: "queue", when: "now", body: "stop",
      })
      await observeRest(world, "returning", lane.sessionId, 2)
      await expectOk(world, "actions.workers.inspect", {
        sessionId: lane.sessionId,
      })

      const secondRest = await mailbox(world, supervisor.sessionId)
      expect(secondRest).toHaveLength(2)
      expect(notificationBodies(secondRest)).toEqual([
        expect.stringContaining("came to rest without reporting"),
      ])
      expect(sessionById(world, lane.sessionId).alive).toBe(false)
    }, TEST_TIMEOUT_MS)

    test("a lane that cannot start is heard by the supervisor agent itself, not only filed in its mailbox", async () => {
      const world = await openWorld()
      await installStation(world, "workers")

      const supervisor = await delegateWorker(world, {
        role: "frontline",
        goal: "Supervise a lane that cannot start", scenario: { kind: "coordinator", tag: "supervisor-unstartable",
          lanes: [{ goal: "A lane that cannot start", scenario: { tag: "unstartable", kind: "refuse" } }],
        },
      })
      const heardWords = (event: AcceptanceEvent): string => {
        if (event.kind === "prompted") return String(event.message)
        if (event.kind === "agent" && event.step === "mail") return JSON.stringify(event.bodies)
        return ""
      }
      const heard = await until("the supervisor agent to hear the launch failure", async () =>
        events(world).find((event) => event.tag === "supervisor-unstartable" && heardWords(event).includes("failed before it started")),
      60_000)

      expect(heardWords(heard)).toContain("A lane that cannot start")
      expect((await mailbox(world, supervisor.sessionId)).map((message) => message.body)).toEqual([
        expect.stringContaining("failed before it started"),
      ])
    }, TEST_TIMEOUT_MS)

    test("a frontline Worker coming to rest never notifies", async () => {
      const world = await openWorld()
      await installStation(world, "workers")

      const worker = await delegateWorker(world, {
        role: "frontline",
        goal: "Finish without a supervisor", scenario: { kind: "once", tag: "frontline-rest" },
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
