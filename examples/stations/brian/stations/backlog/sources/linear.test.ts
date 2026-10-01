/**
 * Linear as the Backlog's ticket source, over recorded and sanitized pages
 * from THE: what Linear says about a ticket → what the ticket reads; what
 * the saved filter lists; what one comment, one new ticket and one update
 * cost on the wire and carry.
 */

import { describe, expect, test } from "bun:test"

import type { ManagedCommandRunner } from "../lib/managed-command"
import { DEFAULT_FILTER, type Filter, type Patch, type Ticket } from "./contract"
import { filterOf } from "./linear-filter"
import { decodeTicket, linearSource, TEAM_FACTS_TTL_MS } from "./linear"
import pages from "./fixtures/issues-page.json"
import search from "./fixtures/search.json"
import team from "./fixtures/team.json"

type Node = Record<string, unknown> & { identifier: string; state: { name: string; type: string } }
type Call = { op: string; variables: Record<string, unknown> }

const PAGES = pages.pages as unknown as Array<{ data: { issues: { nodes: Node[]; pageInfo: { hasNextPage: boolean; endCursor: string } } } }>
const LISTED: Node[] = PAGES.flatMap((page) => page.data.issues.nodes)
const FOUND: Node[] = (search as unknown as { data: { searchIssues: { nodes: Node[] } } }).data.searchIssues.nodes
const VIEWER = "user-me"
const NOW = Date.parse("2026-09-15T10:00:00Z")

const node = (identifier: string): Node => {
  const found = [...LISTED, ...FOUND].find((candidate) => candidate.identifier === identifier)
  if (found === undefined) throw new Error(`${identifier} is not in the fixtures.`)
  return found
}

const OP = /^(?:query|mutation) (\w+)/

/** A Linear that answers each operation from the recordings, remembers every call, and can be told to answer otherwise. */
const linear = (answers: Partial<Record<string, (variables: Record<string, unknown>, call: number) => unknown>> = {}) => {
  const calls: Call[] = []
  let now = NOW
  const stock: Record<string, (variables: Record<string, unknown>) => unknown> = {
    BacklogTeam: () => team,
    BacklogIssues: (variables) => (variables.after === null ? PAGES[0] : PAGES[PAGES.findIndex((page) => page.data.issues.pageInfo.endCursor === variables.after) + 1]),
    BacklogRead: (variables) => {
      const found = [...LISTED, ...FOUND].find((candidate) => candidate.identifier === variables.id)
      return found === undefined ? { errors: [{ message: "Entity not found: Issue" }], data: null } : { data: { issue: found } }
    },
    BacklogSearch: () => search,
    BacklogComment: () => ({ data: { commentCreate: { success: true, comment: { id: "comment-new-1" } } } }),
    BacklogCreate: () => ({ data: { issueCreate: { success: true, issue: { id: "issue-new-1", identifier: "THE-100" } } } }),
    BacklogUpdate: () => ({ data: { issueUpdate: { success: true } } }),
    BacklogDelete: () => ({ data: { issueDelete: { success: true } } }),
  }
  const runner: ManagedCommandRunner = {
    run: async (argv) => {
      const op = OP.exec(argv[2] ?? "")?.[1] ?? "?"
      const variables = JSON.parse(argv[4] ?? "{}") as Record<string, unknown>
      calls.push({ op, variables })
      const answer = (answers[op] ?? stock[op] ?? (() => ({ errors: [{ message: `no ${op}` }] })))(variables, calls.filter((call) => call.op === op).length)
      return { exitCode: 0, stdout: JSON.stringify(answer), stderr: "" }
    },
  }
  const source = linearSource({ runner, team: "THE", now: () => now })
  return {
    source,
    calls,
    ops: () => calls.map((call) => call.op),
    last: (op: string) => calls.filter((call) => call.op === op).at(-1)?.variables,
    wait: (ms: number) => { now += ms },
  }
}

const ticket = (identifier: string): Ticket => decodeTicket(node(identifier))

