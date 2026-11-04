
import { describe, expect, test } from "bun:test"

import { EMPTY_MEMORY, type Facts, type Memory } from "./memory"
import { fileTicket, itemsOf, resolveName, specsOf } from "./published"
import type { Ticket, TicketSource } from "./sources/contract"

const ticket = (id: string, over: Partial<Ticket> = {}): Ticket => ({
  id, title: `Ticket ${id}`, body: "", text: "", url: null, project: null, parent: null, priority: "none", status: "inProgress", state: "In Progress", cycle: null, estimate: null, labels: [], blockedBy: [], sortOrder: 0, assignee: "me", updatedAt: "", isGone: false, duplicateOf: null,
  ...over,
})

const PROJECTS = [{ id: "p-day", name: "Day" }, { id: "p-quiet", name: "Quiet" }]
const LISTED = [
  ticket("THE-1", { title: "Agree the scope", project: PROJECTS[0]!, status: "done", url: "https://tracker.example/THE-1" }),
  ticket("THE-2", { title: "Prototype the view", project: PROJECTS[0]! }),
  ticket("THE-3", { title: "Untangle intake" }),
]
const subject = (ticket: Ticket, memory: Partial<Memory> = {}, conversation?: string): Facts => ({ ticket, memory: { ...EMPTY_MEMORY, ...memory }, isSpecced: false, ...(conversation === undefined ? {} : { conversation }) })
const specced = (ticket: Ticket, memory: Partial<Memory> = {}, conversation?: string): Facts => ({ ...subject(ticket, memory, conversation), isSpecced: true })
const AT = Date.parse("2026-09-21T13:10:00Z")

describe("the items Backlog publishes", () => {
  test("every listed ticket, its id as its key, done when the source says done, the link the source opens it at, the repository Backlog's builders work in; every project with its listed tickets inside it; the source's name as the label", () => {
    expect(itemsOf(LISTED.map((each) => subject(each)), PROJECTS, "Linear · THE", AT, "monorepo")).toEqual({
      source: "Linear · THE",
      publishedAt: AT,
      items: [
        { kind: "project", id: "p-day", key: "", title: "Day", isDone: false, url: "", repository: "monorepo", tickets: [{ id: "THE-1", key: "THE-1", title: "Agree the scope", isDone: true }, { id: "THE-2", key: "THE-2", title: "Prototype the view", isDone: false }] },
        { kind: "project", id: "p-quiet", key: "", title: "Quiet", isDone: false, url: "", repository: "monorepo", tickets: [] },
        { kind: "ticket", id: "THE-1", key: "THE-1", title: "Agree the scope", isDone: true, url: "https://tracker.example/THE-1", repository: "monorepo", spec: "none", blockedBy: [] },
        { kind: "ticket", id: "THE-2", key: "THE-2", title: "Prototype the view", isDone: false, url: "", repository: "monorepo", spec: "none", blockedBy: [] },
        { kind: "ticket", id: "THE-3", key: "THE-3", title: "Untangle intake", isDone: false, url: "", repository: "monorepo", spec: "none", blockedBy: [] },
      ],
    })
  })

  test("each ticket says how far its spec stands, the session it is being specced in, and the open tickets that block it", () => {
    const worker = { id: "s-worker", running: true, heldBy: null, checkout: "", startedAt: 0, lastActiveAt: 0 }
    const resting = { ...worker, id: "s-held", running: false }
    const held = { kind: "spec" as const, body: "## Spec", land: false, why: "touches billing" }
    const published = itemsOf([
      subject(ticket("THE-1", { blockedBy: ["THE-9"] })),
      subject(ticket("THE-2"), {}, "s-conversation"),
      subject(ticket("THE-3"), { sessions: { spec: worker } }),
      subject(ticket("THE-4"), { sessions: { spec: resting }, draft: held }),
      specced(ticket("THE-5"), {}, "s-conversation-5"),
      specced(ticket("THE-6"), { sessions: { spec: resting } }),
    ], [], "Linear · THE", AT, "monorepo").items
    expect(published.map((item) => ({ id: item.id, spec: item.kind === "ticket" ? item.spec : null, specSessionId: item.kind === "ticket" ? item.specSessionId : null, blockedBy: item.kind === "ticket" ? item.blockedBy : null }))).toEqual([
      { id: "THE-1", spec: "none", specSessionId: undefined, blockedBy: ["THE-9"] },
      { id: "THE-2", spec: "speccing", specSessionId: "s-conversation", blockedBy: [] },
      { id: "THE-3", spec: "speccing", specSessionId: "s-worker", blockedBy: [] },
      { id: "THE-4", spec: "speccing", specSessionId: "s-held", blockedBy: [] },
      { id: "THE-5", spec: "specced", specSessionId: "s-conversation-5", blockedBy: [] },
      { id: "THE-6", spec: "specced", specSessionId: undefined, blockedBy: [] },
    ])
  })

  test("a spec conversation that rests while its ticket is still being specced waits on Brian; one that runs, or rests on a specced ticket, does not", () => {
    const published = itemsOf([
      subject(ticket("THE-1"), {}, "s-resting"),
      subject(ticket("THE-2"), {}, "s-running"),
      specced(ticket("THE-3"), {}, "s-done"),
    ], [], "Linear · THE", AT, "monorepo", new Set(["s-resting", "s-done"])).items
    expect(published.map((item) => (item.kind === "ticket" ? item.isSpecWaiting === true : null))).toEqual([true, false, false])
  })

  test("a ticket names the pull requests its builders opened, once each; a ticket with none names none", () => {
    const published = itemsOf([
      subject(ticket("THE-1"), { refs: [{ kind: "ticket", id: "THE-1" }, { kind: "pr", id: "#212", url: "https://github.com/acme/repo/pull/212" }, { kind: "pr", id: "#215" }, { kind: "pr", id: "#212" }] }),
      subject(ticket("THE-2"), { refs: [{ kind: "ticket", id: "THE-2" }] }),
    ], [], "Linear · THE", AT, "monorepo").items
    expect(published.map((item) => (item.kind === "ticket" ? item.prs : null))).toEqual([[212, 215], undefined])
  })

  test("a ticket filed as a follow-up says so beside the pull requests its builders opened, so the PRs station reads it on them; a ticket filed otherwise says nothing", () => {
    const filedAs = { kind: "followup" as const, fromPr: 3900, generation: 1 }
    const published = itemsOf([
      { ...subject(ticket("THE-1"), { refs: [{ kind: "ticket", id: "THE-1" }, { kind: "pr", id: "#212" }] }), filedAs },
      subject(ticket("THE-2"), { refs: [{ kind: "pr", id: "#213" }] }),
    ], [], "Linear · THE", AT, "monorepo").items
    expect(published.map((item) => (item.kind === "ticket" ? { prs: item.prs, filedAs: item.filedAs } : null))).toEqual([{ prs: [212], filedAs }, { prs: [213], filedAs: undefined }])
  })

  test("a ticket the source no longer lists is not published", () => {
    expect(itemsOf([subject(ticket("THE-9", { isGone: true }))], [], "Linear · THE", AT, "monorepo").items).toEqual([])
  })
})

