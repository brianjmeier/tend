
import { describe, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { isRecord } from "../lib/decode"
import type { ManagedCommandRunner } from "../lib/managed-command"
import { DEFAULT_FILTER, TicketNotFound, type Filter, type Patch, type Ticket } from "./contract"
import { createDueDateAsks, DUE_DATES } from "../due-dates"
import { filterOf } from "./linear-filter"
import { decodeTicket, INDEX_AT_MOST, INDEX_TTL_MS, linearSource, TEAM_FACTS_TTL_MS } from "./linear"
import pages from "./fixtures/issues-page.json"
import search from "./fixtures/search.json"
import team from "./fixtures/team.json"
import issueNotFound from "./fixtures/issue-not-found.json"
import sortOrder from "./fixtures/sort-order.json"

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

const exited = (exitCode: number, stdout: string, stderr: string) => ({ exited: { exitCode, stdout, stderr } })

const linear = (answers: Partial<Record<string, (variables: Record<string, unknown>, call: number) => unknown>> = {}) => {
  const calls: Call[] = []
  let now = NOW
  const stock: Record<string, (variables: Record<string, unknown>) => unknown> = {
    BacklogTeam: () => team,
    BacklogIssues: (variables) => (variables.after === null ? PAGES[0] : PAGES[PAGES.findIndex((page) => page.data.issues.pageInfo.endCursor === variables.after) + 1]),
    BacklogRead: (variables) => {
      const found = [...LISTED, ...FOUND].find((candidate) => candidate.identifier === variables.id)
      return found === undefined ? exited(1, JSON.stringify(issueNotFound), "") : { data: { issue: found } }
    },
    BacklogSearch: () => search,
    BacklogComment: () => ({ data: { commentCreate: { success: true, comment: { id: "comment-new-1" } } } }),
    BacklogCreate: () => ({ data: { issueCreate: { success: true, issue: { id: "issue-new-1", identifier: "THE-100" } } } }),
    BacklogUpdate: () => ({ data: { issueUpdate: { success: true } } }),
    BacklogRelate: () => ({ data: { issueRelationCreate: { success: true } } }),
  }
  const runner: ManagedCommandRunner = {
    run: async (argv) => {
      const op = OP.exec(argv[2] ?? "")?.[1] ?? "?"
      const variables = JSON.parse(argv[4] ?? "{}") as Record<string, unknown>
      calls.push({ op, variables })
      const answer = (answers[op] ?? stock[op] ?? (() => ({ errors: [{ message: `no ${op}` }] })))(variables, calls.filter((call) => call.op === op).length)
      if (isRecord(answer) && isRecord(answer.exited)) return answer.exited as { exitCode: number; stdout: string; stderr: string }
      return { exitCode: 0, stdout: JSON.stringify(answer), stderr: "" }
    },
  }
  const logged: string[] = []
  const source = linearSource({ runner, team: "THE", now: () => now, log: (line) => { logged.push(line) } })
  return {
    source,
    calls,
    logged,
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

  test("a ticket closed as a duplicate names its canonical ticket: Linear's duplicate relation first, else the first ticket a 'Squashed into' or 'Duplicate of' comment names; any other ticket names none", () => {
    const DUPLICATE = { id: "state-duplicate", name: "Duplicate", type: "duplicate" }
    const comment = (id: string, body: string, at: string) => ({ id, body, createdAt: at })
    const squashed = { nodes: [comment("c-1", "Looks small.", "2026-09-15T09:00:00Z"), comment("c-2", "Squashed into THE-113: one PR. See also THE-200.", "2026-09-15T10:00:00Z")] }
    const related = { nodes: [{ type: "related", relatedIssue: { identifier: "THE-7" } }, { type: "duplicate", relatedIssue: { identifier: "THE-120" } }] }
    expect(decodeTicket({ ...node("THE-4"), state: DUPLICATE, relations: related, comments: squashed })).toMatchObject({ status: "done", state: "Duplicate", duplicateOf: { of: "THE-120", said: null } })
    expect(decodeTicket({ ...node("THE-4"), state: DUPLICATE, comments: squashed })).toMatchObject({ duplicateOf: { of: "THE-113", said: "Squashed into THE-113: one PR. See also THE-200." } })
    expect(decodeTicket({ ...node("THE-4"), state: DUPLICATE, comments: { nodes: [comment("c-1", "duplicate of the-88", "2026-09-15T09:00:00Z")] } })).toMatchObject({ duplicateOf: { of: "THE-88" } })
    expect(decodeTicket({ ...node("THE-4"), state: DUPLICATE })).toMatchObject({ duplicateOf: null })
    expect(decodeTicket({ ...node("THE-28"), comments: squashed })).toMatchObject({ state: "Canceled", duplicateOf: null })
    expect(ticket("THE-2").duplicateOf).toBeNull()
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
    expect(decodeTicket(node("THE-4")).estimate).toBeNull()
    expect(decodeTicket({ ...node("THE-4"), estimate: 3 }).estimate).toBe(3)
    expect(() => decodeTicket({ ...node("THE-4"), estimate: "3" })).toThrow("Linear returned an invalid response.")
    expect(decodeTicket(node("THE-4")).labels).toEqual([])
    expect(decodeTicket({ ...node("THE-4"), labels: { nodes: [{ name: "follow-up" }, { name: "Bug" }] } }).labels).toEqual(["follow-up", "Bug"])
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
    expect(ticket("THE-1")).toMatchObject({ project: { id: "project-1", name: "Project 1" }, url: "https://linear.app/acme/issue/THE-1/ticket-1", updatedAt: node("THE-1").updatedAt, isGone: false })
    expect(ticket("THE-11").project).toBeNull()
  })

  test("a ticket carries Linear's manual order, the issue's sortOrder: a Float Linear always sends, in no relation to the order it lists issues in", () => {
    const asked = sortOrder.data.__type.fields.find((field) => field.name === "sortOrder")
    expect(asked?.type).toEqual({ kind: "NON_NULL", name: null, ofType: { kind: "SCALAR", name: "Float" } })
    const listed = sortOrder.data.issues.nodes.map((probed) => decodeTicket({ ...node("THE-1"), identifier: probed.identifier, sortOrder: probed.sortOrder }))
    expect(listed.map((read) => read.sortOrder)).toEqual(sortOrder.data.issues.nodes.map((probed) => probed.sortOrder))
    expect([...listed].sort((a, b) => a.sortOrder - b.sortOrder).map((read) => read.id)).not.toEqual(listed.map((read) => read.id))
    expect(() => decodeTicket({ ...node("THE-1"), sortOrder: null })).toThrow("Linear returned an invalid response.")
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

describe("the index other stations file a ticket's project by", () => {
  const indexed = (identifier: string, project: { id: string; name: string } | null) => ({ identifier, project })
  const page = (nodes: unknown[], endCursor: string | null = null) => ({ data: { issues: { nodes, pageInfo: { hasNextPage: endCursor !== null, endCursor } } } })

  test("every open or lately closed ticket, whatever the filter, under the team's key, a ticket in no project said so; open projects lead in Linear's order, a closed one a ticket names follows", async () => {
    const world = linear({
      BacklogIndex: (variables) => (variables.after === null
        ? page([indexed("THE-1", { id: "project-2", name: "Project 2" }), indexed("THE-40", { id: "project-old", name: "Shipped" })], "cursor-index-1")
        : page([indexed("THE-41", { id: "project-6", name: "Project 6" }), indexed("THE-42", null)])),
    })
    expect(await world.source.index()).toEqual({
      prefixes: ["THE"],
      projects: [{ id: "project-6", name: "Project 6" }, { id: "project-2", name: "Project 2" }, { id: "project-7", name: "Project 7" }, { id: "project-8", name: "Project 8" }, { id: "project-9", name: "Project 9" }, { id: "project-old", name: "Shipped" }],
      tickets: [{ key: "THE-1", project: "project-2" }, { key: "THE-40", project: "project-old" }, { key: "THE-41", project: "project-6" }, { key: "THE-42", project: null }],
    })
    expect(world.calls.filter((call) => call.op === "BacklogIndex").map((call) => call.variables.after)).toEqual([null, "cursor-index-1"])
    expect(world.last("BacklogIndex")?.filter).toEqual({
      team: { key: { eq: "THE" } },
      or: [{ state: { type: { nin: ["completed", "canceled", "duplicate"] } } }, { completedAt: { gte: "2026-08-16T10:00:00.000Z" } }, { canceledAt: { gte: "2026-08-16T10:00:00.000Z" } }],
    })
  })

  test("read once each five minutes; a page Linear refuses is refused in Linear's words", async () => {
    const world = linear({ BacklogIndex: () => page([indexed("THE-1", { id: "project-2", name: "Project 2" })]) })
    await world.source.index()
    await world.source.index()
    expect(world.ops().filter((op) => op === "BacklogIndex")).toHaveLength(1)
    world.wait(INDEX_TTL_MS)
    await world.source.index()
    expect(world.ops().filter((op) => op === "BacklogIndex")).toHaveLength(2)
    const refused = linear({ BacklogIndex: () => ({ errors: [{ message: "Query too complex" }], data: null }) })
    await expect(refused.source.index()).rejects.toThrow("Linear refused: Query too complex")
  })

  test("past its cap the index stops reading, says so in one line while it stays there, and a ticket past it is one the index does not know", async () => {
    let open = INDEX_AT_MOST + 1
    const world = linear({
      BacklogIndex: (variables) => {
        const from = variables.after === null ? 0 : Number(variables.after)
        const nodes = Array.from({ length: Math.max(0, Math.min(250, open - from)) }, (_, at) => indexed(`THE-${from + at + 1}`, null))
        return page(nodes, from + nodes.length < open ? String(from + nodes.length) : null)
      },
    })
    const capped = await world.source.index()
    expect(capped.tickets).toHaveLength(INDEX_AT_MOST)
    expect(capped.tickets.some((ticket) => ticket.key === `THE-${INDEX_AT_MOST + 1}`)).toBe(false)
    expect(world.logged).toEqual([`Linear's index of team THE reached its cap of ${INDEX_AT_MOST} open or lately closed tickets; a ticket past it is filed by no project until fewer stand.`])
    world.wait(INDEX_TTL_MS)
    await world.source.index()
    expect(world.logged).toHaveLength(1)
    open = 10
    world.wait(INDEX_TTL_MS)
    await world.source.index()
    open = INDEX_AT_MOST + 1
    world.wait(INDEX_TTL_MS)
    await world.source.index()
    expect(world.logged).toHaveLength(2)
  })
})

describe("a project desk's tickets", () => {
  const glance = (identifier: string, state: { name: string; type: string }, over: Record<string, unknown> = {}) => ({ identifier, title: `Ticket ${identifier}`, url: `https://linear.app/the/issue/${identifier}`, priority: 2, sortOrder: -3.5, state, cycle: { number: 42 }, ...over })
  const page = (nodes: unknown[]) => ({ data: { issues: { nodes, pageInfo: { hasNextPage: false, endCursor: null } } } })

  test("the open ones, or the closed ones, of one project by its id, with only what the desk shows", async () => {
    const world = linear({ BacklogProjectTickets: () => page([glance("THE-1", { name: "In Progress", type: "started" }), glance("THE-2", { name: "Todo", type: "unstarted" }, { cycle: null, url: null, priority: 0 })]) })
    expect(await world.source.projectTickets("project-2", "open")).toEqual([
      { id: "THE-1", title: "Ticket THE-1", url: "https://linear.app/the/issue/THE-1", priority: "high", status: "inProgress", state: "In Progress", cycle: 42, sortOrder: -3.5 },
      { id: "THE-2", title: "Ticket THE-2", url: null, priority: "none", status: "prioritized", state: "Todo", cycle: null, sortOrder: -3.5 },
    ])
    expect(world.last("BacklogProjectTickets")?.filter).toEqual({ team: { key: { eq: "THE" } }, project: { id: { eq: "project-2" } }, state: { type: { nin: ["completed", "canceled", "duplicate"] } } })
    await world.source.projectTickets("project-2", "closed")
    expect(world.last("BacklogProjectTickets")?.filter).toEqual({ team: { key: { eq: "THE" } }, project: { id: { eq: "project-2" } }, state: { type: { in: ["completed", "canceled", "duplicate"] } } })
    expect(world.ops()).toEqual(["BacklogProjectTickets", "BacklogProjectTickets"])
  })
})

describe("the due dates Backlog weighs", () => {
  const teamWith = (projects: unknown[]) => ({ data: { ...team.data, team: { ...team.data.team, projects: { nodes: projects } } } })
  const due = (identifier: string, dueDate: string | null, project: { id: string; name: string }) => ({ identifier, title: `Ticket ${identifier}`, dueDate, project })
  const page = (nodes: unknown[]) => ({ data: { issues: { nodes, pageInfo: { hasNextPage: false, endCursor: null } } } })
  const DEADLINES = { id: "p1", name: "Deadlines" }
  const LOOSE = { id: "p2", name: "Loose" }

  const MINE = { lead: { id: "user-me" } }

  test("a project's targetDate weighs all its open tickets, a ticket's dueDate the open ones due by it; read again only past the hour", async () => {
    const world = linear({
      BacklogTeam: () => teamWith([{ ...DEADLINES, ...MINE, targetDate: "2026-10-30" }, { ...LOOSE, ...MINE, targetDate: null }]),
      BacklogDueTickets: (variables) => {
        const filter = variables.filter as { project: { id?: { eq: string } } }
        return filter.project.id?.eq === "p1"
          ? page([due("THE-1", null, DEADLINES), due("THE-2", "2026-10-28", DEADLINES)])
          : page([due("THE-2", "2026-10-28", DEADLINES), due("THE-3", "2026-10-29", LOOSE)])
      },
    })
    expect(await world.source.dueDates()).toEqual([
      { project: { ...DEADLINES, lead: "user-me" }, due: "2026-10-30", open: [{ id: "THE-1", title: "Ticket THE-1" }, { id: "THE-2", title: "Ticket THE-2" }] },
      { project: { ...DEADLINES, lead: "user-me" }, due: "2026-10-28", open: [{ id: "THE-2", title: "Ticket THE-2" }] },
      { project: { ...LOOSE, lead: "user-me" }, due: "2026-10-29", open: [{ id: "THE-3", title: "Ticket THE-3" }] },
    ])
    expect(world.calls.filter((call) => call.op === "BacklogDueTickets").map((call) => call.variables.filter)).toEqual([
      { team: { key: { eq: "THE" } }, project: { id: { eq: "p1" } }, state: { type: { nin: ["completed", "canceled", "duplicate"] } } },
      { team: { key: { eq: "THE" } }, project: { null: false }, dueDate: { null: false }, state: { type: { nin: ["completed", "canceled", "duplicate"] } } },
    ])
    await world.source.dueDates()
    expect(world.ops().filter((op) => op === "BacklogDueTickets")).toHaveLength(2)
    world.wait(60 * 60 * 1_000)
    await world.source.dueDates()
    expect(world.ops().filter((op) => op === "BacklogDueTickets")).toHaveLength(4)
  })

  test("only projects the viewer leads are weighed: another person's project and one with no lead are left out, their ticket due dates too", async () => {
    const THEIRS = { id: "p3", name: "Client Reporting Pilots" }
    const UNLED = { id: "p4", name: "Unled" }
    const source = () => linear({
      BacklogTeam: () => teamWith([{ ...DEADLINES, ...MINE, targetDate: "2026-10-14" }, { ...THEIRS, lead: { id: "user-7" }, targetDate: "2026-10-14" }, { ...UNLED, lead: null, targetDate: "2026-10-14" }]),
      BacklogDueTickets: (variables) => {
        const filter = variables.filter as { project: { id?: { eq: string } } }
        const byProject: Record<string, unknown[]> = { p1: [due("THE-1", null, DEADLINES)], p3: [due("THE-5697", null, THEIRS)], p4: [due("THE-9", null, UNLED)] }
        return page(filter.project.id === undefined ? [due("THE-10", "2026-10-13", THEIRS)] : byProject[filter.project.id.eq] ?? [])
      },
    }).source
    expect(await source().dueDates()).toEqual([{ project: { ...DEADLINES, lead: "user-me" }, due: "2026-10-14", open: [{ id: "THE-1", title: "Ticket THE-1" }] }])
    const raised: string[] = []
    const asks = createDueDateAsks(join(mkdtempSync(join(tmpdir(), "backlog-due-")), "due-asks.json"), { ...DUE_DATES, hoursPerTicket: 40 }, () => Date.parse("2026-10-13T10:00:00-07:00"), () => {})
    await asks.pass(await source().dueDates(), () => "lead-1", { raise: async (_sessionId, request) => { raised.push(JSON.stringify(request)); return { id: `ask-${String(raised.length)}` } }, withdraw: null, open: [] })
    expect(raised).toHaveLength(1)
    expect(raised[0]).toContain("Deadlines")
  })

  test("a targetDate or dueDate that is not a calendar date is refused as an invalid answer", async () => {
    const badTarget = linear({ BacklogTeam: () => teamWith([{ ...DEADLINES, targetDate: "soon" }]) })
    await expect(badTarget.source.dueDates()).rejects.toThrow("Linear returned an invalid response.")
    const badDue = linear({ BacklogTeam: () => teamWith([]), BacklogDueTickets: () => page([due("THE-1", "next week", DEADLINES)]) })
    await expect(badDue.source.dueDates()).rejects.toThrow("Linear returned an invalid response.")
  })
})

describe("the reads the verbs need", () => {
  test("one ticket is read by its name, whatever the filter lists; a name Linear does not know is refused", async () => {
    const world = linear()
    expect(await world.source.read("THE-20")).toMatchObject({ id: "THE-20", status: "done" })
    expect(world.last("BacklogRead")).toEqual({ id: "THE-20" })
    await expect(world.source.read("THE-999")).rejects.toThrow("Linear refused: Entity not found: Issue")
    await expect(world.source.read("THE-999")).rejects.toBeInstanceOf(TicketNotFound)
    const refused = linear({ BacklogRead: () => ({ errors: [{ message: "Rate limit exceeded" }], data: null }) })
    await expect(refused.source.read("THE-20")).rejects.not.toBeInstanceOf(TicketNotFound)
  })

  test("a ticket deleted on Linear reads gone: its issue is still read, in the trash", async () => {
    const world = linear({ BacklogRead: () => ({ data: { issue: { ...node("THE-20"), trashed: true } } }) })
    expect(await world.source.read("THE-20")).toMatchObject({ id: "THE-20", isGone: true })
    await expect(linear().source.read("THE-20")).resolves.toMatchObject({ isGone: false })
  })

  test("a read Linear refuses for any other reason is not a ticket that does not exist, whether the CLI exits 1 or 0", async () => {
    const unauthenticated = '{"errors":[{"message":"Authentication required, not authenticated","extensions":{"type":"authentication error","code":"AUTHENTICATION_ERROR","statusCode":401}}]}'
    const world = linear({ BacklogRead: () => exited(1, unauthenticated, "") })
    const refused = await world.source.read("THE-20").catch((error: unknown) => error)
    expect((refused as Error).message).toContain("Authentication required")
    expect(refused).not.toBeInstanceOf(TicketNotFound)
    const exitZero = linear({ BacklogRead: () => ({ errors: [{ message: "Rate limit exceeded" }], data: null }) })
    await expect(exitZero.source.read("THE-20")).rejects.toThrow("Linear refused: Rate limit exceeded")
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

  test("a new ticket related to another is created first, then related to it in Linear", async () => {
    const world = linear()
    await world.source.list(DEFAULT_FILTER)
    const before = world.calls.length
    expect(await world.source.create({ title: "[Follow-up from THE-1] Add X", body: "", relatedTo: "THE-1" })).toBe("THE-100")
    expect(world.calls.slice(before).map((call) => call.op)).toEqual(["BacklogCreate", "BacklogRelate"])
    expect(world.last("BacklogRelate")).toEqual({ input: { issueId: "issue-new-1", relatedIssueId: "issue-1", type: "related" } })
    expect(world.logged).toEqual([])
  })

  test("a new ticket with labels carries the team's label ids, a label Linear lacks created once", async () => {
    const world = linear({
      BacklogLabels: (variables) => ({ data: { issueLabels: { nodes: JSON.stringify(variables).includes("follow-up-batch") ? [] : [{ id: "label-known" }] } } }),
      BacklogLabel: () => ({ data: { issueLabelCreate: { success: true, issueLabel: { id: "label-new" } } } }),
    })
    await world.source.create({ title: "Follow-ups batch 1", body: "", labels: ["follow-up-batch", "Known"] })
    expect(world.last("BacklogCreate")).toMatchObject({ input: { labelIds: ["label-new", "label-known"] } })
    await world.source.create({ title: "Follow-ups batch 2", body: "", labels: ["follow-up-batch"] })
    expect(world.calls.filter((call) => call.op === "BacklogLabel")).toHaveLength(1)
  })

  test("closing a ticket as a duplicate relates it as Linear's duplicate and moves it to the team's Duplicate state", async () => {
    const world = linear()
    await world.source.list(DEFAULT_FILTER)
    const before = world.calls.length
    await world.source.update("THE-1", { duplicate: "THE-2" })
    expect(world.calls.slice(before).map((call) => call.op)).toEqual(["BacklogRelate", "BacklogUpdate"])
    expect(world.last("BacklogRelate")).toEqual({ input: { issueId: "issue-1", relatedIssueId: "issue-2", type: "duplicate" } })
    const duplicateState = (team as unknown as { data: { team: { states: { nodes: { id: string; type: string }[] } } } }).data.team.states.nodes.find((state) => state.type === "duplicate")!.id
    expect(world.last("BacklogUpdate")).toEqual({ id: "issue-1", input: { stateId: duplicateState } })
  })

  test("a relation Linear refuses leaves the new ticket standing and says so on the station's error line", async () => {
    const world = linear({ BacklogRelate: () => ({ errors: [{ message: "relation not allowed" }] }) })
    await world.source.list(DEFAULT_FILTER)
    expect(await world.source.create({ title: "Add X", body: "", relatedTo: "THE-1" })).toBe("THE-100")
    expect(world.logged).toEqual(["Filed THE-100, but Linear did not relate it to THE-1: Linear refused: relation not allowed"])
  })

  test("the approval follow-ups are read by their sentence, with the tickets each is already related to either way", async () => {
    const filing = {
      id: "issue-77", identifier: "THE-77", title: "Add X", description: "@alanpog approved https://github.com/acme/repo/pull/12 at head abc1234, and asked for this beyond the PR:\n\nAdd X",
      relations: { nodes: [{ type: "related", relatedIssue: { identifier: "THE-5" } }, { type: "blocks", relatedIssue: { identifier: "THE-6" } }] },
      inverseRelations: { nodes: [{ type: "related", issue: { identifier: "THE-7" } }] },
    }
    const world = linear({ BacklogFollowups: () => ({ data: { issues: { nodes: [filing], pageInfo: { hasNextPage: false, endCursor: "c1" } } } }) })
    expect(await world.source.followupFilings()).toEqual([{ issue: "THE-77", title: "Add X", description: filing.description, related: ["THE-5", "THE-7"] }])
    expect(world.last("BacklogFollowups")).toEqual({ filter: { team: { key: { eq: "THE" } }, description: { contains: "and asked for this beyond the PR:" } }, after: null })
    const before = world.calls.length
    await world.source.update("THE-77", { title: "[Follow-up from THE-1] Add X" })
    await world.source.relate("THE-77", "THE-1")
    expect(world.calls.slice(before).map((call) => call.op)).toEqual(["BacklogTeam", "BacklogUpdate", "BacklogRead", "BacklogRelate"])
    expect(world.last("BacklogRelate")).toEqual({ input: { issueId: "issue-77", relatedIssueId: "issue-1", type: "related" } })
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
    await expect(written({ project: "Nowhere" })).rejects.toThrow('THE has no open project (not completed or canceled) named "Nowhere". Nothing was changed.')
    await expect(written({ cycle: 99 })).rejects.toThrow("THE has no cycle 99 among the previous, current and next.")
  })

  test("a project is found by any case or a unique part of its name; several are refused by name, none with the closest; nothing is written either way", async () => {
    expect(await written({ project: "project 2" })).toEqual({ id: "issue-3", input: { projectId: "project-2" } })
    expect(await written({ project: "project-8" })).toEqual({ id: "issue-3", input: { projectId: "project-8" } })
    const renamed = linear({ BacklogTeam: () => ({ data: { ...team.data, team: { ...team.data.team, projects: { ...team.data.team.projects, nodes: [
      { id: "project-roles", name: "[Platform Foundation] Part II — Roles for Managing Widgets", state: "started" },
      { id: "project-cal", name: "[Calendar Integration] Part I — Calendar Onboarding & Widget Management", state: "started" },
      { id: "project-cal5", name: "[Calendar Integration] Part V — Calendar to Example Cases", state: "planned" },
    ] } } } }) })
    await renamed.source.list(DEFAULT_FILTER)
    await renamed.source.update("THE-3", { project: "Roles for Managing Widgets" })
    expect(renamed.last("BacklogUpdate")).toEqual({ id: "issue-3", input: { projectId: "project-roles" } })
    await expect(renamed.source.update("THE-3", { body: "kept?", project: "Calendar Integration" })).rejects.toThrow('"Calendar Integration" matches several of THE\'s open projects: "[Calendar Integration] Part I — Calendar Onboarding & Widget Management", "[Calendar Integration] Part V — Calendar to Example Cases". Nothing was changed')
    await expect(renamed.source.update("THE-3", { project: "Managing widget roles" })).rejects.toThrow('Closest: "[Platform Foundation] Part II — Roles for Managing Widgets", "[Calendar Integration] Part I — Calendar Onboarding & Widget Management"')
    expect(renamed.calls.filter((call) => call.op === "BacklogUpdate")).toHaveLength(1)
  })

  test("a project renamed since the team was read is found under its new name: the team is read again once, before the hour", async () => {
    const world = linear({ BacklogTeam: (_variables, call) => call === 1 ? team : ({ data: { ...team.data, team: { ...team.data.team, projects: { ...team.data.team.projects, nodes: [{ id: "project-2", name: "[Part II] Renamed", state: "started" }] } } } }) })
    await world.source.list(DEFAULT_FILTER)
    await world.source.update("THE-3", { priority: "low" })
    await world.source.update("THE-3", { project: "[Part II] Renamed" })
    expect(world.last("BacklogUpdate")).toEqual({ id: "issue-3", input: { projectId: "project-2" } })
    expect(world.ops().filter((op) => op === "BacklogTeam")).toHaveLength(2)
  })

  test("an update Linear does not confirm is refused", async () => {
    const world = linear({ BacklogUpdate: () => ({ data: { issueUpdate: { success: false } } }) })
    await world.source.list(DEFAULT_FILTER)
    await expect(world.source.update("THE-3", { priority: "low" })).rejects.toThrow("Linear returned an invalid response.")
  })
})