describe("what Linear says → what the ticket reads", () => {
  test("status is the team's state, one word each — In review is its own word, Triage lands with Backlog, Canceled reads done", () => {
    expect(ticket("THE-1")).toMatchObject({ status: "inReview", state: "In Review" })
    expect(ticket("THE-2")).toMatchObject({ status: "inProgress", state: "In Progress" })
    expect(ticket("THE-3")).toMatchObject({ status: "prioritized", state: "Prioritized" })
    expect(ticket("THE-4")).toMatchObject({ status: "backlog", state: "Backlog" })
    expect(decodeTicket({ ...node("THE-4"), state: { id: "state-triage", name: "Triage", type: "triage" } })).toMatchObject({ status: "triage", state: "Triage" })
    expect(ticket("THE-20")).toMatchObject({ status: "done", state: "Done" })
    expect(ticket("THE-28")).toMatchObject({ status: "done", state: "Canceled" })
  })

  test("a state type the contract has no word for is refused, never guessed", () => {
    expect(() => decodeTicket({ ...node("THE-4"), state: { id: "state-x", name: "Blocked", type: "blocked" } })).toThrow("Linear returned an invalid response.")
  })

  test("priority is Linear's 0–4 as words", () => {
    expect(ticket("THE-1").priority).toBe("none")
    expect(ticket("THE-3").priority).toBe("urgent")
    expect(ticket("THE-2").priority).toBe("high")
    expect(ticket("THE-11").priority).toBe("medium")
    expect(ticket("THE-12").priority).toBe("low")
    expect(() => decodeTicket({ ...node("THE-4"), priority: 5 })).toThrow("Linear returned an invalid response.")
  })

  test("the cycle is a number on the row, or none", () => {
    expect(ticket("THE-1").cycle).toBe(27)
    expect(ticket("THE-4").cycle).toBeNull()
  })

  test("a sub-issue names its parent", () => {
    expect(ticket("THE-14").parent).toBe("THE-15")
    expect(ticket("THE-1").parent).toBeNull()
  })

  test("comments read oldest first with their ids, and the text a spec is written over carries them", () => {
    const read = ticket("THE-2")
    expect(read.comments).toEqual([
      { id: "comment-the-2-3", body: "Comment 3 on THE-2.", at: "2026-09-15T00:49:29.785Z" },
      { id: "comment-the-2-2", body: "Comment 2 on THE-2.", at: "2026-09-15T00:55:55.085Z" },
      { id: "comment-the-2-1", body: "Comment 1 on THE-2.", at: "2026-09-15T00:58:55.960Z" },
    ])
    expect(read.text).toBe(`${read.title}\n\n${read.body}\n\nComment 3 on THE-2.\n\nComment 2 on THE-2.\n\nComment 1 on THE-2.`)
    expect(ticket("THE-1").comments).toEqual([])
  })

  test("only a blocker still open blocks; one already done blocks nothing", () => {
    expect(ticket("THE-5").blockedBy).toEqual(["THE-6"])
    expect(ticket("THE-13").blockedBy).toEqual(["THE-12"])
    expect(ticket("THE-1").blockedBy).toEqual([])
  })

  test("Brian is me whoever he is on Linear, anyone else by name, nobody null", () => {
    expect(ticket("THE-1").assignee).toBe("me")
    expect(ticket("THE-2").assignee).toBe("member-2")
    expect(decodeTicket({ ...node("THE-11"), assignee: null }).assignee).toBeNull()
  })

  test("the project, the url and the last change read as Linear holds them", () => {
    expect(ticket("THE-1")).toMatchObject({ project: "Project 1", url: "https://linear.app/acme/issue/THE-1/ticket-1", updatedAt: node("THE-1").updatedAt, isGone: false })
    expect(ticket("THE-11").project).toBeNull()
  })

  test("a node missing its name, its title or its state is refused", () => {
    expect(() => decodeTicket({ ...node("THE-1"), identifier: "" })).toThrow("Linear returned an invalid response.")
    expect(() => decodeTicket({ ...node("THE-1"), title: undefined })).toThrow("Linear returned an invalid response.")
    expect(() => decodeTicket({ ...node("THE-1"), state: null })).toThrow("Linear returned an invalid response.")
    expect(() => decodeTicket({ ...node("THE-1"), comments: undefined })).toThrow("Linear returned an invalid response.")
  })
})

