/**
 * A1–A3 of the case map in `tests/acceptance/README.md`.
 *
 * The shipped Planner and PR Reviewers sources run for real, with
 * `fixtures/services.ts` answering their `gh` and `linear` commands through
 * the examples' own command-runner dependency. What is being proved is the
 * negative: objects appear on the board and nothing else does — no session,
 * no clone, no process — until a user action asks for one, and even then only
 * after the point-read agrees.
 */

import { afterEach, describe, expect, test } from "bun:test"
import { readdirSync } from "node:fs"
import { join } from "node:path"

import {
  EXAMPLE_STATIONS,
  FIXTURE_BRANCH,
  closeWorlds,
  events,
  exists,
  expectOk,
  installStation,
  liveSessions,
  openWorld,
  region,
  reloadStation,
  rpc,
  setPullRequests,
  setTickets,
  statePath,
  TEST_TIMEOUT_MS,
  until,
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
  }

  describe("A1 — discovery draws objects and starts nothing", () => {
    test("two loop turns over PR Reviewers and Planner create no session, clone or process", async () => {
      const world = await openWorld()
      await setPullRequests(world, [
        openPullRequest,
        { ...openPullRequest, number: 102, title: "Merged already", state: "MERGED" },
      ])
      await setTickets(world, [
        { identifier: "TEN-2135", title: "Plan the thing", project: "Tend", url: "https://linear.app/tend/issue/TEN-2135" },
      ])
      await installStation(world, "pr-reviewers")
      await installStation(world, "planner")

      await until("the review requests to be drawn", () => {
        const drawn = region(world, "pr-reviewers")
        return drawn?.pullRequests?.length === 1 ? drawn : undefined
      })
      await until("the tickets to be drawn", () => {
        const drawn = region(world, "planner")
        return drawn?.sections?.length === 1 ? drawn : undefined
      })
      const serviceReads = (): { gh: number; linear: number } => {
        const kinds = events(world).map((event) => event.kind)
        return { gh: kinds.filter((kind) => kind === "gh").length, linear: kinds.filter((kind) => kind === "linear").length }
      }
      const firstTurn = serviceReads()
      await reloadStation(world, "pr-reviewers")
      await reloadStation(world, "planner")
      await until("both loops to take a second turn", () => {
        const reads = serviceReads()
        return reads.gh > firstTurn.gh && reads.linear > firstTurn.linear ? true : undefined
      })

      /* The objects are there, with their CI state, and the closed one is
         not — the search only ever asked for what is open. */
      expect(region(world, "pr-reviewers").pullRequests).toEqual([
        {
          number: 101,
          title: "Add the thing",
          url: "https://github.com/brianjmeier/michiadas/pull/101",
          state: "OPEN",
          headRefName: FIXTURE_BRANCH,
          baseRefName: "main",
          isCrossRepository: false,
          checks: { state: "failing", failing: ["ci"] },
        },
      ])
      expect(region(world, "planner").sections).toEqual([{
        label: "Tend",
        items: [{
          key: "TEN-2135",
          title: "Plan the thing",
          chips: ["TEN-2135"],
          href: "https://linear.app/tend/issue/TEN-2135",
          action: { label: "Plan", name: "plan", input: { identifier: "TEN-2135" } },
        }],
      }])

      /* And nothing else happened at all. */
      expect(liveSessions(world)).toEqual([])
      expect(exists(statePath(world, "pr-reviewers", "github.com", "brianjmeier", "michiadas"))).toBe(false)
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
      await installStation(world, "pr-reviewers")
      await until("the review requests to be drawn", () => {
        const drawn = region(world, "pr-reviewers")
        return drawn?.pullRequests?.length === 1 ? drawn : undefined
      })
      const before = events(world).length

      const started = await expectOk(world, "actions.pr-reviewers.review", {
        number: 101,
      })
      expect(started.id).toEqual(expect.any(String))

      /* The order is the contract: read the object, prepare the workspace,
         and only then put a session on the board. */
      const order = events(world)
        .slice(before)
        .map((event) => event.kind)
        .filter((kind) => kind === "gh" || kind === "git-transport" || kind === "spawn")
      expect(order[0]).toBe("gh")
      expect(order.indexOf("git-transport")).toBeGreaterThan(0)
      expect(order.indexOf("git-transport")).toBeLessThan(order.indexOf("spawn"))
      expect(order[order.length - 1]).toBe("spawn")

      const sessions = liveSessions(world)
      expect(sessions).toHaveLength(1)
      expect(sessions[0]!.displayName).toContain("#101")
      const workspaceRoot = statePath(world, "pr-reviewers", "github.com", "brianjmeier", "michiadas")
      const slots = readdirSync(workspaceRoot).filter(
        (entry) => !entry.startsWith("."),
      )
      expect(slots).toHaveLength(1)
      expect(
        exists(join(workspaceRoot, slots[0]!, ".git")),
      ).toBe(true)

      /* Pressing Review again reuses the session instead of cloning twice. */
      const again = await expectOk(world, "actions.pr-reviewers.review", {
        number: 101,
      })
      expect(again).toEqual({ id: started.id })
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
      await installStation(world, "pr-reviewers")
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
      expect(exists(statePath(world, "pr-reviewers", "github.com", "brianjmeier", "michiadas"))).toBe(false)
      expect(events(world).map((event) => event.kind)).not.toContain("spawn")
    }, TEST_TIMEOUT_MS)
  })

  describe("the fixture stations are the shipped templates", () => {
    test("the installed source is byte-identical to the shipped template and only the machine is the suite's", async () => {
      const world = await openWorld()
      await installStation(world, "pr-reviewers")
      const installed = join(world.stationsRoot, "pr-reviewers")

      const entry = await Bun.file(join(installed, "tend.station.ts")).text()
      expect(entry).toContain('from "./source/tend.station"')
      expect(entry).toContain("fixtureCommands")
      expect(entry).toContain("startReview(tend, ctx, input.number, workspaces(tend)")

      for (const relative of [
        "tend.station.ts",
        "command.ts",
        "workspaces.ts",
        "github.ts",
      ]) {
        expect(await Bun.file(join(installed, "source", relative)).text()).toBe(
          await Bun.file(join(EXAMPLE_STATIONS, "pr-reviewers", relative)).text(),
        )
      }
    }, TEST_TIMEOUT_MS)
  })
}
