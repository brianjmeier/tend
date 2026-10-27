import { expect, test } from "bun:test"

import type { SessionAsk } from "../../../protocol/src/session-ask"
import { askSessionsOf, filterAsks, groupAsksBySession, sortAsks, type OpenAskRow } from "./use-open-asks"

const row = (id: string, sessionId: string, sessionName: string, askedAt: string, waits: boolean): OpenAskRow => {
  const ask: SessionAsk = {
    id,
    askedAt,
    raisedBy: { kind: "agent" },
    context: "",
    questions: [{ question: id, options: [], answer: { kind: "words" } }],
    wait: waits ? { waits: true } : { waits: false, assumption: "it goes on" },
    answer: null,
  }
  return { key: `${sessionId}\u0000${id}`, machine: "local", sessionId, sessionName, stationTitle: "Workers", ask }
}

const rows: readonly OpenAskRow[] = [
  row("a", "sess-z", "Zebra", "2026-10-26T09:00:00.000Z", false),
  row("b", "sess-a", "Apple", "2026-10-26T09:05:00.000Z", true),
  row("c", "sess-z", "Zebra", "2026-10-26T09:10:00.000Z", true),
  row("d", "sess-a", "Apple", "2026-10-26T09:15:00.000Z", false),
]

const ids = (list: readonly OpenAskRow[]) => list.map((held) => held.ask.id)

test("oldest first keeps the order questions were asked", () => {
  expect(ids(sortAsks([...rows].reverse(), "oldest"))).toEqual(["a", "b", "c", "d"])
})

test("newest first puts the latest question on top", () => {
  expect(ids(sortAsks(rows, "newest"))).toEqual(["d", "c", "b", "a"])
})

test("waiting first puts waiting questions first, then oldest first", () => {
  expect(ids(sortAsks(rows, "waiting"))).toEqual(["b", "c", "a", "d"])
})

test("by session orders by session name, then oldest first", () => {
  expect(ids(sortAsks(rows, "session"))).toEqual(["b", "d", "a", "c"])
})

test("a session filter keeps only that session's questions, and no filter keeps them all", () => {
  expect(ids(filterAsks(rows, "sess-z"))).toEqual(["a", "c"])
  expect(ids(filterAsks(rows, null))).toEqual(["a", "b", "c", "d"])
})

test("the sessions with open questions are listed once each, by name", () => {
  expect(askSessionsOf(rows)).toEqual([{ sessionId: "sess-a", sessionName: "Apple" }, { sessionId: "sess-z", sessionName: "Zebra" }])
})

test("grouping by session keeps each group in the given order, groups in first-seen order", () => {
  const groups = groupAsksBySession(sortAsks(rows, "newest"))
  expect(groups.map((group) => [group.sessionName, ids(group.rows)])).toEqual([["Apple", ["d", "b"]], ["Zebra", ["c", "a"]]])
})