describe("what the saved filter lists", () => {
  test("the pages join into one listing, in Linear's order, with the team read once before", async () => {
    const world = linear()
    const listed = await world.source.list(DEFAULT_FILTER)
    expect(listed.map((ticket) => ticket.id)).toEqual(["THE-1", "THE-2", "THE-3", "THE-4", "THE-5", "THE-11", "THE-12", "THE-13", "THE-14"])
    expect(world.ops()).toEqual(["BacklogTeam", "BacklogIssues", "BacklogIssues"])
    expect(world.calls[1]!.variables.after).toBeNull()
    expect(world.calls[2]!.variables.after).toBe("cursor-page-1")
  })

  test("the filter reaches Linear as the query — the team's own state ids under the statuses", async () => {
    const world = linear()
    const filter: Filter = { clauses: [{ assignee: { id: "user-7" }, cycle: { number: 26 }, status: ["inProgress", "inReview"], project: ["Project 5"] }] }
    await world.source.list(filter)
    const states = [{ id: "state-in-progress", status: "inProgress" as const }, { id: "state-in-review", status: "inReview" as const }]
    expect(world.last("BacklogIssues")?.filter).toEqual(filterOf(filter, "THE", states))
    expect(world.last("BacklogIssues")?.filter).toEqual({
      and: [{ team: { key: { eq: "THE" } } }, { or: [{ and: [{ assignee: { id: { eq: "user-7" } } }, { cycle: { number: { eq: 26 } } }, { state: { id: { in: ["state-in-progress", "state-in-review"] } } }, { project: { name: { in: ["Project 5"] } } }] }] }],
    })
  })

  test("a page that points back to a cursor already followed is refused, and so is a ticket listed twice", async () => {
    const looping = linear({ BacklogIssues: () => PAGES[0] })
    await expect(looping.source.list(DEFAULT_FILTER)).rejects.toThrow("Linear returned an invalid response.")
    const twice = linear({ BacklogIssues: (_variables, call) => (call === 1 ? PAGES[0] : { data: { issues: { nodes: [node("THE-1")], pageInfo: { hasNextPage: false, endCursor: "cursor-page-2" } } } }) })
    await expect(twice.source.list(DEFAULT_FILTER)).rejects.toThrow("Linear returned an invalid response.")
  })

  test("a page Linear refuses is refused in Linear's words", async () => {
    const refused = linear({ BacklogIssues: () => ({ errors: [{ message: "Query too complex" }], data: null }) })
    await expect(refused.source.list(DEFAULT_FILTER)).rejects.toThrow("Linear refused: Query too complex")
  })
})

describe("the reads the verbs need", () => {
  test("one ticket is read by its name, whatever the filter lists; a name Linear does not know is refused", async () => {
    const world = linear()
    expect(await world.source.read("THE-20")).toMatchObject({ id: "THE-20", status: "done" })
    expect(world.last("BacklogRead")).toEqual({ id: "THE-20" })
    await expect(world.source.read("THE-999")).rejects.toThrow("Linear refused: Entity not found: Issue")
  })

  test("a search covers every state of the team, done and canceled included, twenty at most", async () => {
    const world = linear()
    const found = await world.source.search("dedup")
    expect(found.map((ticket) => [ticket.id, ticket.status, ticket.state])).toEqual([
      ["THE-18", "backlog", "Backlog"], ["THE-20", "done", "Done"], ["THE-28", "done", "Canceled"], ["THE-29", "done", "Done"], ["THE-30", "done", "Done"], ["THE-33", "prioritized", "Prioritized"],
    ])
    expect(world.last("BacklogSearch")).toEqual({ term: "dedup", filter: { team: { key: { eq: "THE" } } } })
  })

  test("the facets are the team's members, its open projects and the three relative cycles, read once an hour", async () => {
    const world = linear()
    const facets = await world.source.facets()
    expect(facets.members).toEqual([{ id: "user-me", name: "me", isMe: true }, { id: "user-5", name: "member-7", isMe: false }, { id: "user-6", name: "member-8", isMe: false }, { id: "user-7", name: "member-9", isMe: false }])
    expect(facets.projects.map((project) => project.name)).toEqual(["Project 6", "Project 2", "Project 7", "Project 8", "Project 9"])
    expect(facets.cycles).toMatchObject([
      { number: 26, isCurrent: false, isNext: false, isPrevious: true },
      { number: 27, isCurrent: true, isNext: false, isPrevious: false, startsAt: "2026-09-07T07:00:00.000Z", endsAt: "2026-09-21T07:00:00.000Z" },
      { number: 28, isCurrent: false, isNext: true, isPrevious: false },
    ])
    await world.source.facets()
    await world.source.list(DEFAULT_FILTER)
    expect(world.ops().filter((op) => op === "BacklogTeam")).toHaveLength(1)
    world.wait(TEAM_FACTS_TTL_MS)
    await world.source.facets()
    expect(world.ops().filter((op) => op === "BacklogTeam")).toHaveLength(2)
  })
})

