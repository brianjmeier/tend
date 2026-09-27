import { describe, expect, test } from "bun:test"

import type { Block, BlockName } from "./block"
import type { Item, Items } from "./lib/published-items"
import { repositoriesOf } from "./lib/managed-repositories"
import { EMPTY_STATE } from "./memory"
import { attachRepository, NO_WORKSPACE, workspaceOf, type DayRepositories } from "./repository"
import { FOCUS_UNTOUCHED, LATER_UNTOUCHED } from "./undo"

const at = (time: string): number => Date.parse(`2026-09-21T${time}:00-03:00`)

const CATALOG = { ...repositoriesOf(["brianjmeier/tend", "example-org/monorepo"]), michiadas: { origin: "git@github.com:brianjmeier/michiadas.git", defaultBranch: "trunk" } }
const KNOWN: DayRepositories = { catalog: CATALOG, fallback: "" }
const WITH_FALLBACK: DayRepositories = { catalog: CATALOG, fallback: "monorepo" }

const TICKET: BlockName = { kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the cut", isDone: false }
const PROJECT: BlockName = { kind: "project", id: "p-day", name: "Bring the Day station to life", source: "Tracker · ONE", tickets: [] }
const TEXT: BlockName = { kind: "text", line: "Close the loop", isResolving: false }

const block = (name: BlockName, repository = ""): Block => ({ id: "b-1", name, start: at("13:00"), end: at("15:00"), reason: "", repository })

const ticketItem = (repository: string): Item => ({ kind: "ticket", id: "t-10", key: "ONE-10", title: "Wire the cut", isDone: false, url: "", repository })
const projectItem = (repository: string, tickets = [{ id: "t-10", key: "ONE-10", title: "Wire the cut", isDone: false }]): Item => ({ kind: "project", id: "p-day", key: "", title: "Bring the Day station to life", isDone: false, url: "", repository, tickets })
const published = (...items: Item[]): Items => ({ source: "Tracker · ONE", publishedAt: at("10:00"), items })

describe("the repository and branch a block's worker would start in", () => {
  test("a ticket's: the repository its publisher works it in, on that repository's default branch", () => {
    expect(workspaceOf(block(TICKET), published(ticketItem("tend")), WITH_FALLBACK)).toEqual({ mode: "isolated", repository: "tend", branch: "main" })
    expect(workspaceOf(block(TICKET), published(ticketItem("michiadas")), KNOWN)).toEqual({ mode: "isolated", repository: "michiadas", branch: "trunk" })
  })

  test("a ticket published with none takes its project's, else Day's own setting", () => {
    expect(workspaceOf(block(TICKET), published(ticketItem(""), projectItem("tend")), WITH_FALLBACK)).toMatchObject({ repository: "tend" })
    expect(workspaceOf(block(TICKET), published(ticketItem(""), projectItem("")), WITH_FALLBACK)).toMatchObject({ repository: "monorepo" })
    expect(workspaceOf(block(TICKET), published(ticketItem(""), projectItem("tend", [])), KNOWN)).toBe(NO_WORKSPACE)
  })

  test("a project's: the one it is published with, else Day's own setting", () => {
    expect(workspaceOf(block(PROJECT), published(projectItem("tend")), WITH_FALLBACK)).toMatchObject({ repository: "tend" })
    expect(workspaceOf(block(PROJECT), published(projectItem("")), WITH_FALLBACK)).toMatchObject({ repository: "monorepo" })
    expect(workspaceOf(block(PROJECT), published(), KNOWN)).toBe(NO_WORKSPACE)
  })

  test("a block named by words resolves none, Day's setting or not, until one is attached", () => {
    expect(workspaceOf(block(TEXT), published(ticketItem("tend")), WITH_FALLBACK)).toBe(NO_WORKSPACE)
    expect(workspaceOf(block(TEXT, "tend"), published(), KNOWN)).toEqual({ mode: "isolated", repository: "tend", branch: "main" })
  })

  test("a sole managed repository can be used for an Idea without asking for a choice", () => {
    const sole: DayRepositories = { catalog: repositoriesOf(["brianjmeier/tend"]), fallback: "" }
    expect(workspaceOf(block(TEXT), published(), sole)).toEqual({ mode: "isolated", repository: "tend", branch: "main" })
    expect(workspaceOf(block(TICKET), published(ticketItem("")), sole)).toEqual({ mode: "isolated", repository: "tend", branch: "main" })
  })

  test("the one attached by hand stands before what was published", () => {
    expect(workspaceOf(block(TICKET, "michiadas"), published(ticketItem("tend")), WITH_FALLBACK)).toMatchObject({ repository: "michiadas" })
  })

  test("a repository Workers does not manage is passed over: Workers would refuse it", () => {
    expect(workspaceOf(block(TICKET), published(ticketItem("elsewhere"), projectItem("tend")), KNOWN)).toMatchObject({ repository: "tend" })
    expect(workspaceOf(block(PROJECT), published(projectItem("elsewhere")), { catalog: CATALOG, fallback: "elsewhere" })).toBe(NO_WORKSPACE)
    expect(workspaceOf(block(TEXT, "elsewhere"), published(), KNOWN)).toBe(NO_WORKSPACE)
  })
})

describe("attaching a repository by hand", () => {
  const LOOP = block(TEXT)
  const day = { ...EMPTY_STATE, blocks: [LOOP] }

  test("stamps it on the block, writes the log and is one entry in the edit history", () => {
    const attached = attachRepository(day, "b-1", "tend", CATALOG, at("10:12"))
    expect(attached.blocks).toEqual([{ ...LOOP, repository: "tend" }])
    expect(attached.log).toEqual([{ at: at("10:12"), what: "repository attached · Close the loop · tend", refers: { kind: "block", id: "b-1" } }])
    expect(attached.undo.entries).toEqual([{ what: "attached tend to Close the loop", before: [LOOP], after: [{ ...LOOP, repository: "tend" }], later: LATER_UNTOUCHED, focus: FOCUS_UNTOUCHED }])
  })

  test("only a repository Workers manages, and only to a block in the day", () => {
    expect(() => attachRepository(day, "b-1", "elsewhere", CATALOG, at("10:12"))).toThrow("A block's repository is one Workers manages: tend, monorepo, michiadas.")
    expect(() => attachRepository(day, "b-gone", "tend", CATALOG, at("10:12"))).toThrow("There is no block b-gone in the day to attach a repository to.")
    expect(() => attachRepository({ ...day, blocks: [{ ...LOOP, purpose: "afk" }] }, "b-1", "tend", CATALOG, at("10:12"))).toThrow("An AFK event has no Worker repository.")
  })
})
