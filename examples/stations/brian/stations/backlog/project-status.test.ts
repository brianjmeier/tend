import { expect, test } from "bun:test"
import type { BoardPatchInput, BoardReadInput, Tend } from "tend"

import { createStatusPages, projectStatusOf, STATUS_BOARD, STATUS_PAGE, statusPageOf, type StatusInput } from "./project-status"
import type { DeskPeer } from "./project-desk-model"
import { NO_RULES } from "./lib/merge-rules"

const parseHTML = (html: string): Element => {
  const holder = document.createElement("div")
  holder.innerHTML = html
  return holder
}

const PROJECT = { id: "p1", name: "Deadlines" }
const onTicket = (ticket: string) => [{ kind: "ticket", id: ticket }, { kind: "project", id: "p1" }]
const glance = (status: "running" | "waiting" | "idle", open = 0) => ({ status, pendingRequests: status === "waiting" ? 1 : 0, asks: { waiting: 0, open } })

const PEERS: DeskPeer[] = [
  { id: "w-build", callsign: "brave-heron", displayName: "Deadline digest", refs: onTicket("THE-3"), station: { id: "workers", name: "Workers" }, archived: false, glance: glance("running", 2) },
  { id: "p-review", callsign: "quiet-otter", displayName: "Review #212", refs: [...onTicket("THE-3"), { kind: "pr", id: "#212" }], station: { id: "prs", name: "Pull Requests" }, archived: false, glance: glance("waiting") },
  { id: "w-done", callsign: "old-wren", displayName: "Old", refs: onTicket("THE-1"), station: { id: "workers", name: "Workers" }, archived: true, glance: glance("idle") },
  { id: "lead-p1", callsign: "still-heron", displayName: "Lead · Deadlines", refs: [{ kind: "project", id: "p1" }, { kind: "project-lead", id: "p1" }], station: { id: "backlog", name: "Backlog" }, archived: false, glance: glance("idle") },
]

const INPUT: StatusInput = {
  project: PROJECT,
  tickets: { kind: "read", tickets: [
    { id: "THE-1", title: "Read this ticket", url: null, priority: "medium", status: "prioritized", state: "Prioritized", cycle: null, sortOrder: 20 },
    { id: "THE-3", title: "Deadline digest", url: null, priority: "high", status: "inProgress", state: "In Progress", cycle: 42, sortOrder: 10 },
  ] },
  peers: PEERS,
  prs: { kind: "published", published: { station: "prs", readAt: "2026-10-26T10:00:00.000Z", prs: [
    { number: 212, title: "Ship the digest", url: "https://github.com/acme/repo/pull/212", ticket: "THE-3", project: "p1", state: "needs", word: "Needs you" },
    { number: 230, title: "Read faster", url: "https://github.com/acme/repo/pull/230", ticket: "THE-1", project: "p1", state: "resting", word: "Your drafts" },
  ] } },
  leases: [{ pr: 212, branch: "brian/the-3", project: "p1", holder: { kind: "session", id: "p-review", name: "quiet-otter" }, since: "2026-10-26T09:00:00.000Z", head: "abc", headAt: "2026-10-26T09:00:00.000Z", delegated: [], gates: [{ name: "migration review", until: { kind: "check", name: "db" }, setBy: "brian", at: "2026-10-26T09:00:00.000Z" }], rules: NO_RULES, pending: null, released: [], woke: null, kept: null, hold: null }],
  feed: [
    { pr: 212, at: "2026-10-26T09:05:00.000Z", by: "w-build", what: "push", fromHead: "a", toHead: "b", newWork: true },
    { pr: 212, at: "2026-10-26T09:40:00.000Z", by: "unattributed", what: "push", fromHead: "b", toHead: "c", newWork: true },
    { pr: 230, at: "2026-10-26T09:20:00.000Z", by: "prs", what: "rebase", fromHead: "x", toHead: "y", newWork: false },
  ],
  questionsOn: (ticket) => (ticket === "THE-1" ? [{ question: "Which payload shape stands?", session: "lead-p1" }] : []),
}

test("the status page has one row per open ticket in Linear's order, with its state, its PRs, each Worker's session link and state, and its open questions", () => {
  const page = parseHTML(statusPageOf(projectStatusOf(INPUT)))
  const rows = [...page.querySelectorAll("tbody tr")].map((row) => [...row.querySelectorAll("td")].map((cell) => cell.textContent?.trim()))
  expect(rows.map((cells) => cells[0])).toEqual(["THE-3 Deadline digest", "THE-1 Read this ticket"])
  expect(rows.map((cells) => cells[1])).toEqual(["In progress", "Prioritized"])
  expect(rows.map((cells) => cells[2])).toEqual(["#212 Needs you held by quiet-otter · gates: migration review", "#230 Your drafts"])
  expect(rows[1]?.[4]).toBe("Which payload shape stands?")
  const digest = page.querySelectorAll("tbody tr")[0] as Element
  expect([...digest.querySelectorAll("td:nth-child(4) [data-board-session]")].map((link) => [link.getAttribute("data-board-session"), link.textContent])).toEqual([["w-build", "brave-heron"], ["p-review", "quiet-otter"]])
  expect(digest.querySelector("td:nth-child(4)")?.textContent).toContain("2 open questions")
  expect(page.querySelector("tbody [data-board-session='w-done'], tbody [data-board-session='lead-p1']")).toBeNull()
})