describe("what a write costs and carries", () => {
  test("a comment on a listed ticket is one request on the ticket's UUID, and answers the comment's id", async () => {
    const world = linear()
    await world.source.list(DEFAULT_FILTER)
    const before = world.calls.length
    expect(await world.source.comment("THE-2", "Question from Spec: CSV or JSON?")).toBe("comment-new-1")
    expect(world.calls.slice(before)).toEqual([{ op: "BacklogComment", variables: { issueId: "issue-2", body: "Question from Spec: CSV or JSON?" } }])
  })

  test("a comment on a ticket never listed reads it first, once", async () => {
    const world = linear()
    await world.source.comment("THE-20", "first")
    await world.source.comment("THE-20", "second")
    expect(world.ops()).toEqual(["BacklogRead", "BacklogComment", "BacklogComment"])
  })

  test("a new ticket is the team's, Brian's, under its parent, at its priority — and answers its name", async () => {
    const world = linear()
    await world.source.list(DEFAULT_FILTER)
    expect(await world.source.create({ title: "Export as CSV", body: "One button.", parent: "THE-1", priority: "high" })).toBe("THE-100")
    expect(world.last("BacklogCreate")).toEqual({ input: { teamId: "team-the", title: "Export as CSV", description: "One button.", assigneeId: VIEWER, parentId: "issue-1", priority: 2 } })
    const before = world.calls.length
    await world.source.update("THE-100", { status: "inProgress" })
    expect(world.calls.slice(before)).toEqual([{ op: "BacklogUpdate", variables: { id: "issue-new-1", input: { stateId: "state-in-progress" } } }])
  })

  test("a new ticket with no parent and no priority carries neither", async () => {
    const world = linear()
    await world.source.create({ title: "A thought", body: "" })
    expect(world.last("BacklogCreate")).toEqual({ input: { teamId: "team-the", title: "A thought", description: "", assigneeId: VIEWER } })
  })

  test("a ticket removed goes to Linear's trash — one issueDelete on the UUID the create remembered, never permanently; a refusal is thrown", async () => {
    const world = linear()
    await world.source.create({ title: "A thought", body: "" })
    await world.source.remove("THE-100")
    expect(world.calls.at(-1)).toEqual({ op: "BacklogDelete", variables: { id: "issue-new-1" } })
    const refusing = linear({ BacklogDelete: () => ({ data: { issueDelete: { success: false } } }) })
    await refusing.source.create({ title: "A thought", body: "" })
    await expect(refusing.source.remove("THE-100")).rejects.toThrow("Linear returned an invalid response.")
  })

  const relations = (nodes: unknown[]) => () => ({ data: { issue: { id: "issue-13", inverseRelations: { nodes } } } })
  const BLOCKING = { id: "relation-1", type: "blocks", issue: { id: "issue-11", identifier: "THE-11" } }
  const RELATED = { id: "relation-2", type: "related", issue: { id: "issue-11", identifier: "THE-11" } }

  test("unblocking deletes the relation by which one ticket blocks another — only that one, only a blocking one; with none standing, it deletes nothing", async () => {
    const world = linear({ BacklogBlockers: relations([BLOCKING, RELATED, { ...BLOCKING, id: "relation-3", issue: { id: "issue-12", identifier: "THE-12" } }]), BacklogUnblock: () => ({ data: { issueRelationDelete: { success: true } } }) })
    await world.source.unblock("THE-13", "THE-11")
    expect(world.calls).toEqual([{ op: "BacklogBlockers", variables: { id: "THE-13" } }, { op: "BacklogUnblock", variables: { id: "relation-1" } }])
    const clear = linear({ BacklogBlockers: relations([RELATED]) })
    await clear.source.unblock("THE-13", "THE-11")
    expect(clear.ops()).toEqual(["BacklogBlockers"])
    const refusing = linear({ BacklogBlockers: relations([BLOCKING]), BacklogUnblock: () => ({ data: { issueRelationDelete: { success: false } } }) })
    await expect(refusing.source.unblock("THE-13", "THE-11")).rejects.toThrow("Linear returned an invalid response.")
  })

  test("blocking again makes the blocker block the ticket once — the blocker's UUID read, the ticket's from its relations; one standing already is left", async () => {
    const world = linear({ BacklogBlockers: relations([RELATED]), BacklogBlock: () => ({ data: { issueRelationCreate: { success: true } } }) })
    await world.source.block("THE-13", "THE-1")
    expect(world.calls.at(-1)).toEqual({ op: "BacklogBlock", variables: { input: { issueId: "issue-1", relatedIssueId: "issue-13", type: "blocks" } } })
    const standing = linear({ BacklogBlockers: relations([BLOCKING]) })
    await standing.source.block("THE-13", "THE-11")
    expect(standing.ops()).toEqual(["BacklogBlockers"])
  })

  const written = async (patch: Patch) => {
    const world = linear()
    await world.source.list(DEFAULT_FILTER)
    await world.source.update("THE-3", patch)
    return world.last("BacklogUpdate")
  }

  test("a status is written as the team's state: Now is In Progress, Next Prioritized, Later Backlog, done is Done and never Canceled", async () => {
    expect(await written({ status: "inProgress" })).toEqual({ id: "issue-3", input: { stateId: "state-in-progress" } })
    expect(await written({ status: "inReview" })).toEqual({ id: "issue-3", input: { stateId: "state-in-review" } })
    expect(await written({ status: "prioritized" })).toEqual({ id: "issue-3", input: { stateId: "state-prioritized" } })
    expect(await written({ status: "backlog" })).toEqual({ id: "issue-3", input: { stateId: "state-backlog" } })
    expect(await written({ status: "triage" })).toEqual({ id: "issue-3", input: { stateId: "state-triage" } })
    expect(await written({ status: "done" })).toEqual({ id: "issue-3", input: { stateId: "state-done" } })
  })

  test("a priority word is written as Linear's number", async () => {
    expect(await written({ priority: "urgent" })).toEqual({ id: "issue-3", input: { priority: 1 } })
    expect(await written({ priority: "none" })).toEqual({ id: "issue-3", input: { priority: 0 } })
  })

  test("me is the viewer, a member is by id, null unassigns", async () => {
    expect(await written({ assignee: "me" })).toEqual({ id: "issue-3", input: { assigneeId: VIEWER } })
    expect(await written({ assignee: "user-7" })).toEqual({ id: "issue-3", input: { assigneeId: "user-7" } })
    expect(await written({ assignee: null })).toEqual({ id: "issue-3", input: { assigneeId: null } })
  })

  test("a parent is written by its UUID — read first when it was never listed — and null detaches", async () => {
    expect(await written({ parent: "THE-1" })).toEqual({ id: "issue-3", input: { parentId: "issue-1" } })
    expect(await written({ parent: null })).toEqual({ id: "issue-3", input: { parentId: null } })
    const world = linear()
    await world.source.list(DEFAULT_FILTER)
    await world.source.update("THE-3", { parent: "THE-20" })
    expect(world.ops().slice(-2)).toEqual(["BacklogRead", "BacklogUpdate"])
    expect(world.last("BacklogUpdate")).toEqual({ id: "issue-3", input: { parentId: "issue-11" } })
  })

  test("the title and the body are written as the title and the description, all fields in one update", async () => {
    expect(await written({ title: "Export as CSV", body: "One button.", priority: "low", status: "prioritized" })).toEqual({ id: "issue-3", input: { stateId: "state-prioritized", priority: 4, title: "Export as CSV", description: "One button." } })
  })

  test("a project move is written by the project's id, a cycle by the cycle's id, an estimate as it is; a project or cycle the team does not have is refused by name", async () => {
    expect(await written({ project: "Project 2" })).toEqual({ id: "issue-3", input: { projectId: "project-2" } })
    expect(await written({ project: null })).toEqual({ id: "issue-3", input: { projectId: null } })
    expect(await written({ cycle: 28, estimate: 3 })).toEqual({ id: "issue-3", input: { cycleId: "cycle-28", estimate: 3 } })
    expect(await written({ cycle: null })).toEqual({ id: "issue-3", input: { cycleId: null } })
    await expect(written({ project: "Nowhere" })).rejects.toThrow("THE has no open project named Nowhere.")
    await expect(written({ cycle: 99 })).rejects.toThrow("THE has no cycle 99 among the previous, current and next.")
  })

  test("an update Linear does not confirm is refused", async () => {
    const world = linear({ BacklogUpdate: () => ({ data: { issueUpdate: { success: false } } }) })
    await world.source.list(DEFAULT_FILTER)
    await expect(world.source.update("THE-3", { priority: "low" })).rejects.toThrow("Linear returned an invalid response.")
  })
})
