/**
 * A1–A3 of the live-acceptance runbook, automated.
 *
 * Brian's Planner and PR Reviewers contexts run for real against fixture `gh`
 * and `linear` binaries. What is being proved is the negative: objects appear
 * on the canvas and nothing else does — no session, no clone, no process —
 * until a user action asks for one, and even then only after the point-read
 * agrees.
 */

import { afterEach, describe, expect, test } from "bun:test"
import { writeFile } from "node:fs/promises"
import { join } from "node:path"

import {
  BRIAN_CONTEXTS,
  FIXTURE_BRANCH,
  closeWorlds,
  events,
  exists,
  expectOk,
  installContext,
  liveSessions,
  openWorld,
  rpc,
  setPullRequests,
  setTickets,
  statePath,
  TEST_TIMEOUT_MS,
  until,
  type World,
} from "./world"

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("acceptance suite: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)

  const openPullRequest = {
    number: 101,
    title: "Add the thing",
    headRefName: FIXTURE_BRANCH,
    state: "OPEN" as const,
    checks: "failing" as const,
    reviewRequested: true,
  }

  const region = (world: World, contextId: string): any =>
    world.writer.current().contexts.find((context) => context.id === contextId)
      ?.view ?? null

  /** A second real loop run: an edit reloads the context and it runs again. */
  const runLoopAgain = async (world: World, name: string): Promise<void> => {
    const file = join(world.contextsRoot, name, "tend.context.ts")
    await writeFile(file, `${await Bun.file(file).text()}\n// second turn\n`)
    await world.host.tick()
  }

  describe("A1 — discovery draws objects and starts nothing", () => {
    test("two loop turns over PR Reviewers and Planner create no session, clone or process", async () => {
      const world = await openWorld()
      await setPullRequests(world, [
        openPullRequest,
        { ...openPullRequest, number: 102, title: "Merged already", state: "MERGED" },
      ])
      await setTickets(world, [
        { identifier: "THE-2135", title: "Plan the thing", project: "Tend" },
      ])
      await installContext(world, "pr-reviewers")
      await installContext(world, "planner")

      await until("the review requests to be drawn", () => {
        const drawn = region(world, "pr-reviewers")
        return drawn?.pullRequests?.length === 1 ? drawn : undefined
      })
      await until("the tickets to be drawn", () => {
        const drawn = region(world, "planner")
        return drawn?.tickets?.length === 1 ? drawn : undefined
      })
      await runLoopAgain(world, "pr-reviewers")
      await runLoopAgain(world, "planner")
      await until("the second turn to draw again", () => {
        const drawn = region(world, "pr-reviewers")
        return drawn?.pullRequests?.length === 1 ? drawn : undefined
      })

      /* The objects are there, with their CI state, and the closed one is
         not — the search only ever asked for what is open. */
      expect(region(world, "pr-reviewers").pullRequests).toEqual([
        {
          number: 101,
          title: "Add the thing",
          url: "https://github.com/get-theo-ai/monorepo/pull/101",
          state: "OPEN",
          headRefName: FIXTURE_BRANCH,
          baseRefName: "main",
          isCrossRepository: false,
          checks: { state: "failing", failing: ["ci"] },
        },
      ])
      expect(region(world, "planner").tickets).toEqual([
        {
          identifier: "THE-2135",
          title: "Plan the thing",
          url: "https://linear.app/theo/issue/THE-2135",
          project: "Tend",
        },
      ])

      /* And nothing else happened at all. */
      expect(liveSessions(world)).toEqual([])
      expect(exists(statePath(world, "pr-reviewers", "workspaces"))).toBe(false)
      expect(exists(statePath(world, "planner", "workspaces"))).toBe(false)
      const kinds = events(world).map((event) => event.kind)
      expect(kinds).not.toContain("spawn")
      expect(kinds).not.toContain("git-transport")
      expect(kinds.filter((kind) => kind === "gh").length).toBeGreaterThanOrEqual(2)
      expect(kinds.filter((kind) => kind === "linear").length).toBeGreaterThanOrEqual(2)
    }, TEST_TIMEOUT_MS)
  })

  describe("A2 — explicit approval prepares the workspace, then spawns", () => {
    test("review point-reads, clones, spawns in that order, and re-invoking reuses the session", async () => {
      const world = await openWorld()
      await setPullRequests(world, [openPullRequest])
      await installContext(world, "pr-reviewers")
      await until("the review requests to be drawn", () => {
        const drawn = region(world, "pr-reviewers")
        return drawn?.pullRequests?.length === 1 ? drawn : undefined
      })
      const before = events(world).length

      const started = await expectOk(world, "actions.pr-reviewers.review", {
        number: 101,
        branch: FIXTURE_BRANCH,
      })
      expect(started.sessionId).toEqual(expect.any(String))

      /* The order is the contract: read the object, prepare the workspace,
         and only then put a session on the canvas. */
      const order = events(world)
        .slice(before)
        .map((event) => event.kind)
        .filter((kind) => kind === "gh" || kind === "git-transport" || kind === "spawn")
      expect(order[0]).toBe("gh")
      expect(order[1]).toBe("git-transport")
      expect(order[order.length - 1]).toBe("spawn")

      const sessions = liveSessions(world)
      expect(sessions).toHaveLength(1)
      expect(sessions[0]!.displayName).toContain("#101")
      const slot = sessions[0]!.displayName.split(" · ")[0]!.split(":")[1]!
      expect(
        exists(statePath(world, "pr-reviewers", "workspaces", slot, "checkout", ".git")),
      ).toBe(true)

      /* Pressing Review again reuses the session instead of cloning twice. */
      const again = await expectOk(world, "actions.pr-reviewers.review", {
        number: 101,
        branch: FIXTURE_BRANCH,
      })
      expect(again).toEqual({ sessionId: started.sessionId })
      expect(liveSessions(world)).toHaveLength(1)
      expect(
        events(world).filter((event) => event.kind === "spawn"),
      ).toHaveLength(1)
    }, TEST_TIMEOUT_MS)
  })

  describe("A3 — a closed pull request is refused, not cloned", () => {
    test("review answers one sentence and leaves no workspace behind", async () => {
      const world = await openWorld()
      await setPullRequests(world, [
        { ...openPullRequest, number: 103, title: "Already merged", state: "MERGED" },
      ])
      await installContext(world, "pr-reviewers")
      await until("the empty region to be drawn", () =>
        region(world, "pr-reviewers") === null ? undefined : true,
      )

      const refused = await rpc(world, "actions.pr-reviewers.review", {
        number: 103,
      })
      expect(refused.status).toBe(400)
      expect(refused.body.error.message).toBe(
        "Pull request #103 is no longer open.",
      )
      expect(liveSessions(world)).toEqual([])
      expect(exists(statePath(world, "pr-reviewers", "workspaces"))).toBe(false)
      expect(events(world).map((event) => event.kind)).not.toContain("spawn")
    }, TEST_TIMEOUT_MS)
  })

  describe("the fixture contexts really are Brian's own code", () => {
    test("the installed source is byte-identical to his and only the machine is the suite's", async () => {
      const world = await openWorld()
      await installContext(world, "pr-reviewers")
      const installed = join(world.contextsRoot, "pr-reviewers")

      const entry = await Bun.file(join(installed, "tend.context.ts")).text()
      expect(entry).toContain('import real from "./source/tend.context"')
      expect(entry).toContain("machine: local({ terminal: acceptanceTerminal() })")

      for (const relative of [
        "tend.context.ts",
        "controller.ts",
        "lib/worker-delegation.ts",
        "lib/managed-workspaces.ts",
        "lib/github.ts",
      ]) {
        expect(await Bun.file(join(installed, "source", relative)).text()).toBe(
          await Bun.file(join(BRIAN_CONTEXTS, "pr-reviewers", relative)).text(),
        )
      }
    }, TEST_TIMEOUT_MS)
  })
}
