/**
 * A4–A7 of the case map in `tests/acceptance/README.md`.
 *
 * A user delegates a frontline Worker; that Worker — a real process holding a
 * real Tend credential — delegates its own background lanes on named model
 * routes into one shared checkout. Everything asserted here is durable: the
 * roster file, the directories on disk, and the launch each session recorded.
 */

import { afterEach, describe, expect, test } from "bun:test"
import { readdirSync } from "node:fs"
import { join } from "node:path"

import type { AgentModel } from "../../packages/tend/src/index"

import {
  FIXTURE_BRANCH,
  TEST_TIMEOUT_MS,
  cleanupIntents,
  closeWorlds,
  delegateWorker,
  events,
  exists,
  expectOk,
  installStation,
  liveSessions,
  openWorld,
  rosterEntries,
  rpc,
  sessionById,
  statePath,
  until,
  waitForAgent,
  workspacePath,
  type CoordinatorPlan,
} from "./world"

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("acceptance suite: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)

  const CODE_MODEL = "accounts/fireworks/routers/kimi-k3-us"
  const ADR_MODEL = "fireworks/accounts/fireworks/routers/kimi-k3-us"
  const MODEL_ROUTE_ERROR =
    "The worker model route is invalid: expected provider/model, e.g. fireworks/accounts/fireworks/routers/kimi-k3-us."

  const reviewPlan: CoordinatorPlan = {
    lanes: [
      {
        scenario: { tag: "code", kind: "reporter" },
        goal: "Read the diff for correctness",
        model: CODE_MODEL,
        workspace: { mode: "shared", branch: FIXTURE_BRANCH },
      },
      {
        scenario: { tag: "adr", kind: "reporter" },
        goal: "Check the ADR impact",
        model: ADR_MODEL,
        workspace: { mode: "shared", branch: FIXTURE_BRANCH },
      },
    ],
    brief: true,
    synthesize: false,
  }

  describe("A4 — a frontline Worker starts, visibly, with its own clone", () => {
    test("delegate requires an explicit child-or-sibling decision", async () => {
      const world = await openWorld()
      await installStation(world, "workers")

      const refused = await rpc(world, "actions.workers.delegate", {
        goal: "This must not silently become a sibling.",
      })

      expect(refused.status).toBe(400)
      expect(refused.body).toEqual({
        error: {
          message:
            'The input is missing "role". Choose one of "frontline" or "background". Choose explicitly: frontline creates a durable top-level sibling; background creates a bounded child grouped under the Worker that delegates it.',
        },
      })
      expect(liveSessions(world)).toEqual([])
    })

    test("the user's delegate answers a slot, clones it, and rosters it as a user-origin root", async () => {
      const world = await openWorld()
      await installStation(world, "workers")

      const started = await delegateWorker(world, {
        role: "frontline",
        goal: "Run ai-pr-review on PR #101.", scenario: { kind: "idle", tag: "front" },
      })
      expect(started).toEqual({
        sessionId: expect.any(String),
        slot: expect.any(String),
      })
      await waitForAgent(world, "front", "start")

      const session = sessionById(world, started.sessionId)
      expect(session.displayName.startsWith(`worker:${started.slot} · `)).toBe(true)
      expect(session.displayName).toContain("Run ai-pr-review on PR #101.")
      expect(session.card.station).toEqual({
        title: "frontline worker",
        chips: ["monorepo", "main"],
        tone: "active",
      })
      expect(exists(workspacePath(world, started.slot, "checkout", ".git"))).toBe(true)

      const entries = await rosterEntries(world)
      expect(entries).toHaveLength(1)
      expect(entries[0]).toMatchObject({
        slot: started.slot,
        sessionId: started.sessionId,
        role: "frontline",
        origin: { kind: "user" },
        supervisor: null,
        root: started.slot,
        workspace: {
          mode: "isolated",
          repository: "monorepo",
          branch: "main",
          cwd: workspacePath(world, started.slot, "checkout"),
        },
      })
    }, TEST_TIMEOUT_MS)
  })

  describe("A5/A6 — the coordinator delegates nested background lanes", () => {
    test("each lane is rostered under its supervisor and launches with its multi-segment model route", async () => {
      const world = await openWorld()
      await installStation(world, "workers")

      const coordinator = await delegateWorker(world, {
        role: "frontline",
        goal: "Review PR #101 with ai-pr-review.", scenario: { kind: "coordinator", tag: "coord", ...reviewPlan },
      })
      await waitForAgent(world, "code", "start")
      await waitForAgent(world, "adr", "start")

      const entries = await until("both lanes to be rostered", async () => {
        const found = await rosterEntries(world)
        return found.length === 3 ? found : undefined
      })
      const lanes = entries.filter((entry) => entry.role === "background")
      expect(lanes).toHaveLength(2)
      for (const lane of lanes) {
        expect(lane).toMatchObject({
          role: "background",
          origin: { kind: "session", sessionId: coordinator.sessionId },
          supervisor: coordinator.sessionId,
          root: coordinator.slot,
          workspace: { mode: "shared" },
        })
      }

      /* Configuration is durable conversation state, while the goal rides
         the transcript. Both are independently observable over the wire. */
      const configuredModel = (sessionId: string): AgentModel | undefined => {
        const run = sessionById(world, sessionId).run
        return run?.kind === "conversation" ? run.configured?.model : undefined
      }
      for (const [fragment, route] of [["correctness", CODE_MODEL], ["ADR impact", ADR_MODEL]]) {
        const lane = lanes.find((entry) => entry.goal.includes(fragment!))!
        const [provider, ...model] = route!.split("/")
        expect(configuredModel(lane.sessionId!)).toEqual({ provider: provider!, modelId: model.join("/") })
        const transcript = await expectOk(world, "sessions.transcript", { id: lane.sessionId })
        expect(JSON.stringify(transcript.items)).toContain(lane.goal)
        expect(JSON.stringify(transcript.items)).toContain(`Supervisor session: ${coordinator.sessionId}`)
      }
      expect(configuredModel(coordinator.sessionId)).toBeUndefined()

      /* Nested visibility: one tree, headed by the frontline peer, both
         lanes hanging beneath it at depth one. */
      const inspected = await expectOk(world, "actions.workers.inspect", {
        root: coordinator.slot,
      })
      expect(
        inspected.workers.map((worker: any) => [worker.role, worker.depth]),
      ).toEqual([
        ["frontline", 0],
        ["background", 1],
        ["background", 1],
      ])
      expect(inspected.ungrouped).toEqual([])
    }, TEST_TIMEOUT_MS)

    test("option-like and empty model-route segments are refused before spawn", async () => {
      const world = await openWorld()
      await installStation(world, "workers")

      for (const model of ["-x/y", "a//b"]) {
        const refused = await rpc(world, "actions.workers.delegate", {
          role: "frontline",
          goal: `A Worker with invalid model route ${model}`,
          model,
        })
        expect(refused.status).toBe(400)
        expect(refused.body.error.message).toBe(MODEL_ROUTE_ERROR)
      }

      expect(await rosterEntries(world)).toEqual([])
      expect(events(world).filter((event) => event.kind === "spawn")).toEqual([])
      expect(liveSessions(world)).toEqual([])
    }, TEST_TIMEOUT_MS)
  })

  describe("A7 — the shared workspace is one checkout", () => {
    test("two shared lanes share one directory and a refused spawn removes nothing shared", async () => {
      const world = await openWorld()
      await installStation(world, "workers")

      await delegateWorker(world, {
        role: "frontline",
        goal: "Review PR #101.", scenario: { kind: "coordinator", tag: "coord", ...reviewPlan },
      })
      await waitForAgent(world, "code", "start")
      await waitForAgent(world, "adr", "start")

      const sharedRoot = statePath(world, "workers-shared", "workspaces")
      const checkouts = readdirSync(sharedRoot).filter(
        (entry) => !entry.startsWith("."),
      )
      expect(checkouts).toHaveLength(1)
      const shared = join(sharedRoot, checkouts[0]!, "checkout")
      expect(exists(join(shared, ".git"))).toBe(true)

      const lanes = (await rosterEntries(world)).filter(
        (entry) => entry.role === "background",
      )
      expect(lanes.map((lane) => lane.workspace.cwd)).toEqual([shared, shared])

      /* Admission succeeds before startup. A refused prompt leaves a durable
         failed slot and preserves the shared checkout for its live siblings. */
      const accepted = await rpc(world, "actions.workers.delegate", {
        role: "background",
        goal: "A lane that cannot start", scenario: JSON.stringify({ kind: "refuse", tag: "gone" }),
        workspace: { mode: "shared", branch: FIXTURE_BRANCH },
      })
      expect(accepted.status).toBe(200)
      expect(accepted.body).toEqual({ status: "accepted", slot: expect.any(String) })
      const failed = await until("the admitted lane to record its failure", async () =>
        (await rosterEntries(world)).find((entry) => entry.slot === accepted.body.slot && entry.launchFailure !== undefined),
      )
      expect(failed.launchFailure!.message).toContain("The acceptance agent refused this prompt.")
      expect(exists(join(shared, ".git"))).toBe(true)
      expect(
        readdirSync(sharedRoot).filter((entry) => !entry.startsWith(".")),
      ).toHaveLength(1)
      expect(
        (await rosterEntries(world)).filter(
          (entry) => entry.sessionId === undefined,
        ),
      ).toEqual([failed])
      expect(await cleanupIntents(world)).toEqual([])
      expect(liveSessions(world)).toHaveLength(3)
    }, TEST_TIMEOUT_MS)
  })
}
