
import { afterEach, describe, expect, test } from "bun:test"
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
  }

  const checkoutReady = (world: World) => until("the checkout station to draw", () =>
    region(world, "checkouts") === null ? undefined : true,
  )

  describe("A1 — discovery draws objects and starts nothing", () => {
    test("two loop turns over Planner create no session, clone or process", async () => {
      const world = await openWorld()
      await setTickets(world, [
        { identifier: "TEN-2135", title: "Plan the thing", project: "Tend", url: "https://linear.app/tend/issue/TEN-2135" },
      ])
      await installStation(world, "planner")

      await until("the tickets to be drawn", () => {
        const drawn = region(world, "planner")
        return drawn?.sections?.length === 1 ? drawn : undefined
      })
      const linearReads = (): number => events(world).filter((event) => event.kind === "linear").length
      const firstTurn = linearReads()
      await reloadStation(world, "planner")
      await until("the loop to take a second turn", () => linearReads() > firstTurn ? true : undefined)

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

      expect(liveSessions(world)).toEqual([])
      expect(exists(statePath(world, "planner", "workspaces"))).toBe(false)
      const kinds = events(world).map((event) => event.kind)
      expect(kinds).not.toContain("spawn")
      expect(kinds).not.toContain("git-transport")
      expect(linearReads()).toBeGreaterThanOrEqual(2)
    }, TEST_TIMEOUT_MS)
  })

  describe("A2 — explicit approval prepares the workspace, then spawns", () => {
    test("review point-reads, clones, spawns in that order, and re-invoking reuses the session", async () => {
      const world = await openWorld()
      await setPullRequests(world, [openPullRequest])
      await installStation(world, "checkouts")
      await checkoutReady(world)
      const before = events(world).length

      const started = await expectOk(world, "actions.checkouts.review", {
        number: 101,
      })
      expect(started.id).toEqual(expect.any(String))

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
      expect(exists(statePath(world, "checkouts", "101", ".git"))).toBe(true)

      const again = await expectOk(world, "actions.checkouts.review", {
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
      await installStation(world, "checkouts")
      await checkoutReady(world)

      const refused = await rpc(world, "actions.checkouts.review", {
        number: 103,
      })
      expect(refused.status).toBe(400)
      expect(refused.body.error.message).toBe(
        "Pull request #103 is no longer open.",
      )
      expect(liveSessions(world)).toEqual([])
      expect(exists(statePath(world, "checkouts"))).toBe(false)
      expect(events(world).map((event) => event.kind)).not.toContain("spawn")
    }, TEST_TIMEOUT_MS)
  })

  describe("A4 — lifecycle hooks own the checkout", () => {
    test("archive removes the real checkout and restore recreates it", async () => {
      const world = await openWorld()
      await setPullRequests(world, [openPullRequest])
      await installStation(world, "checkouts")
      await checkoutReady(world)
      const { id } = await expectOk(world, "actions.checkouts.review", { number: 101 })
      const gitDirectory = statePath(world, "checkouts", "101", ".git")
      expect(exists(gitDirectory)).toBe(true)

      await expectOk(world, "sessions.archive", { id })
      expect(exists(gitDirectory)).toBe(false)

      await expectOk(world, "sessions.restore", { id })
      expect(exists(gitDirectory)).toBe(true)
    }, TEST_TIMEOUT_MS)
  })

  describe("the fixture stations are the shipped templates", () => {
    test("the installed source is byte-identical to the shipped template and only the machine is the suite's", async () => {
      const world = await openWorld()
      await installStation(world, "planner")
      const installed = join(world.stationsRoot, "planner")

      const entry = await Bun.file(join(installed, "tend.station.ts")).text()
      expect(entry).toContain('from "./source/tend.station"')
      expect(entry).toContain("fixtureCommands")
      expect(entry).toContain("planTicket(tend, ctx, input.identifier,")

      for (const relative of [
        "tend.station.ts",
        "command.ts",
        "linear.ts",
      ]) {
        expect(await Bun.file(join(installed, "source", relative)).text()).toBe(
          await Bun.file(join(EXAMPLE_STATIONS, "planner", relative)).text(),
        )
      }
    }, TEST_TIMEOUT_MS)
  })
}