test("on top, what needs Brian now: the question a session asked him on a ticket, a Worker waiting on him and a PR waiting on him, each naming the session to switch into", () => {
  const status = projectStatusOf(INPUT)
  expect(status.needs).toEqual([
    { text: "quiet-otter on THE-3 needs you", session: { id: "p-review", callsign: "quiet-otter" } },
    { text: "#212 waits on you: Needs you", session: { id: "p-review", callsign: "quiet-otter" } },
    { text: "THE-1: Which payload shape stands?", session: { id: "lead-p1", callsign: "still-heron" } },
  ])
  const page = parseHTML(statusPageOf(status))
  const callout = page.querySelector(".tend-callout") as Element
  expect(callout.textContent).toContain("Needs you now")
  expect([...callout.querySelectorAll("[data-board-session]")].map((link) => link.getAttribute("data-board-session"))).toEqual(["p-review", "p-review", "lead-p1"])
})

test("a ticket title is written as text, never as markup", () => {
  const html = statusPageOf(projectStatusOf({ ...INPUT, tickets: { kind: "read", tickets: [{ id: "THE-9", title: "<script>x</script> & co", url: null, priority: "low", status: "backlog", state: "Backlog", cycle: null, sortOrder: 1 }] } }))
  expect(html).not.toContain("<script>")
  expect(parseHTML(html).querySelector("tbody td")?.textContent).toBe("THE-9 <script>x</script> & co")
})

test("tickets Linear could not give say so on the page, and nothing waits on Brian reads as such", () => {
  expect(statusPageOf(projectStatusOf({ ...INPUT, tickets: { kind: "unread", why: "Linear is down" } }))).toContain("Linear could not be read: Linear is down")
  expect(statusPageOf(projectStatusOf({ ...INPUT, peers: [], prs: { kind: "unpublished" }, questionsOn: () => [] }))).toContain("Nothing waits on you.")
})

const boardOf = () => {
  const patches: BoardPatchInput[] = []
  const reads: BoardReadInput[] = []
  let shapes: Record<string, unknown>[] = []
  let revision = 0
  const tend = {
    board: {
      read: async (input: BoardReadInput) => {
        reads.push(input)
        return { boards: revision === 0 ? {} : { [STATUS_BOARD]: { revision, shapes } }, owner: { session: input.session } }
      },
      patch: async (input: BoardPatchInput) => {
        patches.push(input)
        for (const op of input.ops) {
          if (op.op === "add") shapes = [...shapes, op.shape as Record<string, unknown>]
          if (op.op === "replace") shapes = shapes.map((shape) => (shape.id === (op.shape as { id: string }).id ? op.shape as Record<string, unknown> : shape))
        }
        revision += 1
        return {}
      },
    },
  } as unknown as Pick<Tend, "board">
  return { tend, patches, reads, move: (x: number, h: number) => { shapes = shapes.map((shape) => ({ ...shape, x, h })) } }
}

test("the station starts the lead's board with its status page, redraws nothing while the inputs are unchanged, and a change replaces the page where Brian left it", async () => {
  const board = boardOf()
  const pages = createStatusPages("backlog")
  const first = statusPageOf(projectStatusOf(INPUT))
  await pages.keep(board.tend, "lead-p1", PROJECT, first)
  expect(board.patches).toEqual([{ session: "lead-p1", board: STATUS_BOARD, create: true, ops: [{ op: "rename", name: "Deadlines" }, { op: "add", shape: { id: STATUS_PAGE, kind: "html", x: 0, y: 0, w: 1100, h: 640, html: first, drawnBy: "backlog" } }] }])
  await pages.keep(board.tend, "lead-p1", PROJECT, statusPageOf(projectStatusOf(INPUT)))
  expect(board.patches).toHaveLength(1)
  expect(board.reads).toHaveLength(1)
  board.move(400, 900)
  const changed = statusPageOf(projectStatusOf({ ...INPUT, questionsOn: () => [] }))
  await pages.keep(board.tend, "lead-p1", PROJECT, changed)
  expect(board.patches[1]).toEqual({ session: "lead-p1", board: STATUS_BOARD, ops: [{ op: "replace", shape: { id: STATUS_PAGE, kind: "html", x: 400, y: 0, w: 1100, h: 900, html: changed, drawnBy: "backlog" } }] })
})

test("after a restart, a page the board already holds as drawn is not drawn again", async () => {
  const board = boardOf()
  const html = statusPageOf(projectStatusOf(INPUT))
  await createStatusPages("backlog").keep(board.tend, "lead-p1", PROJECT, html)
  await createStatusPages("backlog").keep(board.tend, "lead-p1", PROJECT, html)
  expect(board.patches).toHaveLength(1)
})

test("what moved lately: the project's newest writes from Pull Requests' feed, newest first, each naming who wrote and linking the session", () => {
  const status = projectStatusOf(INPUT)
  expect(status.moved.map((line) => line.text)).toEqual([
    "2026-10-26 09:40 · #212 push by someone outside Tend",
    "2026-10-26 09:20 · #230 rebase by Pull Requests",
    "2026-10-26 09:05 · #212 push by brave-heron",
  ])
  expect(status.moved.map((line) => line.session?.id ?? null)).toEqual([null, null, "w-build"])
  expect(statusPageOf(status)).toContain("What moved lately")
  expect(statusPageOf(projectStatusOf({ ...INPUT, feed: [] }))).not.toContain("What moved lately")
})
