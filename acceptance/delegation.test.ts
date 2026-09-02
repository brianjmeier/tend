/**
 * A4–A7 of the live-acceptance runbook, automated.
 *
 * A user delegates a frontline Worker; that Worker — a real process holding a
 * real Tend credential — delegates its own background lanes on named model
 * routes into one shared checkout. Everything asserted here is durable: the
 * roster file, the directories on disk, and the launch each session recorded.
 */

import { afterEach, describe, expect, test } from "bun:test"
import { readdirSync } from "node:fs"
import { join } from "node:path"

import {
  FIXTURE_BRANCH,
  TEST_TIMEOUT_MS,
  cleanupIntents,
  closeWorlds,
  events,
  exists,
  expectOk,
  installContext,
  instruct,
  liveSessions,
  openWorld,
  rosterEntries,
  rpc,
  sessionById,
  statePath,
  until,
  waitForAgent,
} from "./world"

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("acceptance suite: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)

  const CODE_MODEL = "accounts/fireworks/routers/kimi-k3-us"
  const ADR_MODEL = "fireworks/accounts/fireworks/routers/kimi-k3-us"
  const MODEL_ROUTE_ERROR =
    "The worker model route is invalid: expected provider/model, e.g. fireworks/accounts/fireworks/routers/kimi-k3-us."

  const reviewPlan = {
    lanes: [
      {
        tag: "code",
        agent: "reporter",
        goal: "Read the diff for correctness",
        model: CODE_MODEL,
        workspace: { mode: "shared", branch: FIXTURE_BRANCH },
      },
      {
        tag: "adr",
        agent: "reporter",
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
      await installContext(world, "workers")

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
      await installContext(world, "workers")

      const started = await expectOk(world, "actions.workers.delegate", {
        role: "frontline",
        goal: "Run ai-pr-review on PR #101. [agent:idle#front]",
      })
      expect(started).toEqual({
        sessionId: expect.any(String),
        slot: expect.any(String),
      })
      await waitForAgent(world, "front", "start")

      const session = sessionById(world, started.sessionId)
      expect(session.displayName.startsWith(`worker:${started.slot} · `)).toBe(true)
      expect(session.displayName).toContain("Run ai-pr-review on PR #101.")
      expect(session.card.context).toEqual({
        title: "frontline worker",
        chips: ["monorepo", "main"],
        tone: "active",
      })
      expect(
        exists(statePath(world, "workers", "workspaces", started.slot, "checkout", ".git")),
      ).toBe(true)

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
          cwd: statePath(world, "workers", "workspaces", started.slot, "checkout"),
        },
      })
    }, TEST_TIMEOUT_MS)
  })

  describe("A5/A6 — the coordinator delegates nested background lanes", () => {
    test("each lane is rostered under its supervisor and launches with its multi-segment model route", async () => {
      const world = await openWorld()
      await installContext(world, "workers")

      const coordinator = await expectOk(world, "actions.workers.delegate", {
        role: "frontline",
        goal: `Review PR #101 with ai-pr-review. [agent:coordinator#coord] ${instruct("plan", reviewPlan)}`,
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

      /* A6 tier one: the named route is on the process line the session
         recorded — the line a revive would replay, and the line `pgrep`
         reads on the devbox. */
      const launchOf = (goalFragment: string): string[] => {
        const lane = lanes.find((entry) => entry.goal.includes(goalFragment))!
        return sessionById(world, lane.sessionId).launch.args ?? []
      }
      /* The route is a `--model <route>` pair, and the brief still has the
         last word, so a named route never displaces the goal. */
      const code = launchOf("correctness")
      expect(code.slice(-3)).toEqual([
        "--model",
        CODE_MODEL,
        expect.stringContaining("Goal: Read the diff for correctness"),
      ])
      expect(code[code.length - 1]).toContain(
        `Your supervisor is Tend session ${coordinator.sessionId}`,
      )
      expect(launchOf("ADR impact").slice(-3, -1)).toEqual([
        "--model",
        ADR_MODEL,
      ])
      /* The frontline Worker named no route, so it keeps the profile's. */
      expect(
        sessionById(world, coordinator.sessionId).launch.args,
      ).not.toContain("--model")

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
      await installContext(world, "workers")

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
      await installContext(world, "workers")

      await expectOk(world, "actions.workers.delegate", {
        role: "frontline",
        goal: `Review PR #101. [agent:coordinator#coord] ${instruct("plan", reviewPlan)}`,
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

      /* A third shared lane whose spawn refuses: the delegation is retracted
         and the shared checkout — which it did not create — is untouched. */
      const refused = await rpc(world, "actions.workers.delegate", {
        role: "background",
        goal: "A lane that cannot start [agent:refuse#gone]",
        workspace: { mode: "shared", branch: FIXTURE_BRANCH },
      })
      expect(refused.status).toBe(400)
      expect(refused.body.error.message).toContain(
        "The acceptance terminal refused this launch.",
      )
      expect(exists(join(shared, ".git"))).toBe(true)
      expect(
        readdirSync(sharedRoot).filter((entry) => !entry.startsWith(".")),
      ).toHaveLength(1)
      expect(
        (await rosterEntries(world)).filter(
          (entry) => entry.sessionId === undefined,
        ),
      ).toEqual([])
      expect(await cleanupIntents(world)).toEqual([])
      expect(
        events(world).filter((event) => event.tag === "gone"),
      ).toHaveLength(1)
      expect(liveSessions(world)).toHaveLength(3)
    }, TEST_TIMEOUT_MS)
  })
}
