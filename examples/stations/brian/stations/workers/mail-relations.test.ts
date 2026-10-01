import { expect, test } from "bun:test"

import { relationTagsOf } from "./mail-relations"

const workers = [
  { sessionId: "boss", role: "frontline" as const, supervisor: null },
  { sessionId: "lane", role: "background" as const, supervisor: "boss" },
  { sessionId: "other", role: "background" as const, supervisor: "someone-else" },
]

test("a background Worker's mail to its own supervisor is a report, and the supervisor's back is a delegation", () => {
  expect(relationTagsOf(workers, "lane", "boss")).toEqual(["report"])
  expect(relationTagsOf(workers, "boss", "lane")).toEqual(["delegation"])
})

test("mail between sessions the roster does not relate carries no tag", () => {
  expect(relationTagsOf(workers, "lane", "other")).toEqual([])
  expect(relationTagsOf(workers, "other", "boss")).toEqual([])
  expect(relationTagsOf(workers, "stranger", "boss")).toEqual([])
  expect(relationTagsOf([], "lane", "boss")).toEqual([])
})
