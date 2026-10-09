import { describe, expect, test } from "bun:test"

import type { TendBoardSession, TendBoardStation } from "../../../protocol/src/client"
import { heldIn, linkHistoryNeeds, linkStandingOf, staleRefusal, type LinkHistory } from "./board-link-standing"

const session = (id: string, boards: Record<string, { name?: string; shapes: { id: string; kind: "rect"; x: number; y: number; w: number; h: number; text?: string }[] }>): TendBoardSession =>
  ({
    id,
    displayName: `Worker ${id}`,
    alive: true,
    conversation: { boards: Object.fromEntries(Object.entries(boards).map(([key, board]) => [key, { revision: 1, ...board }])) },
  }) as unknown as TendBoardSession

const stations: readonly TendBoardStation[] = [
  {
    id: "prs",
    title: "PRs",
    boards: { queue: { name: "Queue", revision: 1, shapes: [{ id: "row-7", kind: "rect", x: 0, y: 0, w: 1, h: 1, text: "row seven" }] } },
    sessions: [session("s-w1", { explainer: { name: "Explainer", shapes: [{ id: "intro", kind: "rect", x: 0, y: 0, w: 1, h: 1, text: "Intro\nmore" }] } })],
  } as unknown as TendBoardStation,
]

const known: LinkHistory = { archivedSessions: new Set(["s-old"]), closedBoards: new Map([["s-w1", new Set(["drafts"])]]) }
const unread: LinkHistory = { archivedSessions: undefined, closedBoards: new Map() }

describe("where a board link stands", () => {
  test("a live target is named by its board and holder, with the shape's first words", () => {
    expect(linkStandingOf({ session: "s-w1", board: "explainer" }, heldIn(stations), known)).toEqual({
      kind: "live", board: "Explainer", holder: "Worker s-w1", shape: null,
    })
    expect(linkStandingOf({ session: "s-w1", board: "explainer", shape: "intro" }, heldIn(stations), known)).toEqual({
      kind: "live", board: "Explainer", holder: "Worker s-w1", shape: "Intro",
    })
    expect(linkStandingOf({ station: "prs", board: "queue", shape: "row-7" }, heldIn(stations), known)).toEqual({
      kind: "live", board: "Queue", holder: "PRs", shape: "row seven",
    })
  })

  test("an archived session reads Archived, a closed board Closed, and anything deleted Gone", () => {
    expect(linkStandingOf({ session: "s-old", board: "explainer" }, heldIn(stations), known)).toEqual({ kind: "stale", word: "Archived" })
    expect(linkStandingOf({ session: "s-w1", board: "drafts" }, heldIn(stations), known)).toEqual({ kind: "stale", word: "Closed" })
    expect(linkStandingOf({ session: "s-nobody", board: "explainer" }, heldIn(stations), known)).toEqual({ kind: "stale", word: "Gone" })
    expect(linkStandingOf({ session: "s-w1", board: "nope" }, heldIn(stations), known)).toEqual({ kind: "stale", word: "Gone" })
    expect(linkStandingOf({ session: "s-w1", board: "explainer", shape: "nope" }, heldIn(stations), known)).toEqual({ kind: "stale", word: "Gone" })
    expect(linkStandingOf({ station: "gone", board: "queue" }, heldIn(stations), known)).toEqual({ kind: "stale", word: "Gone" })
    expect(linkStandingOf({ station: "prs", board: "nope" }, heldIn(stations), known)).toEqual({ kind: "stale", word: "Gone" })
  })

  test("until the history is read, a missing target is stale without a word", () => {
    expect(linkStandingOf({ session: "s-old", board: "explainer" }, heldIn(stations), unread)).toEqual({ kind: "stale", word: null })
    expect(linkStandingOf({ session: "s-w1", board: "drafts" }, heldIn(stations), unread)).toEqual({ kind: "stale", word: null })
  })

  test("the history to read is only what a missing target needs", () => {
    const targets = [
      { session: "s-w1", board: "explainer" },
      { session: "s-w1", board: "drafts" },
      { session: "s-old", board: "x" },
      { station: "prs", board: "nope" },
    ]
    expect(linkHistoryNeeds(targets, heldIn(stations))).toEqual({ sessions: ["s-old"], boards: { "s-w1": ["drafts"] } })
    expect(linkHistoryNeeds(targets.slice(0, 1), heldIn(stations))).toEqual({ sessions: [], boards: {} })
  })

  test("the history to read names each missing target, so a second one asks again", () => {
    const one = [{ session: "s-old", board: "x" }, { session: "s-w1", board: "drafts" }]
    const two = [...one, { session: "s-older", board: "y" }, { session: "s-w1", board: "plans" }]
    expect(linkHistoryNeeds(two, heldIn(stations))).toEqual({ sessions: ["s-old", "s-older"], boards: { "s-w1": ["drafts", "plans"] } })
    expect(linkHistoryNeeds(two, heldIn(stations))).not.toEqual(linkHistoryNeeds(one, heldIn(stations)))
  })

  test("a press on a stale link refuses in words that say why", () => {
    expect(staleRefusal("Archived")).toBe("The board this link goes to is on an archived conversation; restore it to follow the link.")
    expect(staleRefusal("Closed")).toBe("The board this link goes to is closed; restore it to follow the link.")
    expect(staleRefusal("Gone")).toBe("The board this link goes to is gone.")
    expect(staleRefusal(null)).toBe("The board this link goes to is not open.")
  })
})