describe("the spec text Backlog publishes", () => {
  test("every listed specced ticket's body, by its id; a ticket not yet specced, gone from the source, or specced with no words publishes none", () => {
    expect(specsOf([
      specced(ticket("THE-1", { body: "## Spec\nDecode every frame." })),
      subject(ticket("THE-2", { body: "Half a thought" })),
      specced(ticket("THE-3", { body: "## Spec\nGone.", isGone: true })),
      specced(ticket("THE-4", { body: "  " })),
    ])).toEqual({ specs: [{ id: "THE-1", key: "THE-1", text: "## Spec\nDecode every frame.", isClipped: false }] })
  })
})

describe("resolve-name", () => {
  const sourceOf = (found: Ticket[] = []): Pick<TicketSource, "read" | "search"> => ({
    read: async (id) => {
      const hit = found.find((each) => each.id === id)
      if (hit === undefined) throw new Error(`No ticket ${id}`)
      return hit
    },
    search: async () => found,
  })
  const world = (found: Ticket[] = []) => ({ listed: LISTED, projects: PROJECTS, source: sourceOf(found), label: "Linear · THE", repository: "monorepo" })

  test("a project's name, in any case, is that project", async () => {
    expect(await resolveName("day", world())).toEqual({ item: { kind: "project", id: "p-day", key: "", title: "Day", isDone: false, url: "", repository: "monorepo", tickets: [{ id: "THE-1", key: "THE-1", title: "Agree the scope", isDone: true }, { id: "THE-2", key: "THE-2", title: "Prototype the view", isDone: false }] }, source: "Linear · THE" })
  })

  test("a listed ticket's id or title is that ticket", async () => {
    expect((await resolveName("the-3", world())).item).toEqual({ kind: "ticket", id: "THE-3", key: "THE-3", title: "Untangle intake", isDone: false, url: "", repository: "monorepo" })
    expect((await resolveName("Prototype the view", world())).item).toMatchObject({ id: "THE-2" })
  })

  test("a ticket the read does not hold is asked of the source: by its id, then by a search whose one exact hit names it", async () => {
    expect((await resolveName("THE-77", world([ticket("THE-77", { title: "Wire the cut" })]))).item).toMatchObject({ kind: "ticket", id: "THE-77", title: "Wire the cut" })
    expect((await resolveName("Wire the cut", world([ticket("THE-78", { title: "Wire the cut" }), ticket("THE-79", { title: "Wire the cut, again" })]))).item).toMatchObject({ id: "THE-78" })
  })

  test("words that name nothing, or more than one thing, are none", async () => {
    expect(await resolveName("Close the loop", world())).toEqual({ item: null, source: "Linear · THE" })
    expect((await resolveName("Twice", world([ticket("THE-80", { title: "Twice" }), ticket("THE-81", { title: "Twice" })]))).item).toBeNull()
  })
})

describe("file-ticket", () => {
  test("Backlog files the words as a ticket of its own source — its title, no body — and answers with the ticket it filed, by the id the source gave it", async () => {
    const drafts: unknown[] = []
    const create = async (draft: unknown) => {
      drafts.push(draft)
      return "THE-100"
    }
    expect(await fileTicket("  A richer station layout ", { create, label: "Linear · THE", repository: "monorepo" }, null)).toEqual({ item: { kind: "ticket", id: "THE-100", key: "THE-100", title: "A richer station layout", isDone: false, url: "", repository: "monorepo" }, source: "Linear · THE" })
    expect(drafts).toEqual([{ title: "A richer station layout", body: "" }])
  })

  test("no words are refused before anything is filed", async () => {
    const create = async () => {
      throw new Error("filed")
    }
    await expect(fileTicket("  ", { create, label: "Linear · THE", repository: "monorepo" }, null)).rejects.toThrow("A ticket's title needs some words.")
  })
})
