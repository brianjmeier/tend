import { realStationIo } from "../lib/station-io";
/**
 * The adapter against the real THE, with `linear` on PATH.
 *
 *   BACKLOG_SMOKE=1      — read-only: the viewer, the state table, the cycles,
 *                          the default scope page by page, the facets, a search,
 *                          a point read; the largest page is reported.
 *   BACKLOG_SMOKE=write  — the mutations, once, on tickets `create` makes itself
 *                          and cancels by hand at the end; the exchange is printed.
 *
 * Skipped otherwise, so the suite stays hermetic.
 */

import { describe, expect, test } from "bun:test"

import { runJson, type ManagedCommandHost, type ManagedCommandRunner } from "../lib/managed-command";
import { DEFAULT_FILTER, STATUSES, type Facets, type Ticket } from "./contract"
import { linearSource } from "./linear"

const SMOKE = process.env.BACKLOG_SMOKE ?? ""
const READS = SMOKE === "1" || SMOKE === "write"
const WRITES = SMOKE === "write"
const TEAM = process.env.BACKLOG_TEAM ?? "THE"

const host: ManagedCommandHost = {
  manage: async (start) => {
    const { result, teardown } = start()
    try {
      return await result
    } finally {
      await teardown()
    }
  },
}

/** The real runner, with every answer's size remembered. */
const measured = () => {
  const inner = realStationIo(process.env).commands(host, { timeoutMs: 60_000 })
  const sizes: number[] = []
  const runner: ManagedCommandRunner = {
    run: async (argv, options) => {
      const result = await inner.run(argv, options)
      sizes.push(result.stdout.length)
      return result
    },
  }
  return { runner, sizes }
}

const say = (...words: unknown[]) => { console.log("[smoke]", ...words) }
/** Three pages with comments take seconds; the mutations a minute. */
const PATIENCE_MS = 180_000

describe.skipIf(!READS)("Linear, read-only", () => {
  const { runner, sizes } = measured()
  const source = linearSource({ runner, team: TEAM, now: Date.now })
  let facets: Facets
  let listed: Ticket[]

  test("the team has one state to write every status as, and one current and one next cycle", async () => {
    facets = await source.facets()
    say("members", facets.members.length, "me:", facets.members.find((member) => member.isMe)?.name)
    say("projects", facets.projects.length)
    say("cycles", facets.cycles.map((cycle) => `${cycle.number}${cycle.isCurrent ? " current" : ""}${cycle.isNext ? " next" : ""}${cycle.isPrevious ? " previous" : ""}`).join(" · "))
    expect(facets.members.filter((member) => member.isMe)).toHaveLength(1)
    expect(facets.cycles.filter((cycle) => cycle.isCurrent)).toHaveLength(1)
    expect(facets.cycles.filter((cycle) => cycle.isNext)).toHaveLength(1)
  }, PATIENCE_MS)

  test("the default scope lists page by page, every ticket decoding", async () => {
    const before = sizes.length
    listed = await source.list(DEFAULT_FILTER)
    const pages = sizes.slice(before)
    say("listed", listed.length, "tickets in", pages.length, "pages; largest page", Math.max(...pages), "bytes")
    say("by status", JSON.stringify(Object.fromEntries(STATUSES.map((status) => [status, listed.filter((ticket) => ticket.status === status).length]))))
    say("with comments", listed.filter((ticket) => (ticket.comments ?? []).length > 0).length, "· most comments", Math.max(...listed.map((ticket) => (ticket.comments ?? []).length)))
    say("blocked", listed.filter((ticket) => ticket.blockedBy.length > 0).length, "· in a cycle", listed.filter((ticket) => ticket.cycle !== null).length, "· mine", listed.filter((ticket) => ticket.assignee === "me").length)
    expect(listed.length).toBeGreaterThan(0)
    expect(new Set(listed.map((ticket) => ticket.id)).size).toBe(listed.length)
    expect(listed.every((ticket) => ticket.status !== "done")).toBe(true)
  }, PATIENCE_MS)

  test("a search covers every state, and a listed ticket reads back as listed", async () => {
    const found = await source.search("dedup")
    say("search 'dedup'", found.length, "found;", found.filter((ticket) => ticket.status === "done").length, "done")
    expect(found.length).toBeGreaterThan(0)
    const first = listed[0]!
    const read = await source.read(first.id)
    say("read", read.id, read.status, read.priority, `cycle ${read.cycle}`, `${(read.comments ?? []).length} comments`)
    expect(read).toEqual(first)
  }, PATIENCE_MS)
})

describe.skipIf(!WRITES)("Linear, the mutations once", () => {
  const { runner } = measured()
  const source = linearSource({ runner, team: TEAM, now: Date.now })

  test("create, comment and update every field on tickets create makes, then cancel them by hand", async () => {
    const parent = await source.create({ title: "Tend Backlog smoke — safe to ignore", body: "Made by the Backlog's Linear smoke; canceled by it a moment later.", priority: "low" })
    say("created", parent)
    const child = await source.create({ title: "Tend Backlog smoke — sub-issue", body: "", parent })
    say("created", child, "under", parent)
    expect(await source.read(child)).toMatchObject({ parent, assignee: "me", status: "triage" })

    const comment = await source.comment(parent, "Question from the smoke: does the comment come back with its id?")
    say("commented", comment)
    expect((await source.read(parent)).comments).toMatchObject([{ id: comment }])

    await source.update(parent, { priority: "high", title: "Tend Backlog smoke — retitled", body: "Rewritten." })
    expect(await source.read(parent)).toMatchObject({ priority: "high", title: "Tend Backlog smoke — retitled", body: "Rewritten." })
    say("updated priority · title · body")

    await source.update(parent, { assignee: null })
    expect((await source.read(parent)).assignee).toBeNull()
    await source.update(parent, { assignee: "me" })
    expect((await source.read(parent)).assignee).toBe("me")
    say("updated assignee null → me")

    await source.update(child, { parent: null })
    expect((await source.read(child)).parent).toBeNull()
    await source.update(child, { parent })
    expect((await source.read(child)).parent).toBe(parent)
    say("updated parent null → parent")

    for (const status of ["prioritized", "inProgress", "inReview", "done"] as const) {
      await source.update(parent, { status })
      const read = await source.read(parent)
      say("status", status, "→", read.state)
      expect(read.status).toBe(status)
    }

    const team = await runJson(runner, ["linear", "api", `query { team(id: "${TEAM}") { states(filter: { type: { eq: "canceled" } }) { nodes { id } } } }`]) as { data: { team: { states: { nodes: { id: string }[] } } } }
    const canceled = team.data.team.states.nodes[0]!.id
    for (const id of [child, parent]) {
      const issue = await runJson(runner, ["linear", "api", `query { issue(id: "${id}") { id } }`]) as { data: { issue: { id: string } } }
      await runJson(runner, ["linear", "api", `mutation { issueUpdate(id: "${issue.data.issue.id}", input: { stateId: "${canceled}" }) { success } }`])
      say("canceled", id, "→", (await source.read(id)).state)
    }
  }, PATIENCE_MS)
})
